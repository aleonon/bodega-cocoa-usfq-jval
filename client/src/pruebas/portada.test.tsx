// Portada (CA-6.1) con la API simulada.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../api/catalogo';
import type { Producto } from '../api/catalogo';
import * as cuenta from '../api/cuenta';
import { rutas } from '../rutas';
import { elegirMuestra } from '../utils/portada';

// La barra cuenta el carrito (CA-7.1): sin salir a la red.
vi.mock('../api/carrito', async (original) => {
  const real = await original<typeof import('../api/carrito')>();
  return { ...real, contarCarrito: vi.fn(async () => null) };
});
vi.mock('../api/catalogo', async (original) => {
  const real = await original<typeof import('../api/catalogo')>();
  return {
    ErrorCatalogo: real.ErrorCatalogo,
    listarProductos: vi.fn(), listarCategorias: vi.fn(async () => []), listarKits: vi.fn(async () => []),
    obtenerProducto: vi.fn(async () => null), obtenerKit: vi.fn(async () => null),
  };
});
vi.mock('../api/cuenta', async (original) => {
  const real = await original<typeof import('../api/cuenta')>();
  return { ...real, obtenerSesion: vi.fn(async () => null), escucharSesion: vi.fn(() => () => {}), obtenerMiPerfil: vi.fn() };
});

const prod = (id: number, nombre: string, foto: boolean, categoria = 'Cámaras'): Producto => ({
  id, nombre, slug: `p-${id}`, categoria, marca: null, imagenUrl: foto ? `https://ejemplo.invalid/${id}.jpg` : null, unidades: 1,
});
const CATALOGO = [
  prod(1, 'Zoom H6', true, 'Grabadoras y Mezcladoras'), prod(2, 'Atomos Ninja', true), prod(3, 'Boya lavalier', false),
  prod(4, 'Sony FX3', true), prod(5, 'Ikan F200', true), prod(6, 'Godox SK400', true), prod(7, 'Tascam DR-40', true),
  prod(8, 'Avenger stand', false),
];

beforeEach(() => {
  vi.mocked(api.listarProductos).mockReset().mockResolvedValue(CATALOGO);
  vi.mocked(cuenta.obtenerSesion).mockResolvedValue(null);
});

function abrir(url = '/') {
  const router = createMemoryRouter(rutas, { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return router;
}
const muestra = () => within(screen.getByRole('region', { name: 'Algunos equipos de la bodega' }));

describe('criterio estable de la muestra', () => {
  it('primero con foto, en orden alfabético; completa sin foto si faltan; siempre igual', () => {
    expect(elegirMuestra(CATALOGO).map((p) => p.nombre))
      .toEqual(['Atomos Ninja', 'Godox SK400', 'Ikan F200', 'Sony FX3', 'Tascam DR-40', 'Zoom H6']);
    expect(elegirMuestra([...CATALOGO].reverse()).map((p) => p.id)).toEqual(elegirMuestra(CATALOGO).map((p) => p.id));
    expect(elegirMuestra([prod(1, 'B', false), prod(2, 'A', true), prod(3, 'C', false)]).map((p) => p.nombre))
      .toEqual(['A', 'B', 'C']);
  });
});

describe('CA-6.1 · portada', () => {
  it('ya no es «Próximamente»: explica qué es Bodega COCOA con su lema', async () => {
    abrir();
    expect(await screen.findByRole('heading', { level: 1, name: 'Bodega COCOA' })).toBeInTheDocument();
    expect(screen.getByText('Menos fricción. Más creación.', { selector: 'main p' })).toBeInTheDocument();
    expect(screen.getByText(/bodega de equipos audiovisuales de COCOA/)).toBeInTheDocument();
    expect(screen.queryByText('Próximamente')).toBeNull();
  });

  it('muestra 6 equipos reales con foto, nombre y categoría, y enlace a su ficha', async () => {
    abrir();
    await screen.findByRole('region', { name: 'Algunos equipos de la bodega' });
    const tarjetas = await muestra().findAllByRole('link');
    expect(tarjetas).toHaveLength(6);
    expect(tarjetas[0]).toHaveAttribute('href', '/catalogo/p-2');
    // La foto es decorativa dentro del enlace (alt vacío): el nombre del enlace no repite el equipo.
    const foto = tarjetas[0]!.querySelector('img')!;
    expect(foto).toHaveAttribute('alt', '');
    expect(foto).toHaveAttribute('loading', 'lazy');
    expect(tarjetas[0]).toHaveAccessibleName('Atomos Ninja Cámaras');
    expect(within(tarjetas[0]!).getByText('Cámaras')).toBeInTheDocument();
  });

  it('sin fotos usa «Fotografía pendiente»', async () => {
    vi.mocked(api.listarProductos).mockResolvedValue([prod(1, 'Uno', false), prod(2, 'Dos', false), prod(3, 'Tres', false), prod(4, 'Cuatro', false)]);
    abrir();
    await screen.findByRole('region', { name: 'Algunos equipos de la bodega' });
    await waitFor(() => expect(muestra().getAllByText('Fotografía pendiente')).toHaveLength(4));
    expect(muestra().queryByRole('img', { name: /^Fotografía de/ })).toBeNull();
  });

  it('«Ver catálogo» lleva a /catalogo; sin sesión también se ofrece «Iniciar sesión»', async () => {
    const usuario = userEvent.setup();
    const router = abrir();
    expect(await screen.findByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute('href', '/entrar');
    await usuario.click(screen.getByRole('link', { name: 'Ver catálogo' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/catalogo'));
  });

  it('con sesión no muestra «Iniciar sesión»', async () => {
    vi.mocked(cuenta.obtenerSesion).mockResolvedValue({ id: 'u1', correo: 'ana@estud.usfq.edu.ec' });
    vi.mocked(cuenta.obtenerMiPerfil).mockResolvedValue({ id: 'u1', correo: 'ana@estud.usfq.edu.ec', nombre: 'Ana',
      carrera: 'Cine', tipo: 'estudiante', estado: 'habilitado', motivoRechazo: null });
    abrir();
    await screen.findByRole('link', { name: 'Ana, mi cuenta' });
    expect(screen.queryByRole('link', { name: 'Iniciar sesión' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Ver catálogo' })).toBeInTheDocument();
  });

  it('estados: cargando, vacío y error con «Reintentar»', async () => {
    const usuario = userEvent.setup();
    vi.mocked(api.listarProductos).mockReturnValueOnce(new Promise(() => {}));
    const { unmount } = render(<RouterProvider router={createMemoryRouter(rutas, { initialEntries: ['/'] })} />);
    expect(await screen.findByText('Cargando equipos…')).toBeInTheDocument();
    unmount();

    vi.mocked(api.listarProductos).mockResolvedValueOnce([]);
    const vacio = render(<RouterProvider router={createMemoryRouter(rutas, { initialEntries: ['/'] })} />);
    expect(await screen.findByText('Todavía no hay equipos en el catálogo.')).toBeInTheDocument();
    vacio.unmount();

    vi.mocked(api.listarProductos).mockRejectedValueOnce(new api.ErrorCatalogo('No pudimos cargar el catálogo. Revisa tu conexión e inténtalo de nuevo.'));
    abrir();
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar el catálogo.');
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await muestra().findAllByRole('link')).toHaveLength(6);
  });
});
