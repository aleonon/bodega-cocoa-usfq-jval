// api/cuentasAdmin.ts contra un Supabase simulado: columnas, filtros, RPC y errores.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const llamadas: { tabla?: string; select?: string; opciones?: unknown; filtros: string[]; rpc?: [string, unknown] }[] = [];
let respuesta: { data?: unknown; count?: number | null; error: unknown } = { data: [], error: null };

vi.mock('../api/supabase', () => ({
  supabase: {
    from(tabla: string) {
      const l: (typeof llamadas)[number] = { tabla, filtros: [] };
      llamadas.push(l);
      const cadena = {
        select(c: string, o?: unknown) { l.select = c; l.opciones = o; return cadena; },
        eq(c: string, v: unknown) { l.filtros.push(`${c}=${String(v)}`); return cadena; },
        order(c: string) { l.filtros.push(`order:${c}`); return cadena; },
        then: (ok: (r: unknown) => unknown) => Promise.resolve(respuesta).then(ok),
      };
      return cadena;
    },
    rpc: vi.fn(async (f: string, p: unknown) => { llamadas.push({ filtros: [], rpc: [f, p] }); return respuesta; }),
  },
}));

const api = await import('../api/cuentasAdmin');

beforeEach(() => {
  llamadas.length = 0;
  respuesta = { data: [], error: null };
});

describe('api/cuentasAdmin', () => {
  it('lista solo las columnas necesarias de profiles, filtradas por estado', async () => {
    respuesta = { error: null, data: [{ id: 'u1', email: 'zz@estud.usfq.edu.ec', full_name: 'Ana', user_type: 'estudiante',
      status: 'pendiente', rejection_reason: null, created_at: '2026-12-01T15:00:00Z' }] };
    const [c] = await api.listarCuentas('pendiente');
    expect(llamadas[0]).toEqual({ tabla: 'profiles', opciones: undefined,
      select: 'id, email, full_name, user_type, status, rejection_reason, created_at',
      filtros: ['status=pendiente', 'order:created_at'] });
    expect(c).toEqual({ id: 'u1', correo: 'zz@estud.usfq.edu.ec', nombre: 'Ana', tipo: 'estudiante', estado: 'pendiente',
      motivoRechazo: null, registradaEn: '2026-12-01T15:00:00Z' });
  });

  it('cuenta las pendientes sin traer filas', async () => {
    respuesta = { count: 3, error: null };
    expect(await api.contarPendientes()).toBe(3);
    expect(llamadas[0]).toMatchObject({ select: 'id', opciones: { count: 'exact', head: true }, filtros: ['status=pendiente'] });
  });

  it('aprobar y rechazar llaman a las RPC de la base (el motivo va sin espacios sobrantes)', async () => {
    await api.aprobarCuenta('u1');
    await api.rechazarCuenta('u2', '  No es de COCOA  ');
    expect(llamadas.map((l) => l.rpc)).toEqual([
      ['approve_account', { p_id: 'u1' }],
      ['reject_account', { p_id: 'u2', p_reason: 'No es de COCOA' }],
    ]);
  });

  it('un error de permiso se muestra como «No tienes permiso para esta acción.»', async () => {
    for (const error of [
      { code: '42501', message: 'Solo un administrador de COCOA puede hacer esto.' },
      { code: '42501', message: 'permission denied for function approve_account' },
    ]) {
      respuesta = { error };
      await expect(api.aprobarCuenta('u1')).rejects.toThrow('No tienes permiso para esta acción.');
    }
  });

  it('los mensajes propios en español de la base se muestran tal cual; los técnicos no', async () => {
    respuesta = { error: { code: '42501', message: 'No puedes cambiar el estado de tu propia cuenta.' } };
    await expect(api.aprobarCuenta('u1')).rejects.toThrow('No puedes cambiar el estado de tu propia cuenta.');
    respuesta = { error: { code: '22023', message: 'La cuenta está «habilitado» y no puede pasar a «habilitado».' } };
    await expect(api.aprobarCuenta('u1')).rejects.toThrow(api.MENSAJE_YA_REVISADA); // sin el valor interno
    respuesta = { error: { code: '42501', message: 'Necesitas iniciar sesión.' } };
    await expect(api.aprobarCuenta('u1')).rejects.toThrow('Tu sesión venció. Vuelve a entrar.');
    respuesta = { error: { code: '22023', message: 'Escribe un motivo de al menos 5 caracteres.' } };
    await expect(api.rechazarCuenta('u1', 'abc')).rejects.toThrow('Escribe un motivo de al menos 5 caracteres.');
    respuesta = { error: { code: '22023', message: 'invalid input syntax for type uuid: "x"' } };
    await expect(api.aprobarCuenta('x')).rejects.toThrow('No pudimos completar esta acción.');
    respuesta = { error: { code: 'XX000', message: 'boom' } };
    await expect(api.listarCuentas('pendiente')).rejects.toThrow('No pudimos cargar las cuentas.');
  });
});
