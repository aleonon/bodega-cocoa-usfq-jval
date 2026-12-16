// Calendario de disponibilidad del catálogo (CA-6.3, CA-6.4) con la API simulada.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../api/catalogo';
import type { Kit, Producto } from '../api/catalogo';
import * as cuenta from '../api/cuenta';
import type { Perfil } from '../api/cuenta';
import { rutas } from '../rutas';
import { errorDeRango, kitsDisponibles } from '../utils/disponibilidad';

vi.mock('../api/catalogo', async (original) => {
  const real = await original<typeof import('../api/catalogo')>();
  return {
    ErrorCatalogo: real.ErrorCatalogo, ErrorDisponibilidad: real.ErrorDisponibilidad,
    listarProductos: vi.fn(), listarCategorias: vi.fn(async () => []), listarKits: vi.fn(),
    obtenerProducto: vi.fn(async () => null), obtenerKit: vi.fn(async () => null), consultarDisponibilidad: vi.fn(),
  };
});
vi.mock('../api/carrito', async (original) => {
  const real = await original<typeof import('../api/carrito')>();
  return {
    ...real,
    contarCarrito: vi.fn(async () => null),
    leerHorario: vi.fn(async () => ({ intervalo: 30, retiroDesde: '08:30', retiroHasta: '17:00', devolucionDesde: null, devolucionHasta: null })),
  };
});
vi.mock('../api/cuenta', async (original) => {
  const real = await original<typeof import('../api/cuenta')>();
  return { ...real, obtenerSesion: vi.fn(), escucharSesion: vi.fn(() => () => {}), obtenerMiPerfil: vi.fn() };
});

const PRODUCTOS: Producto[] = [
  { id: 1, nombre: 'Sony FX3', slug: 'sony-fx3', categoria: 'Cámaras', marca: 'Sony', imagenUrl: null, unidades: 3 },
  { id: 2, nombre: 'Trípode Manfrotto', slug: 'tripode', categoria: 'Trípodes', marca: 'Manfrotto', imagenUrl: null, unidades: 6 },
  { id: 3, nombre: 'Godox SK400', slug: 'godox', categoria: 'Luces', marca: 'Godox', imagenUrl: null, unidades: 2 },
];
const KITS: Kit[] = [
  { id: 10, nombre: 'KIT Cámara', slug: 'kit-camara', descripcion: null, imagenUrl: null,
    componentes: [{ productoId: 1, nombre: 'Sony FX3', cantidad: 1, slug: 'sony-fx3' }, { productoId: 2, nombre: 'Trípode Manfrotto', cantidad: 2, slug: 'tripode' }] },
  { id: 11, nombre: 'KIT Luces', slug: 'kit-luces', descripcion: null, imagenUrl: null,
    componentes: [{ productoId: 3, nombre: 'Godox SK400', cantidad: 2, slug: 'godox' }] },
];
// Rango futuro, en hora de Ecuador (UTC−5).
const DESDE = '2030-01-15T10:00:00-05:00';
const HASTA = '2030-01-15T12:00:00-05:00';
const conRango = (extra = '') => `/catalogo?desde=${encodeURIComponent(DESDE)}&hasta=${encodeURIComponent(HASTA)}${extra}`;
// Libres en el rango: FX3 3, trípode 3, Godox 0.
const LIBRES = new Map([[1, 3], [2, 3], [3, 0]]);
const habilitado = (cambios: Partial<Perfil> = {}): Perfil => ({
  id: 'u1', correo: 'ana@estud.usfq.edu.ec', nombre: 'Ana', carrera: 'Cine', tipo: 'estudiante', estado: 'habilitado', motivoRechazo: null, ...cambios,
});

beforeEach(() => {
  vi.mocked(api.listarProductos).mockReset().mockResolvedValue(PRODUCTOS);
  vi.mocked(api.listarKits).mockReset().mockResolvedValue(KITS);
  vi.mocked(api.consultarDisponibilidad).mockReset().mockResolvedValue(LIBRES);
  vi.mocked(cuenta.obtenerSesion).mockResolvedValue({ id: 'u1', correo: 'ana@estud.usfq.edu.ec' });
  vi.mocked(cuenta.obtenerMiPerfil).mockResolvedValue(habilitado());
});

