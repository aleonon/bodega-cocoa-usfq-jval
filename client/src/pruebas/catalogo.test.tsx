// Catálogo público: CA-2.1, CA-2.2, CA-2.4 y CA-2.5 con la API simulada.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import fs from 'node:fs';
import path from 'node:path';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DetalleProducto, Kit, Producto } from '../api/catalogo';
import * as api from '../api/catalogo';
import { rutas } from '../rutas';

vi.mock('../api/catalogo', async (original) => {
  const real = await original<typeof import('../api/catalogo')>();
  return {
    ErrorCatalogo: real.ErrorCatalogo,
    listarProductos: vi.fn(),
    listarCategorias: vi.fn(),
    listarKits: vi.fn(),
    obtenerProducto: vi.fn(),
    obtenerKit: vi.fn(),
  };
});

// Carrito simulado: «Agregar a mi solicitud» no llama a Supabase (la API real se prueba en api-carrito.test.ts).
vi.mock('../api/carrito', async (original) => {
  const real = await original<typeof import('../api/carrito')>();
  return { ...real, agregarAlCarrito: vi.fn(async () => ({ ok: true as const })), contarCarrito: vi.fn(async () => null) };
});

// Sesión simulada: por defecto, una cuenta habilitada (los casos sin sesión están en cuenta.test.tsx).
vi.mock('../api/cuenta', async (original) => {
  const real = await original<typeof import('../api/cuenta')>();
  return {
    ...real,
    obtenerSesion: vi.fn(async () => ({ id: 'u1', correo: 'zz@estud.usfq.edu.ec' })),
    escucharSesion: vi.fn(() => () => {}),
    obtenerMiPerfil: vi.fn(async () => ({ id: 'u1', correo: 'zz@estud.usfq.edu.ec', nombre: 'Prueba', carrera: 'Cine',
      tipo: 'estudiante', estado: 'habilitado', motivoRechazo: null })),
    salir: vi.fn(async () => {}),
  };
});

const PRODUCTOS: Producto[] = [
  { id: 1, nombre: 'Sony FX3', slug: 'sony-fx3', categoria: 'Cámaras', marca: 'Sony', imagenUrl: 'https://ejemplo.invalid/fx3.jpg', unidades: 1 },
  { id: 2, nombre: 'TASCAM DR-40', slug: 'tascam-dr-40', categoria: 'Grabadoras y Mezcladoras', marca: 'TASCAM', imagenUrl: 'https://ejemplo.invalid/dr40.jpg', unidades: 9 },
  { id: 3, nombre: 'Trípode Manfrotto', slug: 'tripode-manfrotto', categoria: 'Trípodes', marca: 'Manfrotto', imagenUrl: null, unidades: 6 },
];
const CATEGORIAS = [
  { id: 3, nombre: 'Cámaras', slug: 'camaras' },
  { id: 5, nombre: 'Grabadoras y Mezcladoras', slug: 'grabadoras-y-mezcladoras' },
  { id: 12, nombre: 'Trípodes', slug: 'tripodes' },
];
const KIT: Kit = {
  id: 7, nombre: 'KIT Sony FX3 #1', slug: 'kit-sony-fx3-1', descripcion: 'Viene con cámara y trípode.', imagenUrl: null,
  componentes: [
    { productoId: 1, nombre: 'Sony FX3', cantidad: 1, slug: 'sony-fx3' },
    { productoId: 3, nombre: 'Trípode Manfrotto', cantidad: 2, slug: 'tripode-manfrotto' },
  ],
};
const DETALLE: DetalleProducto = {
  ...PRODUCTOS[1]!, descripcion: 'Grabadora portátil de 4 pistas.', modelo: 'DR-40',
  imagenes: ['https://ejemplo.invalid/dr40.jpg', 'https://ejemplo.invalid/dr40-b.jpg'],
};

beforeEach(() => {
  vi.mocked(api.listarProductos).mockReset().mockResolvedValue(PRODUCTOS);
  vi.mocked(api.listarCategorias).mockReset().mockResolvedValue(CATEGORIAS);
  vi.mocked(api.listarKits).mockReset().mockResolvedValue([KIT]);
  vi.mocked(api.obtenerProducto).mockReset().mockImplementation(async (s) => (s === DETALLE.slug ? DETALLE : null));
  vi.mocked(api.obtenerKit).mockReset().mockImplementation(async (s) => (s === KIT.slug ? KIT : null));
});

