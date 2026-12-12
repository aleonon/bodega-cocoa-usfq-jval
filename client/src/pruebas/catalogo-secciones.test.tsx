// Catálogo en dos secciones (CA-6.2) y buscador fijo (CA-6.5), con la API simulada.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../api/catalogo';
import type { Kit, Producto } from '../api/catalogo';
import { rutas } from '../rutas';

vi.mock('../api/catalogo', async (original) => {
  const real = await original<typeof import('../api/catalogo')>();
  return {
    ErrorCatalogo: real.ErrorCatalogo,
    listarProductos: vi.fn(), listarCategorias: vi.fn(), listarKits: vi.fn(),
    obtenerProducto: vi.fn(async () => null), obtenerKit: vi.fn(async () => null),
  };
});

const PRODUCTOS: Producto[] = [
  { id: 1, nombre: 'Sony FX3', slug: 'sony-fx3', categoria: 'Cámaras', marca: 'Sony', imagenUrl: null, unidades: 1 },
  { id: 2, nombre: 'Trípode Manfrotto', slug: 'tripode', categoria: 'Trípodes', marca: 'Manfrotto', imagenUrl: null, unidades: 6 },
];
const kit = (id: number, nombre: string, componentes: string[]): Kit => ({
  id, nombre, slug: `kit-${id}`, descripcion: null, imagenUrl: null,
  componentes: componentes.map((c, i) => ({ productoId: i + 1, nombre: c, cantidad: 1, slug: null })),
});
const KITS = [kit(1, 'KIT Sony FX3 #1', ['Sony FX3', 'Trípode Manfrotto']), kit(2, 'KIT Godox estudio', ['Godox SK400'])];

beforeEach(() => {
  vi.mocked(api.listarProductos).mockReset().mockResolvedValue(PRODUCTOS);
  vi.mocked(api.listarCategorias).mockReset().mockResolvedValue([
    { id: 3, nombre: 'Cámaras', slug: 'camaras' }, { id: 12, nombre: 'Trípodes', slug: 'tripodes' },
  ]);
  vi.mocked(api.listarKits).mockReset().mockResolvedValue(KITS);
});

function abrir(url = '/catalogo') {
  const router = createMemoryRouter(rutas, { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return router;
}
const titulos = () => screen.getAllByRole('article').map((a) => within(a).getByRole('heading').textContent);

describe('CA-6.2 · secciones «Equipos sueltos» y «Kits»', () => {
  it('por defecto «Equipos sueltos», con la cantidad en cada pestaña', async () => {
    abrir();
    expect(await screen.findByRole('tab', { name: 'Equipos sueltos (2)' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('tab', { name: 'Kits (2)' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tablist', { name: 'Secciones del catálogo' })).toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'catalogo-pestana-equipos');
    await screen.findByText('2 equipos');
    expect(titulos()).toEqual(['Sony FX3', 'Trípode Manfrotto']);
  });

  it('se cambia con las flechas y la sección queda en la URL conservando ?q= y ?categoria=', async () => {
    const usuario = userEvent.setup();
    const router = abrir('/catalogo?q=sony&categoria=camaras');
    const equipos = await screen.findByRole('tab', { name: /^Equipos sueltos/ });
    equipos.focus();
    await usuario.keyboard('{ArrowRight}');
    const kits = screen.getByRole('tab', { name: /^Kits/ });
    expect(kits).toHaveFocus();
    expect(kits).toHaveAttribute('aria-selected', 'true');
    const p = new URLSearchParams(router.state.location.search);
    expect(Object.fromEntries(p)).toEqual({ q: 'sony', categoria: 'camaras', seccion: 'kits' });
    await usuario.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: /^Equipos sueltos/ })).toHaveFocus();
    expect(new URLSearchParams(router.state.location.search).get('seccion')).toBeNull(); // equipos es el valor por defecto
  });

  it('?seccion=kits sobrevive a una recarga', async () => {
    abrir('/catalogo?seccion=kits');
    expect(await screen.findByRole('tab', { name: /^Kits/ })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('region', { name: 'Kits' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Equipos sueltos' })).toBeNull();
  });

  it('en «Kits» no hay chips de categoría (los kits no tienen categoría)', async () => {
    abrir('/catalogo?seccion=kits');
    await screen.findByText('2 kits');
    expect(screen.queryByRole('navigation', { name: 'Categorías' })).toBeNull();
    expect(screen.getByLabelText('Buscar kit')).toBeInTheDocument();
  });

  it('la búsqueda actúa sobre la sección activa (sin tildes ni mayúsculas); en kits busca también en sus equipos', async () => {
    const usuario = userEvent.setup();
    abrir('/catalogo?seccion=kits');
    await screen.findByText('2 kits');
    await usuario.type(screen.getByLabelText('Buscar kit'), 'TRIPODE');
    expect(titulos()).toEqual(['KIT Sony FX3 #1']); // por su componente «Trípode Manfrotto»
    await usuario.click(screen.getByRole('tab', { name: /^Equipos sueltos/ }));
    expect(screen.getByLabelText('Buscar equipo')).toHaveValue('TRIPODE');
    await waitFor(() => expect(titulos()).toEqual(['Trípode Manfrotto']));
  });

  it('vacío en kits con «Quitar búsqueda»', async () => {
    abrir('/catalogo?seccion=kits&q=zzz');
    expect(await screen.findByText('No encontramos kits con esa búsqueda.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Quitar búsqueda' })).toHaveAttribute('href', '/catalogo?seccion=kits');
  });

  it('«Quitar búsqueda» borra solo ?q= y conserva la categoría', async () => {
    abrir('/catalogo?seccion=kits&q=zzz&categoria=camaras');
    expect(await screen.findByRole('link', { name: 'Quitar búsqueda' })).toHaveAttribute('href', '/catalogo?seccion=kits&categoria=camaras');
  });

  it('cargando y error con «Reintentar» en «Kits»', async () => {
    const usuario = userEvent.setup();
    let fallar!: () => void;
    vi.mocked(api.listarKits).mockReturnValueOnce(new Promise((_, mal) => { fallar = () => mal(new Error('red')); }));
    abrir('/catalogo?seccion=kits');
    expect(await screen.findByText('Cargando los kits…')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Kits' })).toBeInTheDocument(); // sin total mientras carga
    fallar();
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar los kits.');
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('2 kits')).toBeInTheDocument();
  });

  it('cargando y error con «Reintentar» en «Equipos sueltos»', async () => {
    const usuario = userEvent.setup();
    vi.mocked(api.listarProductos).mockRejectedValueOnce(new api.ErrorCatalogo('No pudimos cargar el catálogo. Revisa tu conexión e inténtalo de nuevo.'));
    abrir();
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar el catálogo.');
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('2 equipos')).toBeInTheDocument();
  });
});

describe('CA-6.5 · buscador fijo y lista', () => {
  it('el buscador vive en la barra fija y la marca para que el foco no quede tapado (scroll-padding)', async () => {
    abrir();
    await screen.findByText('2 equipos');
    const barra = screen.getByRole('search');
    expect(barra.className).toMatch(/barraBuscador/);
    expect(barra).toHaveAttribute('data-buscador-fijo');
    // jsdom no aplica sticky ni mide: la posición real se mide con scripts/revision-visual/medir.mjs.
  });
});