function abrir(url: string) {
  const router = createMemoryRouter(rutas, { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return router;
}
const enTarjeta = (nombre: string) => within(screen.getAllByRole('article').find((a) => within(a).getByRole('heading').textContent === nombre)!);

describe('cuentas de la disponibilidad', () => {
  it('kit: el componente más escaso manda (producto × cantidad)', () => {
    expect(kitsDisponibles(KITS[0]!, LIBRES)).toBe(1); // FX3 3/1 = 3; trípode 3/2 = 1 → 1
    expect(kitsDisponibles(KITS[1]!, LIBRES)).toBe(0); // Godox 0/2 = 0
    expect(kitsDisponibles(KITS[0]!, new Map([[1, 3]]))).toBeNull(); // falta un dato: no se afirma nada
  });
  it('kit: componentes repetidos se suman y una cantidad 0 es un dato roto (null, no «Infinity»)', () => {
    const repetido: Kit = { ...KITS[0]!, componentes: [
      { productoId: 2, nombre: 'Trípode', cantidad: 1, slug: null }, { productoId: 2, nombre: 'Trípode', cantidad: 2, slug: null }] };
    expect(kitsDisponibles(repetido, LIBRES)).toBe(1); // 3 libres ÷ (1 + 2) = 1
    const roto: Kit = { ...KITS[0]!, componentes: [{ productoId: 1, nombre: 'FX3', cantidad: 0, slug: null }] };
    expect(kitsDisponibles(roto, LIBRES)).toBeNull();
  });
  it('rango fuera del horario de atención o fuera de los pasos de 30 min', () => {
    const ahora = Date.parse('2030-01-01T00:00:00Z');
    const RETIRO = 'Elige una hora de retiro de 10:00 a 13:00 y de 14:30 a 17:00, cada 30 minutos.';
    expect(errorDeRango('2030-01-15T03:00:00-05:00', HASTA, ahora)).toBe(RETIRO);
    expect(errorDeRango('2030-01-15T10:15:00-05:00', HASTA, ahora)).toBe(RETIRO);
    expect(errorDeRango('2030-01-15T08:30:00-05:00', HASTA, ahora)).toBe(RETIRO); // válida con el horario anterior
    expect(errorDeRango('2030-01-15T13:30:00-05:00', '2030-01-15T15:00:00-05:00', ahora)).toBe(RETIRO); // pausa del mediodía
    expect(errorDeRango(DESDE, '2030-01-15T12:10:00-05:00', ahora))
      .toBe('Elige una hora de devolución de 10:00 a 13:00 y de 14:30 a 17:00, cada 30 minutos.');
    expect(errorDeRango(DESDE, '2030-01-15T14:00:00-05:00', ahora)).toMatch(/hora de devolución/);
    expect(errorDeRango(DESDE, '2030-01-15T17:30:00-05:00', ahora)).toMatch(/hora de devolución/);
    expect(errorDeRango(DESDE, HASTA, ahora)).toBeNull();
    expect(errorDeRango('2030-01-15T13:00:00-05:00', '2030-01-15T14:30:00-05:00', ahora)).toBeNull(); // extremos incluidos
    expect(errorDeRango('2030-01-15T10:00:00-05:00', '2030-01-15T17:00:00-05:00', ahora)).toBeNull();
  });
  it('rango inválido: fin antes del inicio o inicio en el pasado', () => {
    const ahora = Date.parse('2030-01-01T00:00:00Z');
    expect(errorDeRango(DESDE, HASTA, ahora)).toBeNull();
    expect(errorDeRango(HASTA, DESDE, ahora)).toBe('La fecha de fin debe ser posterior a la de inicio.');
    expect(errorDeRango('2020-01-15T10:00:00-05:00', '2020-01-15T12:00:00-05:00', ahora)).toBe('El inicio debe ser en el futuro.');
  });
});

describe('CA-6.3 · calendario al inicio del catálogo', () => {
  it('sin rango no muestra disponibilidad ni consulta', async () => {
    abrir('/catalogo');
    expect(await screen.findByRole('region', { name: 'Disponibilidad por fechas' })).toBeInTheDocument();
    await screen.findByText('3 equipos');
    expect(screen.queryByText(/Disponible/)).toBeNull();
    expect(api.consultarDisponibilidad).not.toHaveBeenCalled();
  });

  it('con rango: UNA consulta y cada equipo dice «Disponible (N)» o «No disponible»', async () => {
    abrir(conRango());
    await waitFor(() => expect(enTarjeta('Sony FX3').getByText('Disponible (3)')).toBeInTheDocument());
    expect(enTarjeta('Godox SK400').getByText('No disponible')).toBeInTheDocument();
    expect(api.consultarDisponibilidad).toHaveBeenCalledTimes(1);
    expect(api.consultarDisponibilidad).toHaveBeenCalledWith([1, 2, 3], DESDE, HASTA); // equipos + componentes, sin repetir
  });

  it('kit con un componente sin stock: «No disponible»; el otro, «Disponible (1)»', async () => {
    abrir(conRango('&seccion=kits'));
    await waitFor(() => expect(enTarjeta('KIT Cámara').getByText('Disponible (1)')).toBeInTheDocument());
    expect(enTarjeta('KIT Luces').getByText('No disponible')).toBeInTheDocument();
  });

  it('«Solo disponibles» filtra equipos y kits y queda en la URL', async () => {
    const usuario = userEvent.setup();
    const router = abrir(conRango());
    await usuario.click(await screen.findByRole('button', { name: 'Solo disponibles' }));
    expect(screen.getByRole('button', { name: 'Solo disponibles' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Godox SK400' })).toBeNull());
    expect(screen.getByText('2 equipos')).toBeInTheDocument();
    expect(new URLSearchParams(router.state.location.search).get('solo')).toBe('1');
    await usuario.click(screen.getByRole('tab', { name: /^Kits/ }));
    await screen.findByText('1 kit');
    expect(screen.getByRole('heading', { name: 'KIT Cámara' })).toBeInTheDocument();
  });

  it('elegir un rango válido en el formulario lo pone en la URL (ISO) y consulta', async () => {
    const router = abrir('/catalogo');
    const region = await screen.findByRole('region', { name: 'Disponibilidad por fechas' });
    const r = within(region);
    fireEvent.change(await r.findByLabelText('Retiro: fecha'), { target: { value: '2030-01-15' } });
    fireEvent.change(r.getByLabelText('Retiro: hora'), { target: { value: '10:00' } });
    fireEvent.change(r.getByLabelText('Devolución: fecha'), { target: { value: '2030-01-15' } });
    fireEvent.change(r.getByLabelText('Devolución: hora'), { target: { value: '12:00' } });
    await userEvent.click(r.getByRole('button', { name: 'Consultar disponibilidad' }));
    await waitFor(() => expect(api.consultarDisponibilidad).toHaveBeenCalledTimes(1));
    const p = new URLSearchParams(router.state.location.search);
    expect([p.get('desde'), p.get('hasta')]).toEqual([DESDE, HASTA]);
  });

  it('rango inválido (fin antes del inicio): error junto al campo y no consulta', async () => {
    abrir('/catalogo');
    const r = within(await screen.findByRole('region', { name: 'Disponibilidad por fechas' }));
    fireEvent.change(await r.findByLabelText('Retiro: fecha'), { target: { value: '2030-01-15' } });
    fireEvent.change(r.getByLabelText('Retiro: hora'), { target: { value: '12:00' } });
    fireEvent.change(r.getByLabelText('Devolución: fecha'), { target: { value: '2030-01-15' } });
    fireEvent.change(r.getByLabelText('Devolución: hora'), { target: { value: '10:00' } });
    await userEvent.click(r.getByRole('button', { name: 'Consultar disponibilidad' }));
    expect(r.getByRole('alert')).toHaveTextContent('La fecha de fin debe ser posterior a la de inicio.');
    expect(r.getByLabelText('Retiro: fecha')).toHaveAttribute('aria-invalid', 'true');
    expect(api.consultarDisponibilidad).not.toHaveBeenCalled();
  });

  it('un enlace con un rango ya pasado muestra el error y no consulta', async () => {
    abrir(`/catalogo?desde=${encodeURIComponent('2020-01-15T10:00:00-05:00')}&hasta=${encodeURIComponent('2020-01-15T12:00:00-05:00')}`);
    const r = within(await screen.findByRole('region', { name: 'Disponibilidad por fechas' }));
    expect(await r.findByRole('alert')).toHaveTextContent('El inicio debe ser en el futuro.');
    await screen.findByText('3 equipos');
    expect(api.consultarDisponibilidad).not.toHaveBeenCalled();
  });

  it('la URL conserva el rango al cambiar de sección y al buscar', async () => {
    const usuario = userEvent.setup();
    const router = abrir(conRango());
    await usuario.click(await screen.findByRole('tab', { name: /^Kits/ }));
    await usuario.type(screen.getByLabelText('Buscar kit'), 'luces');
    const p = new URLSearchParams(router.state.location.search);
    expect([p.get('desde'), p.get('hasta'), p.get('seccion'), p.get('q')]).toEqual([DESDE, HASTA, 'kits', 'luces']);
    expect(api.consultarDisponibilidad).toHaveBeenCalledTimes(1); // buscar no vuelve a consultar
  });
});

describe('arreglos de la revisión', () => {
  it('un enlace con una hora fuera del horario muestra el error y no consulta', async () => {
    abrir(`/catalogo?desde=${encodeURIComponent('2030-01-15T03:15:00-05:00')}&hasta=${encodeURIComponent(HASTA)}`);
    const r = within(await screen.findByRole('region', { name: 'Disponibilidad por fechas' }));
    expect(await r.findByRole('alert')).toHaveTextContent('Elige una hora de retiro de 10:00 a 13:00 y de 14:30 a 17:00');
    expect(r.getByLabelText('Retiro: hora')).toHaveValue(''); // la hora del enlace no se ofrece: queda «sin elegir»
    expect(r.getByLabelText('Devolución: hora')).toHaveValue('12:00');
    await screen.findByText('3 equipos');
    expect(api.consultarDisponibilidad).not.toHaveBeenCalled();
    expect(r.getByLabelText('Retiro: fecha')).not.toHaveFocus(); // el error de la URL no roba el foco
    // El estado también quedó sin hora (no solo el <select>): consultar pide elegirla.
    await userEvent.setup().click(r.getByRole('button', { name: 'Consultar disponibilidad' }));
    expect(await r.findByText('Elige la fecha y hora de inicio y de fin.')).toBeInTheDocument();
  });

  it('sin sesión el aviso aparece aunque todavía no haya rango', async () => {
    vi.mocked(cuenta.obtenerSesion).mockResolvedValue(null);
    abrir('/catalogo');
    expect(await screen.findByText('Inicia sesión para ver la disponibilidad por fechas.')).toBeInTheDocument();
  });

  it('cuenta pendiente: el aviso aparece aunque todavía no haya rango', async () => {
    vi.mocked(cuenta.obtenerMiPerfil).mockResolvedValue(habilitado({ estado: 'pendiente' }));
    abrir('/catalogo');
    expect(await screen.findByText(/Tu cuenta está en revisión/)).toBeInTheDocument();
  });

  it('si el perfil no carga: error con «Reintentar» (no «tu cuenta no está habilitada»)', async () => {
    const usuario = userEvent.setup();
    vi.mocked(cuenta.obtenerMiPerfil).mockRejectedValueOnce(new Error('red'));
    abrir(conRango());
    const r = within(await screen.findByRole('region', { name: 'Disponibilidad por fechas' }));
    expect(await r.findByText('No pudimos comprobar tu cuenta para ver la disponibilidad.')).toBeInTheDocument();
    expect(r.queryByText(/no está habilitada/)).toBeNull();
    await usuario.click(r.getByRole('button', { name: 'Reintentar' }));
    expect(await enTarjeta('Sony FX3').findByText('Disponible (3)')).toBeInTheDocument();
  });

  it('kits sin disponibles con «Solo disponibles»: «Quitar filtros» quita solo y búsqueda, conserva el rango', async () => {
    vi.mocked(api.consultarDisponibilidad).mockResolvedValue(new Map([[1, 0], [2, 0], [3, 0]]));
    abrir(conRango('&seccion=kits&solo=1'));
    expect(await screen.findByText('No encontramos kits disponibles con esos filtros.')).toBeInTheDocument();
    const href = screen.getByRole('link', { name: 'Quitar filtros' }).getAttribute('href')!;
    const p = new URLSearchParams(href.split('?')[1]);
    expect([p.get('desde'), p.get('hasta'), p.get('seccion'), p.get('solo')]).toEqual([DESDE, HASTA, 'kits', null]);
  });

  it('«Quitar filtros» en equipos conserva el rango', async () => {
    abrir(conRango('&q=zzz'));
    const enlace = await screen.findByRole('link', { name: 'Quitar filtros' });
    const p = new URLSearchParams(enlace.getAttribute('href')!.split('?')[1]);
    expect([p.get('desde'), p.get('hasta'), p.get('q')]).toEqual([DESDE, HASTA, null]);
  });

  it('si la URL cambia (atrás/adelante), el formulario muestra las fechas nuevas', async () => {
    const router = abrir(conRango());
    await screen.findByRole('region', { name: 'Disponibilidad por fechas' });
    const r = () => within(screen.getByRole('region', { name: 'Disponibilidad por fechas' }));
    expect(await r().findByLabelText('Devolución: hora')).toHaveValue('12:00');
    await act(async () => { await router.navigate(`/catalogo?desde=${encodeURIComponent(DESDE)}&hasta=${encodeURIComponent('2030-01-15T14:30:00-05:00')}`); });
    expect(await r().findByLabelText('Devolución: hora')).toHaveValue('14:30');
  });

  it('reintentar los kits no repite la consulta de disponibilidad del mismo rango', async () => {
    const usuario = userEvent.setup();
    vi.mocked(api.listarKits).mockReset().mockRejectedValueOnce(new Error('red')).mockResolvedValue(KITS);
    abrir(conRango('&seccion=kits'));
    const fallo = await screen.findByText('No pudimos cargar los kits. Inténtalo de nuevo.');
    await waitFor(() => expect(api.consultarDisponibilidad).toHaveBeenCalledTimes(1));
    await usuario.click(within(fallo.closest('[role="alert"]')!).getByRole('button', { name: 'Reintentar' }));
    await screen.findByText('2 kits');
    // los ids son los mismos (los kits solo traen productos que ya estaban): no hace falta otra llamada
    await waitFor(() => expect(enTarjeta('KIT Cámara').getByText('Disponible (1)')).toBeInTheDocument());
    expect(api.consultarDisponibilidad).toHaveBeenCalledTimes(1);
  });
});

describe('estados', () => {
  it('consultando: esqueleto en las tarjetas; luego el resultado', async () => {
    let responder!: (m: Map<number, number>) => void;
    vi.mocked(api.consultarDisponibilidad).mockReturnValueOnce(new Promise((r) => { responder = r; }));
    abrir(conRango());
    await screen.findByText('3 equipos');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Consultando disponibilidad…' })).toBeDisabled());
    expect(screen.getAllByRole('article')[0]!.querySelector('[class*="consultando"]')).not.toBeNull();
    await act(async () => responder(LIBRES));
    expect(await enTarjeta('Sony FX3').findByText('Disponible (3)')).toBeInTheDocument();
  });

  it('error con «Reintentar» que vuelve a consultar', async () => {
    const usuario = userEvent.setup();
    vi.mocked(api.consultarDisponibilidad).mockRejectedValueOnce(
      new api.ErrorDisponibilidad('No pudimos consultar la disponibilidad. Revisa tu conexión e inténtalo de nuevo.', 'otro'));
    abrir(conRango());
    const r = within(await screen.findByRole('region', { name: 'Disponibilidad por fechas' }));
    expect(await r.findByRole('alert')).toHaveTextContent('No pudimos consultar la disponibilidad.');
    await usuario.click(r.getByRole('button', { name: 'Reintentar' }));
    expect(await enTarjeta('Sony FX3').findByText('Disponible (3)')).toBeInTheDocument();
    expect(api.consultarDisponibilidad).toHaveBeenCalledTimes(2);
  });

  it('sin resultados con «Solo disponibles»', async () => {
    vi.mocked(api.consultarDisponibilidad).mockResolvedValue(new Map([[1, 0], [2, 0], [3, 0]]));
    abrir(conRango('&solo=1'));
    expect(await screen.findByText('No encontramos equipos con esos filtros. Quita un filtro o explora otra categoría.')).toBeInTheDocument();
  });

  it('una respuesta vieja no pisa la del rango nuevo', async () => {
    let viejo!: (m: Map<number, number>) => void;
    vi.mocked(api.consultarDisponibilidad)
      .mockReturnValueOnce(new Promise((r) => { viejo = r; }))
      .mockResolvedValueOnce(new Map([[1, 1], [2, 1], [3, 1]]));
    const router = abrir(conRango());
    await waitFor(() => expect(api.consultarDisponibilidad).toHaveBeenCalledTimes(1));
    const nuevoHasta = '2030-01-15T14:30:00-05:00';
    await act(async () => { await router.navigate(`/catalogo?desde=${encodeURIComponent(DESDE)}&hasta=${encodeURIComponent(nuevoHasta)}`); });
    expect(await enTarjeta('Sony FX3').findByText('Disponible (1)')).toBeInTheDocument();
    await act(async () => viejo(new Map([[1, 9], [2, 9], [3, 9]])));
    expect(enTarjeta('Sony FX3').queryByText('Disponible (9)')).toBeNull();
    expect(enTarjeta('Sony FX3').getByText('Disponible (1)')).toBeInTheDocument();
  });
});

describe('CA-6.4 · sin sesión o sin cuenta habilitada', () => {
  it('sin sesión el calendario se ve, pero en vez de la disponibilidad pide iniciar sesión (y no consulta)', async () => {
    vi.mocked(cuenta.obtenerSesion).mockResolvedValue(null);
    abrir(conRango());
    const r = within(await screen.findByRole('region', { name: 'Disponibilidad por fechas' }));
    expect(await r.findByText('Inicia sesión para ver la disponibilidad por fechas.')).toBeInTheDocument();
    expect(r.getByRole('link', { name: 'Iniciar sesión' }))
      .toHaveAttribute('href', `/entrar?volver=${encodeURIComponent(conRango())}`);
    expect(await r.findByLabelText('Retiro: fecha')).toBeInTheDocument();
    await screen.findByText('3 equipos');
    expect(screen.queryByText(/Disponible \(/)).toBeNull();
    expect(api.consultarDisponibilidad).not.toHaveBeenCalled();
  });

  it('cuenta pendiente: lo explica y no consulta', async () => {
    vi.mocked(cuenta.obtenerMiPerfil).mockResolvedValue(habilitado({ estado: 'pendiente' }));
    abrir(conRango());
    expect(await screen.findByText(/Tu cuenta está en revisión/)).toBeInTheDocument();
    expect(api.consultarDisponibilidad).not.toHaveBeenCalled();
  });

  it('si la base responde que hace falta sesión, se muestra el mismo aviso', async () => {
    vi.mocked(api.consultarDisponibilidad).mockRejectedValue(new api.ErrorDisponibilidad('Inicia sesión para ver la disponibilidad por fechas.', 'sesion'));
    abrir(conRango());
    expect(await screen.findByText('Inicia sesión para ver la disponibilidad por fechas.')).toBeInTheDocument();
  });
});