function abrir(url: string) {
  const router = createMemoryRouter(rutas, { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return router;
}
const equipos = () => within(screen.getByRole('region', { name: 'Equipos sueltos' })).queryAllByRole('article');
const nombres = () => equipos().map((a) => within(a).getByRole('heading').textContent);

describe('CA-2.1 · lista del catálogo sin cuenta', () => {
  it('muestra cada producto con foto o marcador, nombre, categoría y unidades', async () => {
    abrir('/catalogo');
    await screen.findByText(/^\d+ equipos?$/); // lista cargada
    expect(nombres()).toEqual(['Sony FX3', 'TASCAM DR-40', 'Trípode Manfrotto']);

    const fx3 = equipos()[0]!;
    expect(within(fx3).getByText('Cámaras')).toBeInTheDocument();
    expect(within(fx3).getByText('1 unidad')).toBeInTheDocument();
    const foto = within(fx3).getByRole('img', { name: 'Fotografía de Sony FX3' });
    expect(foto).toHaveAttribute('loading', 'lazy');
    expect(foto).toHaveAttribute('width');
    expect(foto).toHaveAttribute('height');

    const tripode = equipos()[2]!;
    expect(within(tripode).getByText('Fotografía pendiente')).toBeInTheDocument();
    expect(within(tripode).getByText('6 unidades')).toBeInTheDocument();
  });

  it('si la foto no carga (falta en el bucket) muestra «Fotografía pendiente»', async () => {
    abrir('/catalogo');
    const foto = await screen.findByRole('img', { name: 'Fotografía de TASCAM DR-40' });
    fireEvent.error(foto);
    const tarjeta = equipos()[1]!;
    expect(within(tarjeta).getByText('Fotografía pendiente')).toBeInTheDocument();
    expect(within(tarjeta).queryByRole('img', { name: 'Fotografía de TASCAM DR-40' })).toBeNull();
  });

  it('nunca muestra precios, costos ni series', async () => {
    abrir('/catalogo');
    await screen.findByText(/^\d+ equipos?$/); // lista cargada
    expect(document.body.textContent).not.toMatch(/\$|precio|costo|serie|comprar/i);
  });

  it('tampoco en la sección de kits', async () => {
    abrir('/catalogo?seccion=kits');
    await screen.findByText(/^\d+ kits?$/);
    expect(document.body.textContent).not.toMatch(/\$|precio|costo|serie|comprar/i);
  });

  it('api/catalogo.ts no pide columnas internas ni la tabla assets', () => {
    const fuente = fs.readFileSync(path.resolve(import.meta.dirname, '../api/catalogo.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''); // sin comentarios
    const cadenas = [...fuente.matchAll(/(['`])((?:(?!\1).)*)\1/g)].map((m) => m[2]).join(' ');
    expect(cadenas).not.toMatch(/cost_price|serial_number|notes|purchased_on|daily_rate|discount_pct|available_count|\bassets\b|\*/);
  });
});

describe('CA-2.2 · búsqueda y categorías en la URL', () => {
  it('la búsqueda ignora mayúsculas y tildes y se refleja en ?q=', async () => {
    const usuario = userEvent.setup();
    const router = abrir('/catalogo');
    const buscador = await screen.findByLabelText('Buscar equipo');

    await usuario.type(buscador, 'tascam');
    expect(nombres()).toEqual(['TASCAM DR-40']);
    expect(router.state.location.search).toBe('?q=tascam');

    await usuario.clear(buscador);
    await usuario.type(buscador, 'TASCAM');
    expect(nombres()).toEqual(['TASCAM DR-40']);

    await usuario.clear(buscador);
    await usuario.type(buscador, 'tripode');
    expect(nombres()).toEqual(['Trípode Manfrotto']);

    await usuario.clear(buscador);
    await usuario.type(buscador, 'CÁMARAS'); // también busca por categoría
    expect(nombres()).toEqual(['Sony FX3']);

    await usuario.clear(buscador);
    await usuario.type(buscador, 'manfrotto'); // y por marca
    expect(nombres()).toEqual(['Trípode Manfrotto']);
  });

  it('el filtro por categoría usa chips y ?categoria=', async () => {
    const usuario = userEvent.setup();
    const router = abrir('/catalogo');
    await usuario.click(await screen.findByRole('button', { name: 'Grabadoras y Mezcladoras' }));
    expect(nombres()).toEqual(['TASCAM DR-40']);
    expect(screen.getByRole('button', { name: 'Grabadoras y Mezcladoras' })).toHaveAttribute('aria-pressed', 'true');
    expect(router.state.location.search).toBe('?categoria=grabadoras-y-mezcladoras');

    await usuario.click(screen.getByRole('button', { name: 'Todas' }));
    expect(nombres()).toHaveLength(3);
    expect(router.state.location.search).toBe('');
  });

  it('al abrir (o recargar) una URL compartida se aplican la búsqueda y la categoría', async () => {
    abrir('/catalogo?q=TRIPODE&categoria=tripodes');
    expect(await screen.findByRole('button', { name: 'Trípodes' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Buscar equipo')).toHaveValue('TRIPODE');
    expect(nombres()).toEqual(['Trípode Manfrotto']);
  });
});

describe('CA-2.4 · cargando, vacío y error', () => {
  it('mientras carga muestra el esqueleto', async () => {
    vi.mocked(api.listarProductos).mockReturnValue(new Promise(() => {}));
    abrir('/catalogo');
    expect(await screen.findByText('Cargando el catálogo…')).toBeInTheDocument();
  });

  it('sin resultados muestra el mensaje de la spec y permite quitar filtros', async () => {
    const usuario = userEvent.setup();
    abrir('/catalogo?q=zzz');
    expect(await screen.findByText('No encontramos equipos con esos filtros. Quita un filtro o explora otra categoría.')).toBeInTheDocument();
    await usuario.click(screen.getByRole('link', { name: 'Quitar filtros' }));
    await waitFor(() => expect(nombres()).toHaveLength(3));
  });

  it('si falla la red muestra el error y «Reintentar» vuelve a cargar', async () => {
    const usuario = userEvent.setup();
    vi.mocked(api.listarProductos)
      .mockRejectedValueOnce(new api.ErrorCatalogo('No pudimos cargar el catálogo. Revisa tu conexión e inténtalo de nuevo.'))
      .mockResolvedValue(PRODUCTOS);
    abrir('/catalogo');
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar el catálogo.');
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(nombres()).toHaveLength(3));
    expect(api.listarProductos).toHaveBeenCalledTimes(2);
  });

  it('un error técnico inesperado no se muestra crudo', async () => {
    vi.mocked(api.listarProductos).mockRejectedValue(new Error('FetchError: ECONNREFUSED 127.0.0.1'));
    abrir('/catalogo');
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('No pudimos cargar esta información. Inténtalo de nuevo.');
    expect(alerta).not.toHaveTextContent(/ECONNREFUSED|FetchError/);
  });
});

describe('CA-2.5 · fichas de equipo y de kit', () => {
  it('la ficha muestra foto, descripción, marca, modelo y unidades', async () => {
    abrir('/catalogo/tascam-dr-40');
    expect(await screen.findByRole('heading', { level: 1, name: 'TASCAM DR-40' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Fotografía de TASCAM DR-40' })).toHaveAttribute('loading', 'eager');
    expect(screen.getByRole('img', { name: 'Fotografía de TASCAM DR-40 (vista 2)' })).toHaveAttribute('loading', 'lazy');
    expect(screen.getByText('Grabadora portátil de 4 pistas.')).toBeInTheDocument();
    expect(screen.getByText('Marca').nextElementSibling).toHaveTextContent('TASCAM');
    expect(screen.getByText('Modelo').nextElementSibling).toHaveTextContent('DR-40');
    expect(screen.getByText('9 unidades')).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('TASCAM DR-40 · Bodega COCOA')); // se fija en un efecto
  });

  it('la ficha del kit lista sus componentes (producto × cantidad) con enlace a cada uno', async () => {
    abrir('/kits/kit-sony-fx3-1');
    expect(await screen.findByRole('heading', { level: 1, name: 'KIT Sony FX3 #1' })).toBeInTheDocument();
    const lista = within(screen.getByRole('region', { name: 'Contenido del kit' })).getAllByRole('listitem');
    expect(lista.map((li) => li.textContent)).toEqual(['Sony FX3cantidad: × 1', 'Trípode Manfrottocantidad: × 2']);
    expect(within(lista[1]!).getByRole('link', { name: 'Trípode Manfrotto' })).toHaveAttribute('href', '/catalogo/tripode-manfrotto');
  });

  it('el catálogo tiene una sección de kits que enlaza a su ficha', async () => {
    abrir('/catalogo?seccion=kits');
    const kits = await screen.findByRole('region', { name: 'Kits' });
    expect(await within(kits).findByRole('link', { name: 'KIT Sony FX3 #1' })).toHaveAttribute('href', '/kits/kit-sony-fx3-1');
    expect(within(kits).getByText('2 componentes')).toBeInTheDocument();
  });

  it('un slug inexistente muestra «No encontramos este equipo» / «… este kit»', async () => {
    abrir('/catalogo/no-existe');
    expect(await screen.findByRole('heading', { name: 'No encontramos este equipo' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir al catálogo' })).toHaveAttribute('href', '/catalogo');
  });

  it('un kit inexistente muestra su mensaje', async () => {
    abrir('/kits/no-existe');
    expect(await screen.findByRole('heading', { name: 'No encontramos este kit' })).toBeInTheDocument();
  });
});

describe('«Agregar a mi solicitud» (useAgregarAlCarrito)', () => {
  it('en tarjeta, ficha y kit llama a agregarAlCarrito() y muestra su mensaje', async () => {
    const usuario = userEvent.setup();
    abrir('/catalogo');
    await screen.findByRole('link', { name: 'Prueba, mi cuenta' }); // sesión cargada
    const boton = await screen.findByRole('button', { name: 'Agregar a mi solicitud: TASCAM DR-40' });
    await usuario.click(boton);
    // Se muestra en el aviso global (una sola región role="status").
    await waitFor(() => expect(document.querySelector('[data-avisos]')).toHaveTextContent('Agregado a tu solicitud.'));
    expect(document.querySelectorAll('[role="status"][aria-live]')).toHaveLength(1);
    await usuario.click(within(document.querySelector('[data-avisos]') as HTMLElement).getByRole('button', { name: 'Cerrar aviso' }));
    expect(document.querySelector('[data-avisos]')).toBeEmptyDOMElement();
    await usuario.click(screen.getByRole('tab', { name: /^Kits/ })); // los kits están en su propia sección (CA-6.2)
    const kits = await screen.findByRole('region', { name: 'Kits' });
    await within(kits).findByRole('button', { name: 'Agregar a mi solicitud: KIT Sony FX3 #1' });
    await usuario.click(within(kits).getByRole('button', { name: 'Agregar a mi solicitud: KIT Sony FX3 #1' }));
    await waitFor(() => expect(document.querySelector('[data-avisos]')).toHaveTextContent('Agregado a tu solicitud.'));
  });

  it('también desde la ficha', async () => {
    const usuario = userEvent.setup();
    abrir('/catalogo/tascam-dr-40');
    await screen.findByRole('link', { name: 'Prueba, mi cuenta' }); // sesión cargada
    await usuario.click(await screen.findByRole('button', { name: 'Agregar a mi solicitud: TASCAM DR-40' }));
    await waitFor(() => expect(document.querySelector('[data-avisos]')).toHaveTextContent('Agregado a tu solicitud.'));
  });
});

describe('CA-2.4 en las fichas y cambio de slug', () => {
  it('la ficha de equipo muestra esqueleto y luego error con «Reintentar» que funciona', async () => {
    const usuario = userEvent.setup();
    let fallar!: (e: Error) => void;
    vi.mocked(api.obtenerProducto)
      .mockReturnValueOnce(new Promise((_, rechazar) => { fallar = rechazar; }))
      .mockResolvedValue(DETALLE);
    abrir('/catalogo/tascam-dr-40');
    expect(await screen.findByText('Cargando el equipo…')).toBeInTheDocument();
    fallar(new api.ErrorCatalogo('No pudimos cargar el catálogo. Revisa tu conexión e inténtalo de nuevo.'));
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar el catálogo.');
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'TASCAM DR-40' })).toBeInTheDocument();
  });

  it('la ficha del kit muestra esqueleto y error con «Reintentar»', async () => {
    vi.mocked(api.obtenerKit).mockReturnValueOnce(new Promise(() => {}));
    abrir('/kits/kit-sony-fx3-1');
    expect(await screen.findByText('Cargando el kit…')).toBeInTheDocument();
    cleanup();
    vi.mocked(api.obtenerKit).mockRejectedValueOnce(new Error('500 interno'));
    abrir('/kits/kit-sony-fx3-1');
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar esta información.');
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
  });

  it('al pasar de un slug a otro no se muestra el equipo anterior mientras carga', async () => {
    const OTRO: DetalleProducto = { ...DETALLE, id: 1, nombre: 'Sony FX3', slug: 'sony-fx3' };
    let resolverOtro!: (p: DetalleProducto) => void;
    vi.mocked(api.obtenerProducto).mockImplementation((s) =>
      s === 'sony-fx3' ? new Promise((r) => { resolverOtro = r; }) : Promise.resolve(DETALLE));
    const router = abrir('/catalogo/tascam-dr-40');
    await screen.findByRole('heading', { level: 1, name: 'TASCAM DR-40' });
    await router.navigate('/catalogo/sony-fx3');
    await waitFor(() => expect(screen.queryByRole('heading', { level: 1, name: 'TASCAM DR-40' })).toBeNull());
    expect(screen.getByText('Cargando el equipo…')).toBeInTheDocument();
    resolverOtro(OTRO);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sony FX3' })).toBeInTheDocument();
  });

  it('si fallan los kits, los equipos siguen visibles', async () => {
    vi.mocked(api.listarKits).mockRejectedValue(new Error('fallo'));
    const usuario = userEvent.setup();
    abrir('/catalogo');
    await screen.findByText(/^\d+ equipos?$/);
    expect(nombres()).toHaveLength(3);
    await usuario.click(screen.getByRole('tab', { name: 'Kits' })); // sin total: no cargaron
    const kits = await screen.findByRole('region', { name: 'Kits' });
    expect(await within(kits).findByRole('alert')).toHaveTextContent('No pudimos cargar los kits.');
  });
});
