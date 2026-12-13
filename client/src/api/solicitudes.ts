// Solicitudes de la persona con sesión. Lee SOLO la vista my_requests, que filtra por
// auth.uid() y respeta RLS (security_invoker): nunca ve solicitudes de otras personas,
// ni unidades concretas, series o costos.
import { conRotulos } from '../utils/estadosSolicitud';
import { caracteresVisibles } from '../utils/texto';
import { supabase } from './supabase';

export type EstadoSolicitud =
  | 'pendiente' | 'aprobada' | 'en_prestamo' | 'devuelta' | 'rechazada' | 'cancelada' | 'vencida';

export type ItemSolicitud = { productoId: number; nombre: string; cantidad: number };

export type Solicitud = {
  id: number;
  estado: EstadoSolicitud;
  inicio: string;
  fin: string;
  proposito: string | null;
  motivoRechazo: string | null;
  creadaEn: string;
  items: ItemSolicitud[];
};

/** Error con un mensaje apto para mostrar a la persona (sin detalles técnicos). */
export class ErrorSolicitudes extends Error {
  readonly paraLaPersona = true;
  constructor(
    mensaje: string,
    /** Equipo que no cupo al editar (CA-9.2), para mostrar el error junto a su línea. */
    readonly productoId: number | null = null,
  ) {
    super(mensaje);
  }
}

const COLUMNAS = 'id, status, start_at, end_at, purpose, rejection_reason, created_at, items';

type Fila = {
  id: number; status: EstadoSolicitud; start_at: string; end_at: string; purpose: string | null;
  rejection_reason: string | null; created_at: string;
  items: { product_id: number; product: string; quantity: number }[] | null;
};

/** Mis solicitudes, de la más reciente a la más antigua. */
export async function listarMisSolicitudes(): Promise<Solicitud[]> {
  // Antes de listar, se pasan a «vencida» las pendientes cuyo inicio ya llegó
  // (docs/api-reservas.md). Es solo un refresco: si falla (por ejemplo, cuenta no
  // habilitada), la lista igual se muestra con lo que diga la base.
  try {
    await supabase.rpc('expire_requests');
  } catch {
    /* sin conexión: la consulta de abajo mostrará el error */
  }

  let respuesta: { data: Fila[] | null; error: unknown };
  try {
    respuesta = await supabase.from('my_requests').select(COLUMNAS).order('created_at', { ascending: false });
  } catch {
    throw new ErrorSolicitudes('No pudimos cargar tus solicitudes. Revisa tu conexión e inténtalo de nuevo.');
  }
  if (respuesta.error) {
    if (import.meta.env.DEV) console.error(respuesta.error);
    throw new ErrorSolicitudes('No pudimos cargar tus solicitudes. Revisa tu conexión e inténtalo de nuevo.');
  }
  return (respuesta.data ?? []).map((f) => ({
    id: f.id,
    estado: f.status,
    inicio: f.start_at,
    fin: f.end_at,
    proposito: f.purpose,
    motivoRechazo: f.rejection_reason,
    creadaEn: f.created_at,
    items: (f.items ?? []).map((i) => ({ productoId: i.product_id, nombre: i.product, cantidad: i.quantity })),
  }));
}

// ---------------------------------------------------------------------
// Administración (E4). La vista admin_requests devuelve cero filas a quien no
// es administrador, y approve_request / reject_request validan el rol en la base.
// ---------------------------------------------------------------------

export type SolicitudAdmin = Solicitud & {
  solicitante: string | null;
  correo: string;
  resueltaEn: string | null;
  /** Entrega (CA-10.2): cuándo y el nombre de quien entregó. Sin entrega, null o ausente. */
  entregadaEn?: string | null;
  entregadaPor?: string | null;
  /** Devolución (CA-10.4): cuándo y el nombre de quien la recibió. */
  recibidaEn?: string | null;
  recibidaPor?: string | null;
};

export type ResultadoAprobacion = { tipo: 'aprobada' } | { tipo: 'vencida' };

