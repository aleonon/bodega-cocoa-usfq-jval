// Sesión y acceso para la demo (CA-1.4, CA-1.6): relectura del perfil, SIGNED_OUT,
// fallos de red, motivo antes del formulario y rutaSegura. API simulada.
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as carrito from '../api/carrito';
import * as cuenta from '../api/cuenta';
import type { Perfil, Usuario } from '../api/cuenta';
import { ESPERA_RELECTURA_MS } from '../estado/Sesion';
import { rutas } from '../rutas';
import { rutaSegura } from '../utils/rutas';

vi.mock('../api/cuenta', async (original) => {
  const real = await original<typeof import('../api/cuenta')>();
  return {
    ...real,
    enviarCodigo: vi.fn(), verificarCodigo: vi.fn(), obtenerSesion: vi.fn(), escucharSesion: vi.fn(),
    obtenerMiPerfil: vi.fn(), guardarNombreCarrera: vi.fn(), salir: vi.fn(async () => true),
  };
});
vi.mock('../api/catalogo', async (original) => {
  const real = await original<typeof import('../api/catalogo')>();
  return {
    ErrorCatalogo: real.ErrorCatalogo,
    listarProductos: vi.fn(async () => [{ id: 2, nombre: 'Tascam DR-40', slug: 'tascam-dr-40', categoria: 'Grabadoras', marca: 'TASCAM', imagenUrl: null, unidades: 9 }]),
    listarCategorias: vi.fn(async () => []), listarKits: vi.fn(async () => []),
    obtenerProducto: vi.fn(async () => null), obtenerKit: vi.fn(async () => null),
  };
});
vi.mock('../api/carrito', async (original) => {
  const real = await original<typeof import('../api/carrito')>();
  return { ...real, agregarAlCarrito: vi.fn(async () => ({ ok: true as const })) };
});
vi.mock('../api/cuentasAdmin', async (original) => {
  const real = await original<typeof import('../api/cuentasAdmin')>();
  return { ...real, listarCuentas: vi.fn(async () => []), contarPendientes: vi.fn(async () => 0) };
});

const ANA: Usuario = { id: 'u1', correo: 'ana@estud.usfq.edu.ec' };
const BETO: Usuario = { id: 'u2', correo: 'zz-beto@estud.usfq.edu.ec' };
const perfilDe = (u: Usuario, cambios: Partial<Perfil> = {}): Perfil => ({
  id: u.id, correo: u.correo, nombre: u.id === 'u1' ? 'Ana Pérez' : 'Beto', carrera: 'Cine',
  tipo: 'estudiante', estado: 'habilitado', motivoRechazo: null, ...cambios,
});

let avisarSesion: (u: Usuario | null) => void = () => {};
let perfiles: Record<string, Perfil | Error>;

beforeEach(() => {
  perfiles = { u1: perfilDe(ANA) };
  vi.mocked(cuenta.obtenerSesion).mockResolvedValue(ANA);
  vi.mocked(cuenta.escucharSesion).mockImplementation((cb) => { avisarSesion = cb; return () => {}; });
  vi.mocked(cuenta.obtenerMiPerfil).mockImplementation(async (id) => {
    const p = perfiles[id];
    if (p instanceof Error) throw p;
    return p ?? null;
  });
  vi.mocked(carrito.agregarAlCarrito).mockClear().mockResolvedValue({ ok: true });
});
afterEach(() => vi.useRealTimers());

