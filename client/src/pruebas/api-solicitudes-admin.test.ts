// api/solicitudes.ts · administración (CA-4.1 a CA-4.5, CA-4.7, CA-9.1 a CA-9.5, CA-10.1 a CA-10.5) contra un Supabase simulado.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Respuesta = { data: unknown; error: unknown };
const llamadas: { funcion: string; parametros: unknown }[] = [];
const consultas: { tabla: string; columnas: string; filtros: string[] }[] = [];
let rpc: (funcion: string) => Respuesta;
let vista: Respuesta = { data: [], error: null };

vi.mock('../api/supabase', () => ({
  supabase: {
    rpc: async (funcion: string, parametros?: unknown) => {
      llamadas.push({ funcion, parametros });
      return rpc(funcion);
    },
    from(tabla: string) {
      const consulta = { tabla, columnas: '', filtros: [] as string[] };
      consultas.push(consulta);
      const cadena = {
        select(c: string) { consulta.columnas = c; return cadena; },
        order(c: string, o?: { ascending?: boolean }) { consulta.filtros.push(`order ${c} ${o?.ascending ? 'asc' : 'desc'}`); return cadena; },
        then: (ok: (r: unknown) => unknown, mal: (e: unknown) => unknown) => Promise.resolve(vista).then(ok, mal),
      };
      return cadena;
    },
  },
}));

const api = await import('../api/solicitudes');
const ok = (data: unknown): Respuesta => ({ data, error: null });
const falla = (message: string, code: string | null = '22023'): Respuesta => ({ data: null, error: { message, code } });

beforeEach(() => {
  llamadas.length = 0;
  consultas.length = 0;
  rpc = () => ok({ ok: true, status: 'aprobada', message: null });
  vista = { data: [], error: null };
});

describe('listarSolicitudesAdmin (CA-4.1)', () => {
  it('vence lo pendiente, lee admin_requests con columnas explícitas y en orden de llegada', async () => {
    rpc = () => ok(0);
    vista = ok([{
      id: 42, status: 'pendiente', status_label: 'Pendiente de aprobación', user_id: 'u9',
      requester_name: 'Ana Pérez', requester_email: 'ana@estud.usfq.edu.ec', start_at: 'i', end_at: 'f',
      purpose: 'Doc', rejection_reason: null, created_at: 'c', resolved_by: null, resolved_at: null,
      items: [{ product_id: 3, product: 'Trípode', quantity: 2 }],
    }]);
    expect(await api.listarSolicitudesAdmin()).toEqual([{
      id: 42, estado: 'pendiente', solicitante: 'Ana Pérez', correo: 'ana@estud.usfq.edu.ec', inicio: 'i', fin: 'f',
      proposito: 'Doc', motivoRechazo: null, creadaEn: 'c', resueltaEn: null,
      items: [{ productoId: 3, nombre: 'Trípode', cantidad: 2 }],
    }]);
    expect(llamadas.map((l) => l.funcion)).toEqual(['expire_requests']);
    expect(consultas).toEqual([{ tabla: 'admin_requests', filtros: ['order created_at asc'],
      columnas: 'id, status, requester_name, requester_email, start_at, end_at, purpose, rejection_reason, created_at, resolved_at, items, delivered_by_name, delivered_at, returned_by_name, returned_at' }]);
  });

  it('si expire_requests responde con error, igual lista', async () => {
    rpc = () => falla('Tu cuenta no está habilitada para solicitar equipos.', '42501');
    vista = ok([]);
    expect(await api.listarSolicitudesAdmin()).toEqual([]);
  });

  it('si falla la vista, error en español', async () => {
    vista = falla('relation does not exist', '42P01');
    await expect(api.listarSolicitudesAdmin())
      .rejects.toThrow('No pudimos cargar las solicitudes. Revisa tu conexión e inténtalo de nuevo.');
  });
});

