// CA-12.5: el enlace de un correo a /admin?pestana=… pide iniciar sesión y, al entrar,
// lleva a esa pestaña. Guardas y rutas reales; la API, simulada.
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as cuenta from '../api/cuenta';
import type { Perfil, Usuario } from '../api/cuenta';
import * as cuentasAdmin from '../api/cuentasAdmin';
import * as solicitudes from '../api/solicitudes';
import { rutas } from '../rutas';

vi.mock('../api/cuenta', async (original) => {
  const real = await original<typeof import('../api/cuenta')>();
  return {
    ...real,
    enviarCodigo: vi.fn(async () => undefined), verificarCodigo: vi.fn(), obtenerSesion: vi.fn(), escucharSesion: vi.fn(),
    obtenerMiPerfil: vi.fn(), salir: vi.fn(async () => true),
  };
});
vi.mock('../api/carrito', async (original) => {
  const real = await original<typeof import('../api/carrito')>();
  return { ...real, contarCarrito: vi.fn(async () => null), leerHorario: vi.fn(() => new Promise(() => {})) };
});
vi.mock('../api/catalogo', async (original) => {
  const real = await original<typeof import('../api/catalogo')>();
  return { ...real, listarProductos: vi.fn(async () => []), listarCategorias: vi.fn(async () => []), listarKits: vi.fn(async () => []) };
});
vi.mock('../api/cuentasAdmin', async (original) => {
  const real = await original<typeof import('../api/cuentasAdmin')>();
  return { ...real, listarCuentas: vi.fn(async () => []), contarPendientes: vi.fn(async () => 0) };
});
vi.mock('../api/solicitudes', async (original) => {
  const real = await original<typeof import('../api/solicitudes')>();
  return { ...real, listarSolicitudesAdmin: vi.fn(async () => []) };
});

const ADMIN: Usuario = { id: 'a1', correo: 'admin@usfq.edu.ec' };
const ANA: Usuario = { id: 'u1', correo: 'ana@estud.usfq.edu.ec' };
const perfilDe = (u: Usuario, tipo: Perfil['tipo']): Perfil => ({
  id: u.id, correo: u.correo, nombre: u.id === 'a1' ? 'Admin COCOA' : 'Ana Pérez', carrera: null,
  tipo, estado: 'habilitado', motivoRechazo: null,
});

let avisarSesion: (u: Usuario | null) => void = () => {};

beforeEach(() => {
  vi.mocked(cuenta.obtenerSesion).mockReset().mockResolvedValue(null);
  vi.mocked(cuenta.escucharSesion).mockReset().mockImplementation((cb) => { avisarSesion = cb; return () => {}; });
  vi.mocked(cuenta.obtenerMiPerfil).mockReset().mockImplementation(async (id) =>
    id === ADMIN.id ? perfilDe(ADMIN, 'administrador') : perfilDe(ANA, 'estudiante'));
  vi.mocked(cuenta.verificarCodigo).mockReset().mockImplementation(async () => { avisarSesion(ADMIN); return ADMIN; });
  vi.mocked(cuenta.salir).mockReset().mockResolvedValue(true);
  vi.mocked(cuentasAdmin.listarCuentas).mockClear();
  vi.mocked(solicitudes.listarSolicitudesAdmin).mockClear();
});

