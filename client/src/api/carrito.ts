// Carrito y envío de la solicitud (CA-3.1 a CA-3.9). ÚNICO archivo del cliente que
// llama a las funciones de reservas de 04_reservas.sql (contrato: docs/api-reservas.md).
// El carrito NO reserva: solo submit_request retiene unidades. Toda regla la valida la
// base; aquí solo se traducen los errores técnicos y se renombran los campos.
import { listarKits } from './catalogo';
import { supabase } from './supabase';

export type ItemCarrito = { productoId?: number; kitId?: number; cantidad: number };

export type ResultadoCarrito = { ok: true } | { ok: false; mensaje: string };

export type LineaCarrito = {
  productoId: number | null;
  kitId: number | null;
  nombre: string;
  cantidad: number;
};

export type Carrito = {
  id: number;
  /** ISO en UTC; null hasta que se elige la ventana. */
  inicio: string | null;
  fin: string | null;
  venceEn: string;
  lineas: LineaCarrito[];
};

/** `aviso` trae «Tu carrito venció. Vuelve a armarlo.» cuando la base acaba de descartarlo. */
export type RespuestaCarrito = { carrito: Carrito | null; aviso: string | null };

export type Horario = {
  /** Minutos entre horas seleccionables (slot_minutes). */
  intervalo: number;
  /** Primer y último inicio de retiro, «HH:MM» en hora de Ecuador; null = sin regla. */
  retiroDesde: string | null;
  retiroHasta: string | null;
  /** Horario de devolución; null = regla desactivada en app_settings. */
  devolucionDesde: string | null;
  devolucionHasta: string | null;
};

/** Disponible o no, por línea del carrito (clave de claveLinea()). */
export type Disponibilidad = Record<string, boolean>;

export type ResultadoEnvio =
  | { tipo: 'enviada'; id: number; inicio: string | null; fin: string | null }
  | { tipo: 'vencido'; aviso: string };

/** Error con un mensaje apto para mostrar a la persona (sin detalles técnicos). */
export class ErrorCarrito extends Error {
  readonly paraLaPersona = true;
  constructor(
    mensaje: string,
    /** SQLSTATE de la base: P0001 = un equipo ya no está disponible. */
    readonly codigo: string | null = null,
    /** Producto que no alcanzó (solo con P0001). */
    readonly productoId: number | null = null,
  ) {
    super(mensaje);
  }
}

export const AVISO_VENCIDO = 'Tu carrito venció. Vuelve a armarlo.';
const MENSAJE_SESION = 'Necesitas iniciar sesión.';
const MENSAJE_FECHA = 'Revisa la fecha y la hora elegidas.';
const MENSAJE_GENERICO = 'No pudimos completar este paso. Revisa tu conexión e inténtalo de nuevo.';
// SQLSTATE que usan las funciones de 04_reservas.sql con mensajes en español.
const CODIGOS_PROPIOS = new Set(['22023', 'P0001', 'P0002', '42501']);

type ErrorBase = { message?: string; code?: string; details?: string | null };

/** Traduce un error de la base a un mensaje en español (docs/api-reservas.md, «Errores»). */
function traducir(error: ErrorBase): ErrorCarrito {
  if (import.meta.env.DEV) console.error(error);
  const mensaje = error.message ?? '';
  const codigo = error.code ?? null;
  if (/permission denied/i.test(mensaje) || /JWT/i.test(mensaje)) return new ErrorCarrito(MENSAJE_SESION, codigo);
  if (/invalid input syntax/i.test(mensaje)) return new ErrorCarrito(MENSAJE_FECHA, codigo);
  if (codigo && CODIGOS_PROPIOS.has(codigo) && mensaje) {
    const id = codigo === 'P0001' ? /product_id=(\d+)/.exec(error.details ?? '')?.[1] : undefined;
    return new ErrorCarrito(mensaje, codigo, id ? Number(id) : null);
  }
  return new ErrorCarrito(MENSAJE_GENERICO, codigo);
}