describe('aprobarSolicitud (CA-4.2, CA-4.5, CA-4.7)', () => {
  it('llama a approve_request con p_id', async () => {
    expect(await api.aprobarSolicitud(42)).toEqual({ tipo: 'aprobada' });
    expect(llamadas).toEqual([{ funcion: 'approve_request', parametros: { p_id: 42 } }]);
  });

  it('CA-4.5: {ok:false, status:"vencida"} no es un error', async () => {
    rpc = () => ok({ ok: false, status: 'vencida', message: 'La solicitud venció: su inicio ya pasó y no se puede aprobar.' });
    expect(await api.aprobarSolicitud(42)).toEqual({ tipo: 'vencida' });
  });

  it('CA-4.7 y estado no pendiente: el mensaje de la base tal cual', async () => {
    const texto = 'No se puede aprobar: «Atomos Disco duro Mastercaddy 4k» ya no está disponible (mantenimiento o baja). Rechaza la solicitud con un motivo.';
    rpc = () => falla(texto);
    await expect(api.aprobarSolicitud(42)).rejects.toThrow(texto);
    rpc = () => falla('La solicitud está «aprobada» y no se puede aprobar.');
    await expect(api.aprobarSolicitud(42)).rejects.toThrow('La solicitud está «Aprobada» y no se puede aprobar.');
  });

  it('el estado crudo de la base se muestra con su rótulo en todos los estados', async () => {
    const casos: [string, string][] = [
      ['en_prestamo', 'En préstamo'], ['pendiente', 'Pendiente de aprobación'], ['aprobada', 'Aprobada'],
      ['devuelta', 'Devuelta'], ['rechazada', 'Rechazada'], ['vencida', 'Vencida'], ['cancelada', 'Cancelada'],
    ];
    for (const [crudo, rotulo] of casos) {
      rpc = () => falla(`La solicitud está «${crudo}» y no se puede rechazar.`);
      const error = await api.rechazarSolicitud(42, 'Una unidad está en mantenimiento').catch((e: Error) => e);
      expect((error as Error).message).toBe(`La solicitud está «${rotulo}» y no se puede rechazar.`);
    }
    // Lo que va entre comillas y no es un estado (por ejemplo, un nombre de equipo) no cambia.
    rpc = () => falla('No se puede aprobar: «kit_audio» ya no está disponible (mantenimiento o baja). Rechaza la solicitud con un motivo.');
    await expect(api.aprobarSolicitud(42)).rejects.toThrow('«kit_audio»');
  });

  it('CA-4.6 y errores técnicos se traducen', async () => {
    rpc = () => falla('Solo un administrador de COCOA puede hacer esto.', '42501');
    await expect(api.aprobarSolicitud(42)).rejects.toThrow('Solo un administrador de COCOA puede hacer esto.');
    rpc = () => falla('permission denied for function approve_request', '42501');
    await expect(api.aprobarSolicitud(42)).rejects.toThrow('No tienes permiso para esta acción.');
    rpc = () => falla('JWT expired', 'PGRST301');
    await expect(api.aprobarSolicitud(42)).rejects.toThrow('Necesitas iniciar sesión.');
    rpc = () => falla('No suitable key or wrong key type', 'PGRST301');
    await expect(api.aprobarSolicitud(42)).rejects.toThrow('Necesitas iniciar sesión.');
    rpc = () => falla('Necesitas iniciar sesión.', '42501'); // la base, sin auth.uid()
    await expect(api.aprobarSolicitud(42)).rejects.toThrow('Necesitas iniciar sesión.');
    rpc = () => falla('Failed to fetch', null);
    await expect(api.aprobarSolicitud(42)).rejects.toThrow('No pudimos completar esta acción. Revisa tu conexión e inténtalo de nuevo.');
    rpc = () => falla('new row violates row-level security policy for table "requests"', '42501');
    await expect(api.aprobarSolicitud(42)).rejects.toThrow('No pudimos completar esta acción.');
    rpc = () => ok({ ok: false, status: 'rara' });
    await expect(api.aprobarSolicitud(42)).rejects.toThrow('No pudimos completar esta acción.');
  });
});

