// api/carrito.ts y api/solicitudes.ts contra un Supabase simulado: qué función se llama,
// con qué parámetros exactos (04_reservas.sql) y cómo se traducen datos y errores.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Respuesta = { data: unknown; error: unknown };
const llamadas: { funcion: string; parametros: unknown }[] = [];
const consultas: { tabla: string; columnas: string; filtros: string[] }[] = [];
let rpc: (funcion: string, parametros: unknown) => Respuesta | Promise<Respuesta>;
let tablas: Record<string, Respuesta> = {};

vi.mock('../api/supabase', () => ({
  supabase: {
    rpc: async (funcion: string, parametros?: unknown) => {
      llamadas.push({ funcion, parametros });
      return rpc(funcion, parametros);
    },
    from(tabla: string) {
      const consulta = { tabla, columnas: '', filtros: [] as string[] };
      consultas.push(consulta);
      const cadena = {
        select(c: string) { consulta.columnas = c; return cadena; },
        in(c: string, v: unknown[]) { consulta.filtros.push(`${c} in ${v.join(',')}`); return cadena; },
        order(c: string) { consulta.filtros.push(`order ${c}`); return cadena; },
        then: (ok: (r: unknown) => unknown, mal: (e: unknown) => unknown) =>
          Promise.resolve(tablas[tabla] ?? { data: [], error: null }).then(ok, mal),
      };
      return cadena;
    },
  },
}));
vi.mock('../api/catalogo', () => ({
  listarKits: vi.fn(async () => [{
    id: 7, nombre: 'KIT FX3', slug: 'kit', descripcion: null, imagenUrl: null,
    componentes: [{ productoId: 1, nombre: 'Sony FX3', cantidad: 1, slug: null }, { productoId: 3, nombre: 'Trípode', cantidad: 2, slug: null }],
  }]),
}));

const api = await import('../api/carrito');
const solicitudes = await import('../api/solicitudes');

const CARRITO_JSON = {
  cart: {
    id: 12, start_at: '2099-01-10T15:00:00+00:00', end_at: '2099-01-10T17:00:00+00:00',
    created_at: '2099-01-01T13:00:00+00:00', expires_at: '2099-01-01T14:00:00+00:00',
    items: [
      { product_id: 3, kit_id: null, name: 'Trípode', quantity: 1 },
      { product_id: null, kit_id: 7, name: 'KIT FX3', quantity: 2 },
    ],
  },
  aviso: null,
};
const ok = (data: unknown): Respuesta => ({ data, error: null });
const falla = (message: string, code: string | null = '22023', details: string | null = null): Respuesta =>
  ({ data: null, error: { message, code, details } });

beforeEach(() => {
  llamadas.length = 0;
  consultas.length = 0;
  tablas = {};
  rpc = () => ok(CARRITO_JSON);
});

describe('agregarAlCarrito (CA-3.1)', () => {
  it('llama a add_to_cart con el producto, kit nulo y la cantidad', async () => {
    expect(await api.agregarAlCarrito({ productoId: 2, cantidad: 2 })).toEqual({ ok: true });
    expect(llamadas).toEqual([{ funcion: 'add_to_cart', parametros: { p_product_id: 2, p_kit_id: null, p_quantity: 2 } }]);
  });

  it('para un kit manda solo p_kit_id', async () => {
    await api.agregarAlCarrito({ kitId: 7, cantidad: 1 });
    expect(llamadas[0]!.parametros).toEqual({ p_product_id: null, p_kit_id: 7, p_quantity: 1 });
  });

  it('pasar el tope devuelve el mensaje de la base tal cual', async () => {
    rpc = () => falla('Solo hay 3 unidades de este equipo.');
    expect(await api.agregarAlCarrito({ productoId: 2, cantidad: 4 }))
      .toEqual({ ok: false, mensaje: 'Solo hay 3 unidades de este equipo.' });
  });

  it('traduce los errores técnicos y nunca muestra el texto en inglés', async () => {
    rpc = () => falla('permission denied for function add_to_cart', '42501');
    expect(await api.agregarAlCarrito({ productoId: 2, cantidad: 1 })).toEqual({ ok: false, mensaje: 'Necesitas iniciar sesión.' });
    rpc = () => falla('Failed to fetch', null);
    expect(await api.agregarAlCarrito({ productoId: 2, cantidad: 1 }))
      .toEqual({ ok: false, mensaje: 'No pudimos completar este paso. Revisa tu conexión e inténtalo de nuevo.' });
    rpc = () => { throw new Error('TypeError: network'); };
    const r = await api.agregarAlCarrito({ productoId: 2, cantidad: 1 });
    expect(r.ok === false && r.mensaje).toBe('No pudimos completar este paso. Revisa tu conexión e inténtalo de nuevo.');
  });
});

