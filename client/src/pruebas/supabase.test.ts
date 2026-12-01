import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('api/supabase', () => {
  it('falla con un mensaje claro en español si faltan las variables', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    await expect(import('../api/supabase')).rejects.toThrow(
      'Falta configurar VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY. Crea client/.env.local',
    );
  });

  it('nombra solo la variable que falta', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://ejemplo.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    await expect(import('../api/supabase')).rejects.toThrow(/^Falta configurar VITE_SUPABASE_ANON_KEY\./);
  });

  it('rechaza una clave secreta', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://ejemplo.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_secret_xxxxxxxx');
    await expect(import('../api/supabase')).rejects.toThrow(/clave secreta/);
    const jwtSecreto = ['e30', btoa(JSON.stringify({ role: 'service_role' })), 'firma'].join('.');
    vi.resetModules();
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', jwtSecreto);
    await expect(import('../api/supabase')).rejects.toThrow(/clave secreta/);
  });

  it('crea el cliente con la URL y la clave pública', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://ejemplo.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_publishable_ejemplo');
    const { supabase } = await import('../api/supabase');
    expect(typeof supabase.from).toBe('function');
  });
});

describe('api/carrito (provisional)', () => {
  it('avisa que el carrito todavía no está disponible', async () => {
    const { agregarAlCarrito } = await import('../api/carrito');
    expect(await agregarAlCarrito({ productoId: 1, cantidad: 1 })).toEqual({
      ok: false,
      mensaje: 'El carrito todavía no está disponible.',
    });
  });
});