describe('rechazarSolicitud (CA-4.3)', () => {
  it('llama a reject_request con p_id y el motivo sin espacios', async () => {
    rpc = () => ok({ ok: true, status: 'rechazada', message: null });
    await api.rechazarSolicitud(42, '  Una unidad está en mantenimiento  ');
    expect(llamadas).toEqual([{ funcion: 'reject_request', parametros: { p_id: 42, p_reason: 'Una unidad está en mantenimiento' } }]);
  });

  it('el motivo que la base rechaza llega en español', async () => {
    rpc = () => falla('Escribe un motivo de al menos 5 caracteres.');
    await expect(api.rechazarSolicitud(42, 'Motivo válido')).rejects.toThrow('Escribe un motivo de al menos 5 caracteres.');
    rpc = () => falla('El motivo no puede pasar de 500 caracteres.');
    await expect(api.rechazarSolicitud(42, 'Motivo válido')).rejects.toThrow('El motivo no puede pasar de 500 caracteres.');
  });

  it('CA-8.6: valida con la misma regla de caracteres visibles que la base, sin llamarla', async () => {
    const invisibles = [
      'no', '     ', '\t\t\t\t\t\t', '\n\n\n\n\n\n', ' \t\n\r ',
      '\u00a0\u00a0\u00a0\u00a0\u00a0', // espacio sin quiebre
      '\u200b\u200b\u200b\u200b\u200b\u200b', // ancho cero
      '\u3000\u3000\u3000\u3000\u3000', // espacio ideográfico
      '\u3164\u3164\u3164\u3164\u3164', // relleno Hangul
      'ab\u200bc\u200bd', // 4 visibles
    ];
    for (const motivo of invisibles) {
      await expect(api.rechazarSolicitud(42, motivo)).rejects.toThrow('Escribe un motivo de al menos 5 caracteres.');
    }
    await expect(api.rechazarSolicitud(42, 'x'.repeat(501))).rejects.toThrow('El motivo no puede pasar de 500 caracteres.');
    expect(llamadas).toEqual([]);
  });

  it('5 visibles bastan aunque haya invisibles entre medio; 500 exactos también', async () => {
    rpc = () => ok({ ok: true, status: 'rechazada', message: null });
    await api.rechazarSolicitud(42, 'da\u200bño\ts');
    await api.rechazarSolicitud(42, 'ñ'.repeat(500));
    expect(llamadas).toHaveLength(2);
  });
});

