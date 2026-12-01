// api/cuenta.ts contra un Supabase simulado: llamadas a Auth, traducción de
// errores y columnas que se leen o escriben en profiles.
import { AuthApiError } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = { signInWithOtp: vi.fn(), verifyOtp: vi.fn(), getSession: vi.fn(), signOut: vi.fn(), onAuthStateChange: vi.fn() };
const llamadas: { tabla: string; select?: string; update?: Record<string, unknown>; filtros: string[] }[] = [];
let respuestaPerfil: { data: unknown; error: unknown } = { data: null, error: null };

vi.mock('../api/supabase', () => ({
  supabase: {
    auth,
    from(tabla: string) {
      const llamada: (typeof llamadas)[number] = { tabla, filtros: [] };
      llamadas.push(llamada);
      const cadena = {
        select(c: string) { llamada.select = c; return cadena; },
        update(v: Record<string, unknown>) { llamada.update = v; return cadena; },
        eq(c: string, v: unknown) { llamada.filtros.push(`${c}=${String(v)}`); return cadena; },
        maybeSingle: async () => respuestaPerfil,
        then: (ok: (r: unknown) => unknown) => Promise.resolve({ error: null }).then(ok),
      };
      return cadena;
    },
  },
}));

const api = await import('../api/cuenta');

beforeEach(() => {
  for (const f of Object.values(auth)) f.mockReset();
  llamadas.length = 0;
});

describe('enviarCodigo (CA-1.1)', () => {
  it('rechaza correos que no son USFQ antes de llamar a Supabase', async () => {
    for (const correo of ['a@gmail.com', 'a@estud.usfq.edu.ec.evil.com', 'a+x@estud.usfq.edu.ec', 'sinarroba', '']) {
      await expect(api.enviarCodigo(correo)).rejects.toThrow(api.MENSAJE_DOMINIO);
    }
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it('llama a signInWithOtp con shouldCreateUser: true y el correo en minúsculas', async () => {
    auth.signInWithOtp.mockResolvedValue({ data: { user: null, session: null }, error: null });
    await api.enviarCodigo('  A@ESTUD.USFQ.EDU.EC ');
    expect(auth.signInWithOtp).toHaveBeenCalledWith({ email: 'a@estud.usfq.edu.ec', options: { shouldCreateUser: true } });
  });

  it('el rechazo del hook (403) muestra el mensaje de dominio', async () => {
    auth.signInWithOtp.mockResolvedValue({ data: {}, error: new AuthApiError('Usa tu correo USFQ (…@estud.usfq.edu.ec o …@usfq.edu.ec).', 403, undefined) });
    await expect(api.enviarCodigo('a@usfq.edu.ec')).rejects.toThrow(api.MENSAJE_DOMINIO);
  });

  it('un 403 con otro texto también se explica como correo no permitido', async () => {
    auth.signInWithOtp.mockResolvedValue({ data: {}, error: new AuthApiError('Forbidden', 403, undefined) });
    await expect(api.enviarCodigo('a@usfq.edu.ec')).rejects.toThrow(api.MENSAJE_DOMINIO);
  });

  it('«Database error saving new user» se traduce a un mensaje claro en español', async () => {
    auth.signInWithOtp.mockResolvedValue({ data: {}, error: new AuthApiError('Database error saving new user', 500, 'unexpected_failure') });
    const error = (await api.enviarCodigo('a@usfq.edu.ec').catch((e: unknown) => e)) as Error;
    expect(error.message).toMatch(/^No pudimos crear tu cuenta\./);
    expect(error.message).not.toMatch(/Database/);
  });

  it('el límite de envíos (429) pide esperar', async () => {
    auth.signInWithOtp.mockResolvedValue({ data: {}, error: new AuthApiError('rate limit', 429, 'over_email_send_rate_limit') });
    await expect(api.enviarCodigo('a@usfq.edu.ec')).rejects.toThrow(/Espera un momento/);
  });
});

describe('verificarCodigo (CA-1.2, CA-1.3)', () => {
  it('usa verifyOtp con type «email»', async () => {
    auth.verifyOtp.mockResolvedValue({ data: { user: { id: 'u1', email: 'a@usfq.edu.ec' }, session: { user: { id: 'u1', email: 'a@usfq.edu.ec' } } }, error: null });
    expect(await api.verificarCodigo('A@usfq.edu.ec', '123 456')).toEqual({ id: 'u1', correo: 'a@usfq.edu.ec' });
    expect(auth.verifyOtp).toHaveBeenCalledWith({ email: 'a@usfq.edu.ec', token: '123456', type: 'email' });
  });

  it('código incorrecto o vencido: mensaje genérico que no revela si el correo existe', async () => {
    for (const error of [new AuthApiError('Token has expired or is invalid', 403, 'otp_expired'), new AuthApiError('invalid', 401, undefined)]) {
      auth.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error });
      const e = (await api.verificarCodigo('a@usfq.edu.ec', '000000').catch((x: unknown) => x)) as Error;
      expect(e.message).toBe('El código no es correcto o ya venció. Revísalo o pide uno nuevo.');
      expect(e.message).not.toMatch(/existe|registrad|expired|invalid/i);
    }
  });

  it('demasiados intentos al verificar (429): mensaje propio', async () => {
    auth.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error: new AuthApiError('rate', 429, 'over_request_rate_limit') });
    await expect(api.verificarCodigo('a@usfq.edu.ec', '123456')).rejects.toThrow('Hiciste muchos intentos seguidos.');
  });

  it('pide los 6 dígitos antes de llamar a Supabase', async () => {
    await expect(api.verificarCodigo('a@usfq.edu.ec', '12a4')).rejects.toThrow('Escribe los 6 dígitos del código.');
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });
});