describe('obtenerCarrito y cambios (CA-3.2)', () => {
  it('get_cart sin parámetros y con los campos renombrados', async () => {
    const r = await api.obtenerCarrito();
    expect(llamadas).toEqual([{ funcion: 'get_cart', parametros: undefined }]);
    expect(r).toEqual({
      aviso: null,
      carrito: {
        id: 12, inicio: '2099-01-10T15:00:00+00:00', fin: '2099-01-10T17:00:00+00:00', venceEn: '2099-01-01T14:00:00+00:00',
        lineas: [
          { productoId: 3, kitId: null, nombre: 'Trípode', cantidad: 1 },
          { productoId: null, kitId: 7, nombre: 'KIT FX3', cantidad: 2 },
        ],
      },
    });
  });

  it('carrito vencido: sin carrito y con el aviso', async () => {
    rpc = () => ok({ cart: null, aviso: 'Tu carrito venció. Vuelve a armarlo.' });
    expect(await api.obtenerCarrito()).toEqual({ carrito: null, aviso: 'Tu carrito venció. Vuelve a armarlo.' });
  });

  it('subir la cantidad suma la diferencia con add_to_cart', async () => {
    await api.cambiarCantidad({ productoId: 3, kitId: null, nombre: 'Trípode', cantidad: 1 }, 3);
    expect(llamadas).toEqual([{ funcion: 'add_to_cart', parametros: { p_product_id: 3, p_kit_id: null, p_quantity: 2 } }]);
  });

  it('bajar la cantidad quita la línea y la vuelve a agregar con la nueva cantidad', async () => {
    await api.cambiarCantidad({ productoId: null, kitId: 7, nombre: 'KIT FX3', cantidad: 2 }, 1);
    expect(llamadas).toEqual([
      { funcion: 'remove_from_cart', parametros: { p_product_id: null, p_kit_id: 7 } },
      { funcion: 'add_to_cart', parametros: { p_product_id: null, p_kit_id: 7, p_quantity: 1 } },
    ]);
  });

  it('si al bajar falla el segundo paso, lo dice con el nombre del equipo', async () => {
    rpc = (f) => (f === 'add_to_cart' ? falla('Este equipo no tiene unidades disponibles.') : ok(CARRITO_JSON));
    await expect(api.cambiarCantidad({ productoId: 3, kitId: null, nombre: 'Trípode', cantidad: 2 }, 1))
      .rejects.toThrow('No pudimos cambiar la cantidad y «Trípode» quedó fuera de tu carrito. Este equipo no tiene unidades disponibles.');
  });

  it('si al quitar el carrito ya venció, no lo vuelve a crear', async () => {
    rpc = () => ok({ cart: null, aviso: 'Tu carrito venció. Vuelve a armarlo.' });
    const r = await api.cambiarCantidad({ productoId: 3, kitId: null, nombre: 'Trípode', cantidad: 2 }, 1);
    expect(r.aviso).toBe('Tu carrito venció. Vuelve a armarlo.');
    expect(llamadas.map((l) => l.funcion)).toEqual(['remove_from_cart']);
  });
});