describe('editarSolicitud (CA-9.1 a CA-9.5)', () => {
  const CAMBIOS = {
    inicio: '2099-01-11T14:00:00-05:00', fin: '2099-01-11T16:30:00-05:00',
    items: [{ productoId: 10, cantidad: 2 }, { productoId: 5, cantidad: 6 }], motivo: '  Pedido del docente  ',
  };

  it('llama a edit_request con la firma documentada y devuelve la solicitud como quedó', async () => {
    rpc = () => ok({
      ok: true, request_id: 42, status: 'aprobada', start_at: '2099-01-11T19:00:00+00:00', end_at: '2099-01-11T21:30:00+00:00',
      items: [{ product_id: 5, product: 'Avenger Steel Baby Stand', quantity: 6 }, { product_id: 10, product: 'Tascam DR-05', quantity: 2 }],
    });
    const r = await api.editarSolicitud(42, CAMBIOS);
    expect(llamadas).toEqual([{ funcion: 'edit_request', parametros: {
      p_id: 42, p_start: CAMBIOS.inicio, p_end: CAMBIOS.fin,
      p_items: [{ product_id: 10, quantity: 2 }, { product_id: 5, quantity: 6 }], p_reason: 'Pedido del docente',
    } }]);
    expect(r).toEqual({
      estado: 'aprobada', inicio: '2099-01-11T19:00:00+00:00', fin: '2099-01-11T21:30:00+00:00',
      items: [{ productoId: 5, nombre: 'Avenger Steel Baby Stand', cantidad: 6 }, { productoId: 10, nombre: 'Tascam DR-05', cantidad: 2 }],
    });
  });

  it('un motivo vacío o de espacios se envía como null', async () => {
    rpc = () => ok({ ok: true, request_id: 42, status: 'pendiente', start_at: 'a', end_at: 'b', items: [] });
    await api.editarSolicitud(42, { ...CAMBIOS, motivo: '   ' });
    await api.editarSolicitud(42, { ...CAMBIOS, motivo: undefined });
    expect(llamadas.map((l) => (l.parametros as { p_reason: unknown }).p_reason)).toEqual([null, null]);
  });

  it('CA-9.2: si un equipo no cabe, el error trae el mensaje de la base y el productoId', async () => {
    rpc = () => ({ data: null, error: {
      message: 'Ese equipo ya no está disponible en esas fechas. Equipo: Tascam DR-05.', code: 'P0001', details: 'product_id=10',
    } });
    const e = await api.editarSolicitud(42, CAMBIOS).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(api.ErrorSolicitudes);
    expect((e as InstanceType<typeof api.ErrorSolicitudes>).message)
      .toBe('Ese equipo ya no está disponible en esas fechas. Equipo: Tascam DR-05.');
    expect((e as InstanceType<typeof api.ErrorSolicitudes>).productoId).toBe(10);
  });

  it('CA-9.4 y reglas de ventana: los mensajes de la base llegan tal cual, sin productoId', async () => {
    for (const mensaje of ['Esta solicitud ya no se puede editar.', 'El inicio debe ser en el futuro.', 'No hay cambios para guardar.']) {
      rpc = () => falla(mensaje);
      const e = await api.editarSolicitud(42, CAMBIOS).catch((x: unknown) => x) as InstanceType<typeof api.ErrorSolicitudes>;
      expect(e.message).toBe(mensaje);
      expect(e.productoId).toBeNull();
    }
  });

  it('CA-9.5: un estudiante recibe el error de permiso de la base', async () => {
    rpc = () => falla('Solo un administrador de COCOA puede hacer esto.', '42501');
    await expect(api.editarSolicitud(42, CAMBIOS)).rejects.toThrow('Solo un administrador de COCOA puede hacer esto.');
    rpc = () => falla('permission denied for function edit_request', '42501');
    await expect(api.editarSolicitud(42, CAMBIOS)).rejects.toThrow('No tienes permiso para esta acción.');
  });

  it('valida en el cliente sin llamar a la base: lista vacía, cantidades y motivo largo', async () => {
    await expect(api.editarSolicitud(42, { ...CAMBIOS, items: [] })).rejects.toThrow('Agrega al menos un equipo a la solicitud.');
    await expect(api.editarSolicitud(42, { ...CAMBIOS, items: [{ productoId: 10, cantidad: 0 }] }))
      .rejects.toThrow('La cantidad debe ser al menos 1.');
    await expect(api.editarSolicitud(42, { ...CAMBIOS, items: [{ productoId: 10, cantidad: 1.5 }] }))
      .rejects.toThrow('La cantidad debe ser al menos 1.');
    await expect(api.editarSolicitud(42, { ...CAMBIOS, items: [{ productoId: 10, cantidad: 1001 }] }))
      .rejects.toThrow('La cantidad es demasiado grande.');
    await expect(api.editarSolicitud(42, { ...CAMBIOS, motivo: 'x'.repeat(501) }))
      .rejects.toThrow('El motivo no puede pasar de 500 caracteres.');
    expect(llamadas).toEqual([]);
  });

  it('sin conexión o con una respuesta inesperada, un mensaje genérico en español', async () => {
    rpc = () => { throw new Error('Failed to fetch'); };
    await expect(api.editarSolicitud(42, CAMBIOS)).rejects.toThrow('No pudimos completar esta acción. Revisa tu conexión e inténtalo de nuevo.');
    rpc = () => ok(null);
    await expect(api.editarSolicitud(42, CAMBIOS)).rejects.toThrow('No pudimos completar esta acción. Revisa tu conexión e inténtalo de nuevo.');
  });
});