const COLUMNAS_ADMIN =
  'id, status, requester_name, requester_email, start_at, end_at, purpose, rejection_reason, created_at, resolved_at, items, delivered_by_name, delivered_at, returned_by_name, returned_at';
const MENSAJE_ADMIN = 'No pudimos cargar las solicitudes. Revisa tu conexión e inténtalo de nuevo.';
const MENSAJE_ACCION = 'No pudimos completar esta acción. Revisa tu conexión e inténtalo de nuevo.';
const MENSAJE_SESION = 'Necesitas iniciar sesión.';
const MENSAJE_PERMISO = 'No tienes permiso para esta acción.';
// Mismos límites y textos que reject_request (CA-4.3, CA-8.6).
const MOTIVO_MIN = 5;
const MOTIVO_MAX = 500;
const MOTIVO_CORTO = `Escribe un motivo de al menos ${MOTIVO_MIN} caracteres.`;
const MOTIVO_LARGO = `El motivo no puede pasar de ${MOTIVO_MAX} caracteres.`;
// SQLSTATE con los que approve_request, reject_request y edit_request responden en español
// (P0001: un equipo no cabe en la ventana; trae `details` = «product_id=N»).
const CODIGOS_PROPIOS = new Set(['22023', 'P0001', 'P0002', '42501']);

type FilaAdmin = Fila & {
  requester_name: string | null; requester_email: string; resolved_at: string | null;
  delivered_by_name: string | null; delivered_at: string | null;
  returned_by_name: string | null; returned_at: string | null;
};
type ErrorBase = { message?: string; code?: string; details?: string | null };

function traducir(error: ErrorBase): ErrorSolicitudes {
  if (import.meta.env.DEV) console.error(error);
  const mensaje = error.message ?? '';
  // Sesión vencida o inválida (PostgREST: «JWT expired», PGRST301/PGRST303): fallo de autenticación real.
  if (/JWT/i.test(mensaje) || error.code === 'PGRST301' || error.code === 'PGRST303') return new ErrorSolicitudes(MENSAJE_SESION);
  // Postgres sin permiso sobre la función o la tabla: hay sesión, pero no alcanza.
  if (/permission denied/i.test(mensaje)) return new ErrorSolicitudes(MENSAJE_PERMISO);
  // Postgres también usa 42501/22023 con textos propios en inglés: esos no se muestran.
  if (/row-level security|violates|invalid input/i.test(mensaje)) return new ErrorSolicitudes(MENSAJE_ACCION);
  // Mensajes propios en español; el estado crudo («en_prestamo») se muestra con su rótulo.
  if (error.code && CODIGOS_PROPIOS.has(error.code) && mensaje) {
    const producto = error.code === 'P0001' ? /product_id=(\d+)/.exec(error.details ?? '')?.[1] : undefined;
    return new ErrorSolicitudes(conRotulos(mensaje), producto ? Number(producto) : null);
  }
  return new ErrorSolicitudes(MENSAJE_ACCION);
}

async function llamar<T>(funcion: string, parametros: Record<string, unknown>): Promise<T> {
  let respuesta: { data: unknown; error: ErrorBase | null };
  try {
    respuesta = await supabase.rpc(funcion, parametros);
  } catch {
    throw new ErrorSolicitudes(MENSAJE_ACCION);
  }
  if (respuesta.error) throw traducir(respuesta.error);
  return respuesta.data as T;
}