describe('fijarVentana (CA-3.3)', () => {
  it('manda inicio y fin con zona a set_cart_window', async () => {
    await api.fijarVentana('2099-01-10T10:00:00-05:00', '2099-01-10T12:00:00-05:00');
    expect(llamadas).toEqual([{ funcion: 'set_cart_window',
      parametros: { p_start: '2099-01-10T10:00:00-05:00', p_end: '2099-01-10T12:00:00-05:00' } }]);
  });

  it('los errores de regla llegan en español; la fecha mal formada se traduce', async () => {
    rpc = () => falla('Los retiros son de 08:30 a 17:00 (hora de Ecuador).');
    await expect(api.fijarVentana('a', 'b')).rejects.toThrow('Los retiros son de 08:30 a 17:00 (hora de Ecuador).');
    rpc = () => falla('invalid input syntax for type timestamp with time zone: "a"', '22007');
    await expect(api.fijarVentana('a', 'b')).rejects.toThrow('Revisa la fecha y la hora elegidas.');
  });
});

describe('consultarDisponibilidad (CA-3.4)', () => {
  const carrito = {
    id: 12, inicio: '2099-01-10T15:00:00Z', fin: '2099-01-10T17:00:00Z', venceEn: '2099-01-01T14:00:00Z',
    lineas: [
      { productoId: 3, kitId: null, nombre: 'Trípode', cantidad: 1 },
      { productoId: null, kitId: 7, nombre: 'KIT FX3', cantidad: 2 },
    ],
  };

  it('expande el kit, suma el producto suelto con el del kit y consulta una vez', async () => {
    // Trípode: 1 suelto + 2 kits × 2 = 5. Sony FX3: 2 kits × 1 = 2.
    rpc = () => ok([{ product_id: 1, total_units: 3, free_units: 2 }, { product_id: 3, total_units: 6, free_units: 5 }]);
    expect(await api.consultarDisponibilidad(carrito)).toEqual({ 'p:3': true, 'k:7': true });
    expect(llamadas).toEqual([{ funcion: 'get_availability',
      parametros: { p_product_ids: [3, 1], p_start: '2099-01-10T15:00:00Z', p_end: '2099-01-10T17:00:00Z' } }]);
  });

  it('si la suma no alcanza, ambas líneas quedan «No disponible»', async () => {
    rpc = () => ok([{ product_id: 1, total_units: 3, free_units: 2 }, { product_id: 3, total_units: 6, free_units: 4 }]);
    expect(await api.consultarDisponibilidad(carrito)).toEqual({ 'p:3': false, 'k:7': false });
  });

  it('un producto que la base no devuelve no está disponible', async () => {
    rpc = () => ok([{ product_id: 1, total_units: 3, free_units: 2 }]);
    expect(await api.consultarDisponibilidad(carrito)).toEqual({ 'p:3': false, 'k:7': false });
  });
});

describe('consultarDisponibilidad · kits sin datos', () => {
  const conKit = (kitId: number) => ({
    id: 12, inicio: '2099-01-10T15:00:00Z', fin: '2099-01-10T17:00:00Z', venceEn: 'x',
    lineas: [{ productoId: null, kitId, nombre: 'Kit', cantidad: 1 }],
  });

  it('un kit que no aparece en v_kits queda «No disponible» sin consultar productos', async () => {
    expect(await api.consultarDisponibilidad(conKit(99))).toEqual({ 'k:99': false });
    expect(llamadas).toEqual([]);
  });

  it('si falla la lectura de kits, error en español', async () => {
    const { listarKits } = await import('../api/catalogo');
    vi.mocked(listarKits).mockRejectedValueOnce(new Error('FetchError'));
    await expect(api.consultarDisponibilidad(conKit(7))).rejects.toThrow('No pudimos consultar la disponibilidad. Inténtalo de nuevo.');
  });
});