describe('perfil propio', () => {
  it('lee solo las 7 columnas de la propia fila', async () => {
    respuestaPerfil = { error: null, data: { id: 'u1', email: 'a@usfq.edu.ec', full_name: null, career: null,
      user_type: 'docente_personal', status: 'pendiente', rejection_reason: null } };
    const perfil = await api.obtenerMiPerfil('u1');
    expect(llamadas).toEqual([{ tabla: 'profiles', filtros: ['id=u1'],
      select: 'id, email, full_name, career, user_type, status, rejection_reason' }]);
    expect(perfil).toMatchObject({ estado: 'pendiente', tipo: 'docente_personal', nombre: null });
  });

  it('guardarNombreCarrera actualiza SOLO full_name y career (nunca status ni user_type)', async () => {
    await api.guardarNombreCarrera('u1', '  Ana Pérez ', ' Cine ');
    expect(llamadas[0]).toEqual({ tabla: 'profiles', filtros: ['id=u1'], update: { full_name: 'Ana Pérez', career: 'Cine' } });
    expect(Object.keys(llamadas[0]!.update!)).toEqual(['full_name', 'career']);
  });

  it('valida nombre, carrera y el máximo de 120 caracteres', async () => {
    await expect(api.guardarNombreCarrera('u1', '', 'Cine')).rejects.toThrow('Escribe tu nombre.');
    await expect(api.guardarNombreCarrera('u1', 'Ana', '  ')).rejects.toThrow('Escribe tu carrera o área.');
    await expect(api.guardarNombreCarrera('u1', 'A'.repeat(121), 'Cine')).rejects.toThrow('Usa como máximo 120 caracteres.');
    expect(llamadas).toHaveLength(0);
  });
});

describe('salir', () => {
  it('si el servidor falla, borra la sesión de este navegador (scope local) y devuelve false', async () => {
    auth.signOut.mockResolvedValueOnce({ error: new AuthApiError('fallo', 500, undefined) }).mockResolvedValueOnce({ error: null });
    expect(await api.salir()).toBe(false);
    expect(auth.signOut).toHaveBeenNthCalledWith(2, { scope: 'local' });
  });

  it('si todo va bien devuelve true', async () => {
    auth.signOut.mockResolvedValue({ error: null });
    expect(await api.salir()).toBe(true);
  });
});