function abrir(url = '/catalogo') {
  const router = createMemoryRouter(rutas, { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return router;
}
const avisos = () => document.querySelector('[data-avisos]') as HTMLElement;
const agregar = () => screen.findByRole('button', { name: 'Agregar a mi solicitud: Tascam DR-40' });

describe('relectura del perfil (cuenta recién aprobada sin F5)', () => {
  it('al volver a la pestaña se relee el perfil, como mucho cada 10 s, y «Agregar» pasa a funcionar', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const usuario = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    perfiles.u1 = perfilDe(ANA, { estado: 'pendiente' });
    abrir();
    await screen.findByRole('link', { name: 'Ana Pérez, mi cuenta' });
    await usuario.click(await agregar());
    expect(avisos()).toHaveTextContent('Tu cuenta está en revisión; podrás solicitar cuando COCOA la habilite.');
    expect(carrito.agregarAlCarrito).not.toHaveBeenCalled();
    const lecturas = vi.mocked(cuenta.obtenerMiPerfil).mock.calls.length;

    // El administrador la aprueba mientras la persona está en otra pestaña.
    perfiles.u1 = perfilDe(ANA, { estado: 'habilitado' });
    act(() => { window.dispatchEvent(new Event('focus')); }); // antes de 10 s: no relee
    expect(cuenta.obtenerMiPerfil).toHaveBeenCalledTimes(lecturas);

    act(() => vi.advanceTimersByTime(ESPERA_RELECTURA_MS));
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(cuenta.obtenerMiPerfil).toHaveBeenCalledTimes(lecturas + 1);

    await usuario.click(await agregar());
    await waitFor(() => expect(carrito.agregarAlCarrito).toHaveBeenCalledWith({ productoId: 2, cantidad: 1 }));
    expect(avisos()).toHaveTextContent('Agregado a tu solicitud.');
  });

  it('el aviso de revisión trae «Actualizar estado»: relee el perfil y el aviso desaparece', async () => {
    const usuario = userEvent.setup();
    perfiles.u1 = perfilDe(ANA, { estado: 'pendiente' });
    abrir();
    await screen.findByRole('link', { name: 'Ana Pérez, mi cuenta' });
    await usuario.click(await agregar());
    perfiles.u1 = perfilDe(ANA, { estado: 'habilitado' });
    await usuario.click(within(avisos()).getByRole('button', { name: 'Actualizar estado' }));
    expect(avisos()).toBeEmptyDOMElement();
    await usuario.click(await agregar());
    await waitFor(() => expect(carrito.agregarAlCarrito).toHaveBeenCalled());
  });

  it('/mi-cuenta tiene «Actualizar estado» y al aprobarse muestra «Cuenta habilitada»', async () => {
    const usuario = userEvent.setup();
    perfiles.u1 = perfilDe(ANA, { estado: 'pendiente' });
    abrir('/mi-cuenta');
    expect(await screen.findByRole('heading', { name: 'Cuenta en revisión' })).toBeInTheDocument();
    perfiles.u1 = perfilDe(ANA, { estado: 'habilitado' });
    await usuario.click(screen.getByRole('button', { name: 'Actualizar estado' }));
    expect(await screen.findByRole('heading', { name: 'Cuenta habilitada' })).toBeInTheDocument();
  });
});

describe('cambio de usuario y SIGNED_OUT', () => {
  it('al cambiar de usuario no queda el perfil del anterior', async () => {
    perfiles.u2 = perfilDe(BETO, { estado: 'pendiente' });
    abrir();
    await screen.findByRole('link', { name: 'Ana Pérez, mi cuenta' });
    act(() => avisarSesion(BETO));
    expect(await screen.findByRole('link', { name: 'Beto, mi cuenta' })).toBeInTheDocument();
    expect(screen.queryByText('Ana Pérez')).toBeNull();
  });

  it('un evento SIGNED_OUT (otra pestaña, token vencido) limpia usuario y perfil', async () => {
    const usuario = userEvent.setup();
    abrir();
    await screen.findByRole('link', { name: 'Ana Pérez, mi cuenta' });
    act(() => avisarSesion(null));
    expect(await screen.findByRole('link', { name: 'Entrar' })).toBeInTheDocument();
    expect(screen.queryByText('Ana Pérez')).toBeNull();
    await usuario.click(await agregar());
    expect(avisos()).toHaveTextContent('Inicia sesión para agregar equipos a tu solicitud.');
    expect(carrito.agregarAlCarrito).not.toHaveBeenCalled();
  });
});

describe('cuentas rechazadas o deshabilitadas', () => {
  for (const estado of ['rechazado', 'deshabilitado'] as const) {
    it(`${estado}: «Agregar» avisa que la cuenta no está habilitada y no llama al carrito`, async () => {
      const usuario = userEvent.setup();
      perfiles.u1 = perfilDe(ANA, { estado, motivoRechazo: 'Equipo no devuelto' });
      abrir();
      await screen.findByRole('link', { name: 'Ana Pérez, mi cuenta' });
      await usuario.click(await agregar());
      expect(avisos()).toHaveTextContent('Tu cuenta no está habilitada para solicitar equipos.');
      expect(within(avisos()).getByRole('link', { name: 'Ver mi cuenta' })).toHaveAttribute('href', '/mi-cuenta');
      expect(carrito.agregarAlCarrito).not.toHaveBeenCalled();
    });

    it(`CA-1.6 · ${estado} sin nombre: /entrar muestra el motivo antes que «Completa tus datos»`, async () => {
      perfiles.u1 = perfilDe(ANA, { estado, nombre: null, carrera: null, motivoRechazo: 'No pertenece a COCOA' });
      abrir('/entrar');
      expect(await screen.findByText('No pertenece a COCOA')).toBeInTheDocument();
      expect(screen.queryByLabelText('Nombre y apellido')).toBeNull();
      expect(screen.queryByText('Completa tus datos')).toBeNull();
    });
  }
});

describe('fallos de red', () => {
  it('si el perfil no carga, «Agregar» ofrece «Reintentar» en vez de «cargando» para siempre', async () => {
    const usuario = userEvent.setup();
    perfiles.u1 = new Error('red caída');
    abrir();
    await usuario.click(await agregar());
    await waitFor(() => expect(avisos()).toHaveTextContent('No pudimos cargar tu cuenta.'));
    expect(avisos()).not.toHaveTextContent('Estamos cargando');
    perfiles.u1 = perfilDe(ANA);
    await usuario.click(within(avisos()).getByRole('button', { name: 'Reintentar' }));
    await screen.findByRole('link', { name: 'Ana Pérez, mi cuenta' });
    await usuario.click(await agregar());
    await waitFor(() => expect(carrito.agregarAlCarrito).toHaveBeenCalled());
  });

  it('la guarda de /admin ante un fallo de red muestra «Reintentar» y no dice que no eres personal', async () => {
    const usuario = userEvent.setup();
    perfiles.u1 = new Error('red caída');
    const router = abrir('/admin');
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos comprobar tu cuenta.');
    expect(document.body).not.toHaveTextContent('solo para el personal de COCOA');
    expect(router.state.location.pathname).toBe('/admin');
    perfiles.u1 = perfilDe(ANA, { tipo: 'administrador' });
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('tablist', { name: 'Secciones de administración' })).toBeInTheDocument();
  });

  it('si el carrito responde «Necesitas iniciar sesión.», el aviso trae «Iniciar sesión» con volver=', async () => {
    const usuario = userEvent.setup();
    vi.mocked(carrito.agregarAlCarrito).mockResolvedValue({ ok: false, mensaje: 'Necesitas iniciar sesión.' });
    abrir('/catalogo?q=tascam');
    await screen.findByRole('link', { name: 'Ana Pérez, mi cuenta' });
    await usuario.click(await agregar());
    await waitFor(() => expect(avisos()).toHaveTextContent('Inicia sesión para agregar equipos a tu solicitud.'));
    expect(within(avisos()).getByRole('link', { name: 'Iniciar sesión' }))
      .toHaveAttribute('href', `/entrar?volver=${encodeURIComponent('/catalogo?q=tascam')}`);
  });
});