async function llamar<T>(funcion: string, parametros?: Record<string, unknown>): Promise<T> {
  let respuesta: { data: unknown; error: ErrorBase | null };
  try {
    respuesta = await supabase.rpc(funcion, parametros);
  } catch {
    throw new ErrorCarrito(MENSAJE_GENERICO);
  }
  if (respuesta.error) throw traducir(respuesta.error);
  return respuesta.data as T;
}

type FilaCarrito = {
  id: number; start_at: string | null; end_at: string | null; created_at: string; expires_at: string;
  items: { product_id: number | null; kit_id: number | null; name: string | null; quantity: number }[] | null;
};
type JsonCarrito = { cart: FilaCarrito | null; aviso: string | null };

const aRespuesta = (json: JsonCarrito | null): RespuestaCarrito => ({
  aviso: json?.aviso ?? null,
  carrito: json?.cart
    ? {
        id: json.cart.id,
        inicio: json.cart.start_at,
        fin: json.cart.end_at,
        venceEn: json.cart.expires_at,
        lineas: (json.cart.items ?? []).map((i) => ({
          productoId: i.product_id,
          kitId: i.kit_id,
          nombre: i.name ?? 'Equipo sin nombre',
          cantidad: i.quantity,
        })),
      }
    : null,
});

// ---------------------------------------------------------------------
// «El carrito cambió» (CA-7.1). Cada respuesta exitosa que trae el carrito lo
// avisa a quien escuche (el contador de la barra), con el carrito nuevo: así
// nadie tiene que volver a pedirlo y no hay bucles de consultas.
// ---------------------------------------------------------------------
type OyenteCarrito = (carrito: Carrito | null) => void;
const oyentes = new Set<OyenteCarrito>();

/** Escucha cada cambio confirmado del carrito. Devuelve la función para dejar de escuchar. */
export function escucharCambiosCarrito(oyente: OyenteCarrito): () => void {
  oyentes.add(oyente);
  return () => { oyentes.delete(oyente); };
}

function avisarCambio(carrito: Carrito | null) {
  for (const oyente of [...oyentes]) {
    try { oyente(carrito); } catch { /* un oyente que falla no corta a los demás */ }
  }
}

/** Convierte la respuesta de la base y avisa el cambio. */
function recibir(json: JsonCarrito | null): RespuestaCarrito {
  const r = aRespuesta(json);
  avisarCambio(r.carrito);
  return r;
}

/** Unidades del carrito y cuándo vence, para el contador de la barra. */
export type ResumenCarrito = { unidades: number; venceEn: string };

/**
 * Cuenta las unidades del carrito SIN tocarlo (CA-7.1). No usa get_cart a propósito:
 * get_cart borra el carrito vencido y devuelve «Tu carrito venció» una sola vez, y ese
 * aviso le corresponde a /carrito (CA-3.2). Lee carts y cart_items (RLS: solo el propio).
 * Devuelve null si no hay carrito. Un carrito ya vencido se devuelve igual: quien
 * llama compara venceEn con la hora actual.
 */
export async function contarCarrito(idUsuario: string): Promise<ResumenCarrito | null> {
  let respuesta: { data: { expires_at: string; cart_items: { quantity: number }[] | null } | null; error: ErrorBase | null };
  try {
    respuesta = await supabase.from('carts').select('expires_at, cart_items(quantity)')
      .eq('user_id', idUsuario).maybeSingle();
  } catch {
    throw new ErrorCarrito(MENSAJE_GENERICO);
  }
  if (respuesta.error) throw traducir(respuesta.error);
  const fila = respuesta.data;
  if (!fila) return null;
  return {
    unidades: (fila.cart_items ?? []).reduce((total, i) => total + i.quantity, 0),
    venceEn: fila.expires_at,
  };
}

/** Clave estable de una línea: «p:10» para un equipo, «k:3» para un kit. */
export const claveLinea = (l: { productoId?: number | null; kitId?: number | null }) =>
  l.kitId != null ? `k:${l.kitId}` : `p:${l.productoId}`;