/** Todas las solicitudes (CA-4.1), de la más antigua a la más reciente (cola por hora de envío). */
export async function listarSolicitudesAdmin(): Promise<SolicitudAdmin[]> {
  // Refresco: las pendientes cuyo inicio ya llegó pasan a «vencida». Si falla, se lista igual.
  try {
    await supabase.rpc('expire_requests');
  } catch {
    /* sin conexión: la consulta de abajo mostrará el error */
  }
  let respuesta: { data: FilaAdmin[] | null; error: unknown };
  try {
    respuesta = await supabase.from('admin_requests').select(COLUMNAS_ADMIN).order('created_at', { ascending: true });
  } catch {
    throw new ErrorSolicitudes(MENSAJE_ADMIN);
  }
  if (respuesta.error) {
    if (import.meta.env.DEV) console.error(respuesta.error);
    throw new ErrorSolicitudes(MENSAJE_ADMIN);
  }
  return (respuesta.data ?? []).map((f) => ({
    id: f.id,
    estado: f.status,
    inicio: f.start_at,
    fin: f.end_at,
    proposito: f.purpose,
    motivoRechazo: f.rejection_reason,
    creadaEn: f.created_at,
    resueltaEn: f.resolved_at,
    solicitante: f.requester_name,
    correo: f.requester_email,
    items: (f.items ?? []).map((i) => ({ productoId: i.product_id, nombre: i.product, cantidad: i.quantity })),
    entregadaEn: f.delivered_at,
    entregadaPor: f.delivered_by_name,
    recibidaEn: f.returned_at,
    recibidaPor: f.returned_by_name,
  }));
}

/**
 * Aprueba la solicitud completa (CA-4.2). Si su inicio ya pasó, la base la deja
 * «vencida» y lo devuelve sin error (CA-4.5). CA-4.7 llega como error en español.
 */
export async function aprobarSolicitud(id: number): Promise<ResultadoAprobacion> {
  const r = await llamar<{ ok: boolean; status: string } | null>('approve_request', { p_id: id });
  if (r?.ok) return { tipo: 'aprobada' };
  if (r?.status === 'vencida') return { tipo: 'vencida' };
  throw new ErrorSolicitudes(MENSAJE_ACCION);
}

/**
 * Rechaza la solicitud completa con motivo (5–500 caracteres) y libera sus unidades (CA-4.3).
 * El mínimo cuenta solo caracteres visibles, como la base (CA-8.6): un motivo de espacios,
 * tabuladores, saltos de línea o caracteres invisibles no llega a la base.
 */
export async function rechazarSolicitud(id: number, motivo: string): Promise<void> {
  const texto = motivo.trim();
  if (caracteresVisibles(texto) < MOTIVO_MIN) throw new ErrorSolicitudes(MOTIVO_CORTO);
  if ([...texto].length > MOTIVO_MAX) throw new ErrorSolicitudes(MOTIVO_LARGO);
  await llamar('reject_request', { p_id: id, p_reason: texto });
}

// ---------------------------------------------------------------------
// Edición por el administrador (CA-9.1 a CA-9.5, RC2-01). edit_request valida el rol,
// el estado, la ventana y la disponibilidad en la base, en una sola transacción.
// ---------------------------------------------------------------------

export type CambiosSolicitud = {
  /** ISO con zona (p. ej. «2026-12-20T10:00:00-05:00»). */
  inicio: string;
  fin: string;
  items: { productoId: number; cantidad: number }[];
  /** Opcional; va al historial y al aviso para la persona. */
  motivo?: string;
};

export type SolicitudEditada = Pick<Solicitud, 'estado' | 'inicio' | 'fin' | 'items'>;

// Mismos límites y textos que edit_request.
const MAX_ITEMS = 200;
const MAX_CANTIDAD = 1000;

type RespuestaEdicion = {
  ok: boolean; request_id: number; status: EstadoSolicitud; start_at: string; end_at: string;
  items: { product_id: number; product: string; quantity: number }[] | null;
};

/**
 * Cambia fechas e ítems de una solicitud pendiente o aprobada (CA-9.1); conserva su estado.
 * Si un equipo no cabe, la base no cambia nada (CA-9.2) y el error trae `productoId`.
 */