describe('enviarSolicitud (CA-3.5 a CA-3.9)', () => {
  it('llama a submit_request con el propósito sin espacios y devuelve la solicitud', async () => {
    rpc = () => ok({ ok: true, request_id: 42, status: 'pendiente', start_at: 'i', end_at: 'f', aviso: null });
    expect(await api.enviarSolicitud('  Documental  ')).toEqual({ tipo: 'enviada', id: 42, inicio: 'i', fin: 'f' });
    expect(llamadas).toEqual([{ funcion: 'submit_request', parametros: { p_purpose: 'Documental' } }]);
  });

  it('ok: true siempre es éxito, aunque falten las fechas', async () => {
    rpc = () => ok({ ok: true, request_id: 43, status: 'pendiente', aviso: null });
    expect(await api.enviarSolicitud('x')).toEqual({ tipo: 'enviada', id: 43, inicio: null, fin: null });
  });

  it('carrito vencido: aviso, no error', async () => {
    rpc = () => ok({ ok: false, request_id: null, aviso: 'Tu carrito venció. Vuelve a armarlo.' });
    expect(await api.enviarSolicitud('x')).toEqual({ tipo: 'vencido', aviso: 'Tu carrito venció. Vuelve a armarlo.' });
  });

  it('«ya no disponible» (P0001) conserva el mensaje con el nombre y el producto', async () => {
    rpc = () => falla('Ese equipo ya no está disponible en esas fechas. Equipo: Trípode.', 'P0001', 'product_id=3');
    const error = await api.enviarSolicitud('x').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(api.ErrorCarrito);
    expect(error).toMatchObject({
      message: 'Ese equipo ya no está disponible en esas fechas. Equipo: Trípode.', codigo: 'P0001', productoId: 3,
    });
  });
});

describe('leerHorario', () => {
  it('lee solo las reglas de horario de app_settings', async () => {
    tablas.app_settings = ok([
      { key: 'slot_minutes', value: 30 }, { key: 'pickup_first_time', value: '08:30' },
      { key: 'pickup_last_time', value: '17:00' }, { key: 'return_first_time', value: null },
    ]);
    expect(await api.leerHorario()).toEqual({
      intervalo: 30, retiroDesde: '08:30', retiroHasta: '17:00', devolucionDesde: null, devolucionHasta: null,
    });
    expect(consultas).toEqual([{ tabla: 'app_settings', columnas: 'key, value',
      filtros: ['key in slot_minutes,pickup_first_time,pickup_last_time,return_first_time,return_last_time'] }]);
  });
});

describe('api/solicitudes · listarMisSolicitudes', () => {
  it('vence lo pendiente, lee my_requests sin columnas de más y renombra', async () => {
    rpc = () => ok(0);
    tablas.my_requests = ok([{
      id: 42, status: 'pendiente', start_at: 'i', end_at: 'f', purpose: 'Doc', rejection_reason: null, created_at: 'c',
      items: [{ product_id: 3, product: 'Trípode', quantity: 5 }], user_id: 'otra-persona',
    }]);
    expect(await solicitudes.listarMisSolicitudes()).toEqual([{
      id: 42, estado: 'pendiente', inicio: 'i', fin: 'f', proposito: 'Doc', motivoRechazo: null, creadaEn: 'c',
      items: [{ productoId: 3, nombre: 'Trípode', cantidad: 5 }],
    }]);
    expect(llamadas.map((l) => l.funcion)).toEqual(['expire_requests']);
    expect(consultas).toEqual([{ tabla: 'my_requests', filtros: ['order created_at'],
      columnas: 'id, status, start_at, end_at, purpose, rejection_reason, created_at, items' }]);
  });

  it('si expire_requests falla igual lista; si falla la vista, error en español', async () => {
    rpc = () => falla('Tu cuenta está en revisión; podrás solicitar cuando COCOA la habilite.', '42501');
    tablas.my_requests = ok([]);
    expect(await solicitudes.listarMisSolicitudes()).toEqual([]);
    tablas.my_requests = falla('relation does not exist', '42P01');
    await expect(solicitudes.listarMisSolicitudes())
      .rejects.toThrow('No pudimos cargar tus solicitudes. Revisa tu conexión e inténtalo de nuevo.');
  });
});