function abrir(url: string) {
  const router = createMemoryRouter(rutas, { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return router;
}
const volverDe = (ruta: string) => `?volver=${encodeURIComponent(ruta)}`;
const pestana = (nombre: RegExp) => screen.findByRole('tab', { name: nombre, selected: true });

describe('CA-12.5 · /admin sin sesión pide entrar y vuelve a la pestaña', () => {
  it.each(['/admin?pestana=solicitudes', '/admin?pestana=cuentas'])(
    'sin sesión, %s va a /entrar con «volver» igual a la ruta completa',
    async (ruta) => {
      const router = abrir(ruta);
      expect(await screen.findByLabelText('Correo USFQ')).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/entrar');
      expect(router.state.location.search).toBe(volverDe(ruta));
      expect(document.body).not.toHaveTextContent('solo para el personal de COCOA');
      expect(cuentasAdmin.listarCuentas).not.toHaveBeenCalled();
      expect(solicitudes.listarSolicitudesAdmin).not.toHaveBeenCalled();
    },
  );

  it('al entrar con su código, el administrador aterriza en la pestaña del correo', async () => {
    const usuario = userEvent.setup();
    const router = abrir('/admin?pestana=solicitudes');
    await usuario.type(await screen.findByLabelText('Correo USFQ'), ADMIN.correo);
    await usuario.click(screen.getByRole('button', { name: 'Enviar código' }));
    await usuario.type(await screen.findByLabelText('Código de 6 dígitos'), '123456');
    await usuario.click(screen.getByRole('button', { name: 'Verificar y entrar' }));
    expect(await pestana(/^Solicitudes$/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin');
    expect(router.state.location.search).toBe('?pestana=solicitudes');
    await waitFor(() => expect(solicitudes.listarSolicitudesAdmin).toHaveBeenCalled());
  });

  it('con sesión de administrador entra directo a la pestaña pedida (no la de por defecto)', async () => {
    vi.mocked(cuenta.obtenerSesion).mockResolvedValue(ADMIN);
    const router = abrir('/admin?pestana=solicitudes');
    expect(await pestana(/^Solicitudes$/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin');
    expect(router.state.location.search).toBe('?pestana=solicitudes');
  });

  it('si la sesión expira estando en /admin, pide entrar y guarda la pestaña', async () => {
    vi.mocked(cuenta.obtenerSesion).mockResolvedValue(ADMIN);
    const router = abrir('/admin?pestana=solicitudes');
    await pestana(/^Solicitudes$/);
    await act(async () => avisarSesion(null));
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
    expect(router.state.location.search).toBe(volverDe('/admin?pestana=solicitudes'));
    expect(document.body).not.toHaveTextContent('solo para el personal de COCOA');
  });

  it('al pulsar «Salir» en /admin va a la portada, sin el aviso de «solo para el personal»', async () => {
    const usuario = userEvent.setup();
    vi.mocked(cuenta.obtenerSesion).mockResolvedValue(ADMIN);
    vi.mocked(cuenta.salir).mockImplementation(async () => { avisarSesion(null); return true; });
    const router = abrir('/admin?pestana=solicitudes');
    await pestana(/^Solicitudes$/);
    await usuario.click(screen.getByRole('button', { name: 'Salir' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(document.body).not.toHaveTextContent('solo para el personal de COCOA');
  });

  it('con sesión de estudiante sigue el aviso de siempre y no va a /entrar', async () => {
    vi.mocked(cuenta.obtenerSesion).mockResolvedValue(ANA);
    const router = abrir('/admin?pestana=solicitudes');
    await waitFor(() => expect(document.body).toHaveTextContent('Esa sección es solo para el personal de COCOA.'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(solicitudes.listarSolicitudesAdmin).not.toHaveBeenCalled();
  });

  it('mientras la sesión carga no redirige: muestra «Comprobando tu sesión…» y sigue en /admin', async () => {
    let responder!: (u: Usuario | null) => void;
    vi.mocked(cuenta.obtenerSesion).mockReturnValue(new Promise((r) => { responder = r; }));
    const router = abrir('/admin?pestana=cuentas');
    expect(await screen.findByText('Comprobando tu sesión…')).toBeInTheDocument();
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(router.state.location.pathname).toBe('/admin');
    expect(router.state.location.search).toBe('?pestana=cuentas');
    expect(screen.queryByLabelText('Correo USFQ')).toBeNull();
    await act(async () => responder(null));
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
    expect(router.state.location.search).toBe(volverDe('/admin?pestana=cuentas'));
  });

  it.each(['//sitio.com', '/\\sitio.com', '\\\\sitio.com/admin', '/..//sitio.com'])(
    'un «volver» malicioso (%s) se rechaza: tras entrar va al catálogo',
    async (malo) => {
      vi.mocked(cuenta.obtenerSesion).mockResolvedValue(ADMIN);
      const router = abrir(`/entrar${volverDe(malo)}`);
      await waitFor(() => expect(router.state.location.pathname).toBe('/catalogo'));
      expect(router.state.location.search).toBe('');
    },
  );
});