export async function editarSolicitud(id: number, cambios: CambiosSolicitud): Promise<SolicitudEditada> {
  const items = cambios.items;
  if (items.length === 0) throw new ErrorSolicitudes('Agrega al menos un equipo a la solicitud.');
  if (items.length > MAX_ITEMS) throw new ErrorSolicitudes(`Una solicitud puede tener como máximo ${MAX_ITEMS} equipos.`);
  for (const i of items) {
    if (!Number.isInteger(i.cantidad) || i.cantidad < 1) throw new ErrorSolicitudes('La cantidad debe ser al menos 1.', i.productoId);
    if (i.cantidad > MAX_CANTIDAD) throw new ErrorSolicitudes('La cantidad es demasiado grande.', i.productoId);
  }
  const motivo = cambios.motivo?.trim() ?? '';
  if ([...motivo].length > MOTIVO_MAX) throw new ErrorSolicitudes(MOTIVO_LARGO);

  const r = await llamar<RespuestaEdicion | null>('edit_request', {
    p_id: id,
    p_start: cambios.inicio,
    p_end: cambios.fin,
    p_items: items.map((i) => ({ product_id: i.productoId, quantity: i.cantidad })),
    p_reason: motivo || null,
  });
  if (!r?.ok) throw new ErrorSolicitudes(MENSAJE_ACCION);
  return {
    estado: r.status,
    inicio: r.start_at,
    fin: r.end_at,
    items: (r.items ?? []).map((i) => ({ productoId: i.product_id, nombre: i.product, cantidad: i.quantity })),
  };
}

// ---------------------------------------------------------------------
// Entrega y devolución (CA-10.1 a CA-10.5, RC2-02). deliver_request y return_request
// validan el rol, el estado y que el checklist esté completo, en la base.
// ---------------------------------------------------------------------

export type ItemMarcado = { productoId: number; cantidad: number };
/** Lo que quedó registrado al entregar: con esto se arma el PDF (CA-10.3), no con la copia en pantalla. */
export type ResultadoEntrega = {
  estado: 'en_prestamo'; entregadaEn: string; entregadaPor: string | null;
  inicio: string; fin: string; items: ItemSolicitud[];
};
export type ResultadoDevolucion = { estado: 'devuelta'; recibidaEn: string; recibidaPor: string | null };

type RespuestaEntrega = {
  ok: boolean; status: string; delivered_at: string; delivered_by_name: string | null;
  start_at: string; end_at: string; items: { product_id: number; product: string; quantity: number }[] | null;
};
type RespuestaDevolucion = { ok: boolean; status: string; returned_at: string; returned_by_name: string | null };

/**
 * Ítems marcados con su cantidad. La base exige que coincidan EXACTAMENTE con los de la
 * solicitud: si alguien la editó mientras se revisaba, responde «no coincide, recarga».
 */
function marcadosValidos(marcados: ItemMarcado[], que: string) {
  if (marcados.length === 0) throw new ErrorSolicitudes(`Marca todos los equipos antes de confirmar ${que}.`);
  return marcados.map((i) => ({ product_id: i.productoId, quantity: i.cantidad }));
}

/**
 * Entrega la solicitud aprobada (CA-10.2): pasa a «En préstamo». `marcados` son los ítems
 * del checklist con su cantidad; si falta uno o no coinciden, la base responde en español.
 */
export async function entregarSolicitud(id: number, marcados: ItemMarcado[]): Promise<ResultadoEntrega> {
  const r = await llamar<RespuestaEntrega | null>('deliver_request', {
    p_id: id, p_checked_items: marcadosValidos(marcados, 'la entrega'),
  });
  if (!r?.ok) throw new ErrorSolicitudes(MENSAJE_ACCION);
  return {
    estado: 'en_prestamo', entregadaEn: r.delivered_at, entregadaPor: r.delivered_by_name,
    inicio: r.start_at, fin: r.end_at,
    items: (r.items ?? []).map((i) => ({ productoId: i.product_id, nombre: i.product, cantidad: i.quantity })),
  };
}

/** Recibe la devolución de una solicitud en préstamo (CA-10.4): pasa a «Devuelta» y libera sus unidades. */
export async function registrarDevolucion(id: number, marcados: ItemMarcado[]): Promise<ResultadoDevolucion> {
  const r = await llamar<RespuestaDevolucion | null>('return_request', {
    p_id: id, p_checked_items: marcadosValidos(marcados, 'la devolución'),
  });
  if (!r?.ok) throw new ErrorSolicitudes(MENSAJE_ACCION);
  return { estado: 'devuelta', recibidaEn: r.returned_at, recibidaPor: r.returned_by_name };
}