describe('rutaSegura', () => {
  it('acepta rutas internas normales', () => {
    expect(rutaSegura('/catalogo/tascam-dr-40')).toBe('/catalogo/tascam-dr-40');
    expect(rutaSegura('/catalogo?q=tascam#equipos')).toBe('/catalogo?q=tascam#equipos');
    expect(rutaSegura('/a/../catalogo')).toBe('/catalogo');
  });
  it('rechaza «//», «\\\\» y lo que al normalizarse sale del sitio, y cae a «/»', () => {
    for (const v of ['//evil.com', '/\\evil.com', '/..//evil.com', '/./..//evil.com', '/a/..//evil.com', '/catalogo\\x']) {
      expect(rutaSegura(v), v).toBe('/');
    }
  });
  it('quien llama puede elegir otro destino por defecto (/entrar usa /catalogo)', () => {
    expect(rutaSegura('/..//evil.com', '/catalogo')).toBe('/catalogo');
    expect(rutaSegura(null, '/catalogo')).toBe('/catalogo');
  });
});

describe('api/supabase', () => {
  it('detectSessionInUrl está desactivado (el acceso es por código, no por enlace)', async () => {
    const { supabase } = await vi.importActual<typeof import('../api/supabase')>('../api/supabase');
    expect((supabase.auth as unknown as { detectSessionInUrl: unknown }).detectSessionInUrl).toBe(false);
  });
});