describe('entrega y devolución (CA-10.1 a CA-10.5)', () => {
  it('listarSolicitudesAdmin trae quién y cuándo se entregó y se recibió', async () => {
    rpc = () => ok(0);
    vista = ok([{
      id: 7, status: 'devuelta', requester_name: 'Ana', requester_email: 'ana@estud.usfq.edu.ec', start_at: 'i',
      end_at: 'f', purpose: null, rejection_reason: null, created_at: 'c', resolved_at: 'r', items: [],
      delivered_by_name: 'Admin COCOA', delivered_at: 'e', returned_by_name: 'Otra Admin', returned_at: 'd',
    }]);
    const [s] = await api.listarSolicitudesAdmin();
    expect(s).toMatchObject({ entregadaPor: 'Admin COCOA', entregadaEn: 'e', recibidaPor: 'Otra Admin', recibidaEn: 'd' });
  });

  const MARCADOS = [{ productoId: 2, cantidad: 2 }, { productoId: 3, cantidad: 1 }];

  it('entregarSolicitud manda los ítems marcados con su cantidad y devuelve lo registrado', async () => {
    rpc = () => ok({
      ok: true, status: 'en_prestamo', delivered_at: '2099-01-10T15:30:00Z', delivered_by_name: 'Admin COCOA',
      start_at: 'i', end_at: 'f', items: [{ product_id: 2, product: 'Tascam DR-40', quantity: 2 }],
    });
    expect(await api.entregarSolicitud(42, MARCADOS)).toEqual({
      estado: 'en_prestamo', entregadaEn: '2099-01-10T15:30:00Z', entregadaPor: 'Admin COCOA',
      inicio: 'i', fin: 'f', items: [{ productoId: 2, nombre: 'Tascam DR-40', cantidad: 2 }],
    });
    expect(llamadas).toEqual([{ funcion: 'deliver_request', parametros: {
      p_id: 42, p_checked_items: [{ product_id: 2, quantity: 2 }, { product_id: 3, quantity: 1 }],
    } }]);
  });

  it('registrarDevolucion llama a return_request con los ítems marcados', async () => {
    rpc = () => ok({ ok: true, status: 'devuelta', returned_at: 'd', returned_by_name: null });
    expect(await api.registrarDevolucion(42, MARCADOS)).toEqual({ estado: 'devuelta', recibidaEn: 'd', recibidaPor: null });
    expect(llamadas).toEqual([{ funcion: 'return_request', parametros: {
      p_id: 42, p_checked_items: [{ product_id: 2, quantity: 2 }, { product_id: 3, quantity: 1 }],
    } }]);
  });

  it('sin nada marcado no llama a la base', async () => {
    await expect(api.entregarSolicitud(42, [])).rejects.toThrow('Marca todos los equipos antes de confirmar la entrega.');
    await expect(api.registrarDevolucion(42, [])).rejects.toThrow('Marca todos los equipos antes de confirmar la devolución.');
    expect(llamadas).toEqual([]);
  });

  it('el error de estado llega en español con el rótulo legible', async () => {
    rpc = () => falla('La solicitud está «en_prestamo» y no se puede entregar.');
    await expect(api.entregarSolicitud(42, MARCADOS)).rejects.toThrow('La solicitud está «En préstamo» y no se puede entregar.');
    rpc = () => falla('La solicitud está «aprobada» y no se puede recibir.');
    await expect(api.registrarDevolucion(42, MARCADOS)).rejects.toThrow('La solicitud está «Aprobada» y no se puede recibir.');
    rpc = () => falla('Marca todos los equipos antes de confirmar la entrega.');
    await expect(api.entregarSolicitud(42, MARCADOS)).rejects.toThrow('Marca todos los equipos antes de confirmar la entrega.');
    rpc = () => falla('La ventana de esta solicitud ya terminó. Edita sus fechas antes de entregarla.');
    await expect(api.entregarSolicitud(42, MARCADOS)).rejects.toThrow('La ventana de esta solicitud ya terminó.');
  });

  it('CA-10.5: un estudiante recibe el error de permiso de la base', async () => {
    rpc = () => falla('Solo un administrador de COCOA puede hacer esto.', '42501');
    await expect(api.entregarSolicitud(42, MARCADOS)).rejects.toThrow('Solo un administrador de COCOA puede hacer esto.');
    rpc = () => falla('permission denied for function deliver_request', '42501');
    await expect(api.entregarSolicitud(42, MARCADOS)).rejects.toThrow('No tienes permiso para esta acción.');
  });

  it('una respuesta sin ok se trata como error genérico', async () => {
    rpc = () => ok(null);
    await expect(api.entregarSolicitud(42, MARCADOS)).rejects.toThrow('No pudimos completar esta acción.');
  });
});