const idsDe = (l: { productoId?: number | null; kitId?: number | null }) => ({
  p_product_id: l.kitId != null ? null : (l.productoId ?? null),
  p_kit_id: l.kitId ?? null,
});

/**
 * Botón «Agregar a mi solicitud» (CA-3.1). Suma `cantidad` a lo que ya había; la base
 * pone el tope («Solo hay N unidades de este equipo.»). No reserva nada.
 */
export async function agregarAlCarrito(item: ItemCarrito): Promise<ResultadoCarrito> {
  try {
    recibir(await llamar<JsonCarrito>('add_to_cart', { ...idsDe(item), p_quantity: item.cantidad }));
    return { ok: true };
  } catch (error) {
    return { ok: false, mensaje: error instanceof ErrorCarrito ? error.message : MENSAJE_GENERICO };
  }
}

/** Abre el carrito. Si pasó de 60 minutos, la base lo vacía y devuelve el aviso (CA-3.2). */
export async function obtenerCarrito(): Promise<RespuestaCarrito> {
  return recibir(await llamar<JsonCarrito>('get_cart'));
}

/** Quita la línea completa de un equipo o de un kit. */
export async function quitarDelCarrito(linea: LineaCarrito): Promise<RespuestaCarrito> {
  return recibir(await llamar<JsonCarrito>('remove_from_cart', idsDe(linea)));
}

/**
 * Cambia la cantidad de una línea. 04_reservas.sql no tiene «fijar cantidad»:
 * subir = add_to_cart con la diferencia (atómico); bajar = quitar y volver a agregar.
 */
export async function cambiarCantidad(linea: LineaCarrito, nueva: number): Promise<RespuestaCarrito> {
  if (nueva > linea.cantidad) {
    return recibir(await llamar<JsonCarrito>('add_to_cart', { ...idsDe(linea), p_quantity: nueva - linea.cantidad }));
  }
  if (nueva === linea.cantidad || nueva < 1) return obtenerCarrito();
  const sinLinea = await quitarDelCarrito(linea);
  if (sinLinea.aviso || !sinLinea.carrito) return sinLinea; // venció entre medias: no se vuelve a crear
  try {
    return recibir(await llamar<JsonCarrito>('add_to_cart', { ...idsDe(linea), p_quantity: nueva }));
  } catch (error) {
    const motivo = error instanceof ErrorCarrito ? ` ${error.message}` : '';
    throw new ErrorCarrito(`No pudimos cambiar la cantidad y «${linea.nombre}» quedó fuera de tu carrito.${motivo} Agrégalo de nuevo desde el catálogo.`);
  }
}

/** Guarda la ventana común de retiro y devolución (CA-3.3). La base aplica las reglas de horario. */
export async function fijarVentana(inicio: string, fin: string): Promise<RespuestaCarrito> {
  return recibir(await llamar<JsonCarrito>('set_cart_window', { p_start: inicio, p_end: fin }));
}

/**
 * «Disponible» o «No disponible» por línea en la ventana del carrito (CA-3.4).
 * Los kits se expanden a sus componentes (v_kits) y, si un equipo está suelto y dentro
 * de un kit, se suman ambas cantidades, igual que hará submit_request.
 */
export async function consultarDisponibilidad(carrito: Carrito): Promise<Disponibilidad> {
  if (!carrito.inicio || !carrito.fin) throw new ErrorCarrito('Elige las fechas de retiro y devolución.');

  const componentes = new Map<number, { productoId: number; cantidad: number }[]>();
  if (carrito.lineas.some((l) => l.kitId != null)) {
    try {
      for (const kit of await listarKits()) {
        componentes.set(kit.id, kit.componentes.map((c) => ({ productoId: c.productoId, cantidad: c.cantidad })));
      }
    } catch {
      throw new ErrorCarrito('No pudimos consultar la disponibilidad. Inténtalo de nuevo.');
    }
  }

  // Unidades que pide el carrito por producto.
  const necesita = new Map<number, number>();
  const sumar = (id: number, n: number) => necesita.set(id, (necesita.get(id) ?? 0) + n);
  for (const l of carrito.lineas) {
    if (l.kitId != null) for (const c of componentes.get(l.kitId) ?? []) sumar(c.productoId, c.cantidad * l.cantidad);
    else if (l.productoId != null) sumar(l.productoId, l.cantidad);
  }

  const libres = new Map<number, number>();
  if (necesita.size > 0) {
    const filas = await llamar<{ product_id: number; free_units: number }[]>('get_availability', {
      p_product_ids: [...necesita.keys()],
      p_start: carrito.inicio,
      p_end: carrito.fin,
    });
    for (const f of filas ?? []) libres.set(f.product_id, f.free_units);
  }
  const alcanza = (id: number) => (libres.get(id) ?? 0) >= (necesita.get(id) ?? 0);

  const resultado: Disponibilidad = {};
  for (const l of carrito.lineas) {
    if (l.kitId != null) {
      const partes = componentes.get(l.kitId) ?? [];
      resultado[claveLinea(l)] = partes.length > 0 && partes.every((c) => alcanza(c.productoId));
    } else {
      resultado[claveLinea(l)] = l.productoId != null && alcanza(l.productoId);
    }
  }
  return resultado;
}

/**
 * Envía el carrito como solicitud: todo o nada (CA-3.5 a CA-3.9). Si un equipo no
 * alcanza, lanza ErrorCarrito con código P0001 y la base deja el carrito igual.
 */
export async function enviarSolicitud(proposito: string): Promise<ResultadoEnvio> {
  const r = await llamar<{ ok: boolean; request_id: number | null; start_at?: string; end_at?: string; aviso: string | null }>(
    'submit_request', { p_purpose: proposito.trim() },
  );
  // Enviada o vencida, el carrito ya no existe en la base.
  avisarCambio(null);
  // ok: true siempre es éxito: la solicitud ya existe aunque faltara algún dato.
  if (r?.ok && r.request_id != null) {
    return { tipo: 'enviada', id: r.request_id, inicio: r.start_at ?? null, fin: r.end_at ?? null };
  }
  return { tipo: 'vencido', aviso: r?.aviso ?? AVISO_VENCIDO };
}

const CLAVES_HORARIO = ['slot_minutes', 'pickup_first_time', 'pickup_last_time', 'return_first_time', 'return_last_time'];

/** Reglas de horario de app_settings (lectura pública) para armar el selector de horas. */
export async function leerHorario(): Promise<Horario> {
  let respuesta: { data: { key: string; value: unknown }[] | null; error: ErrorBase | null };
  try {
    respuesta = await supabase.from('app_settings').select('key, value').in('key', CLAVES_HORARIO);
  } catch {
    throw new ErrorCarrito('No pudimos cargar los horarios. Inténtalo de nuevo.');
  }
  if (respuesta.error) {
    if (import.meta.env.DEV) console.error(respuesta.error);
    throw new ErrorCarrito('No pudimos cargar los horarios. Inténtalo de nuevo.');
  }
  const valor = (clave: string) => respuesta.data?.find((f) => f.key === clave)?.value;
  const textoHora = (v: unknown) => (typeof v === 'string' && /^\d{2}:\d{2}$/.test(v) ? v : null);
  const intervalo = Number(valor('slot_minutes'));
  return {
    // Si falta la regla, 30 (PRD r14) solo para armar el selector; la base decide.
    intervalo: Number.isInteger(intervalo) && intervalo > 0 && intervalo <= 720 ? intervalo : 30,
    retiroDesde: textoHora(valor('pickup_first_time')),
    retiroHasta: textoHora(valor('pickup_last_time')),
    devolucionDesde: textoHora(valor('return_first_time')),
    devolucionHasta: textoHora(valor('return_last_time')),
  };
}
