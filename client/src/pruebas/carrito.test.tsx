// /carrito y /mis-solicitudes (CA-3.1 a CA-3.5 y «ya no disponible») con la API simulada.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as carrito from '../api/carrito';
import type { Carrito, Horario, RespuestaCarrito } from '../api/carrito';
import * as cuenta from '../api/cuenta';
import type { Perfil } from '../api/cuenta';
import * as solicitudes from '../api/solicitudes';
import { rutas } from '../rutas';

vi.mock('../api/carrito', async (original) => {
  const real = await original<typeof import('../api/carrito')>();
  return {
    ...real, // ErrorCarrito, claveLinea y AVISO_VENCIDO reales
    agregarAlCarrito: vi.fn(), obtenerCarrito: vi.fn(), quitarDelCarrito: vi.fn(), cambiarCantidad: vi.fn(),
    fijarVentana: vi.fn(), consultarDisponibilidad: vi.fn(), enviarSolicitud: vi.fn(), leerHorario: vi.fn(),
    contarCarrito: vi.fn(async () => null), // la barra no sale a la red
  };
});
vi.mock('../api/solicitudes', async (original) => {
  const real = await original<typeof import('../api/solicitudes')>();
  return { ...real, listarMisSolicitudes: vi.fn() };
});
vi.mock('../api/catalogo', () => ({ listarKits: vi.fn(async () => []) }));
vi.mock('../api/cuenta', async (original) => {
  const real = await original<typeof import('../api/cuenta')>();
  return {
    ...real,
    obtenerSesion: vi.fn(async () => ({ id: 'u1', correo: 'ana@estud.usfq.edu.ec' })),
    escucharSesion: vi.fn(() => () => {}),
    obtenerMiPerfil: vi.fn(),
    salir: vi.fn(async () => true),
  };
});

const perfil = (cambios: Partial<Perfil> = {}): Perfil => ({
  id: 'u1', correo: 'ana@estud.usfq.edu.ec', nombre: 'Ana Pérez', carrera: 'Cine',
  tipo: 'estudiante', estado: 'habilitado', motivoRechazo: null, ...cambios,
});
const HORARIO: Horario = { intervalo: 30, retiroDesde: '08:30', retiroHasta: '17:00', devolucionDesde: null, devolucionHasta: null };
const enMinutos = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
const carritoCon = (cambios: Partial<Carrito> = {}): Carrito => ({
  id: 12, inicio: null, fin: null, venceEn: enMinutos(60),
  lineas: [
    { productoId: 2, kitId: null, nombre: 'Tascam DR-40', cantidad: 2 },
    { productoId: null, kitId: 7, nombre: 'KIT Sony FX3', cantidad: 1 },
  ],
  ...cambios,
});
// 10:00–12:00 del 10 de enero de 2099, hora de Ecuador (UTC−5).
const CON_VENTANA = { inicio: '2099-01-10T15:00:00Z', fin: '2099-01-10T17:00:00Z' };
// Horario de atención (15 dic 2026), escrito a mano a propósito: no se importa de utils/horario.
const HORAS_NUEVAS = ['10:00', '10:30', '11:00', '11:30', '12:00', '12:30', '13:00',
  '14:30', '15:00', '15:30', '16:00', '16:30', '17:00'];
const resp = (c: Carrito | null, aviso: string | null = null): RespuestaCarrito => ({ carrito: c, aviso });

beforeEach(() => {
  vi.mocked(cuenta.obtenerMiPerfil).mockResolvedValue(perfil());
  vi.mocked(carrito.leerHorario).mockResolvedValue(HORARIO);
  vi.mocked(carrito.obtenerCarrito).mockReset().mockResolvedValue(resp(carritoCon()));
  vi.mocked(carrito.consultarDisponibilidad).mockReset().mockResolvedValue({ 'p:2': true, 'k:7': true });
  for (const f of [carrito.cambiarCantidad, carrito.quitarDelCarrito, carrito.fijarVentana, carrito.enviarSolicitud]) {
    vi.mocked(f).mockReset();
  }
});
afterEach(() => vi.useRealTimers());

function abrir(url = '/carrito') {
  const router = createMemoryRouter(rutas, { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return router;
}
const lineaDe = (nombre: string) => screen.getByRole('heading', { level: 3, name: nombre }).closest('li') as HTMLElement;

async function elegirVentana(usuario: ReturnType<typeof userEvent.setup>, v: { fi: string; hi: string; ff: string; hf: string }) {
  fireEvent.change(screen.getByLabelText('Retiro: fecha'), { target: { value: v.fi } });
  await usuario.selectOptions(screen.getByLabelText('Retiro: hora'), v.hi);
  fireEvent.change(screen.getByLabelText('Devolución: fecha'), { target: { value: v.ff } });
  await usuario.selectOptions(screen.getByLabelText('Devolución: hora'), v.hf);
  await usuario.click(screen.getByRole('button', { name: 'Consultar disponibilidad' }));
}

describe('estados de /carrito', () => {
  it('mientras carga muestra el esqueleto', async () => {
    vi.mocked(carrito.obtenerCarrito).mockReturnValue(new Promise(() => {}));
    abrir();
    expect(await screen.findByText('Cargando tu carrito…')).toBeInTheDocument();
  });

  it('lista los ítems con su cantidad y el tiempo que falta', async () => {
    abrir();
    expect(await screen.findByRole('heading', { level: 3, name: 'Tascam DR-40' })).toBeInTheDocument();
    expect(within(lineaDe('Tascam DR-40')).getByRole('group', { name: 'Cantidad de Tascam DR-40' })).toHaveTextContent('2');
    expect(within(lineaDe('KIT Sony FX3')).getByText('Kit')).toBeInTheDocument();
    expect(screen.getByText(/Tu carrito vence en 60 min/)).toBeInTheDocument();
    expect(document.title).toBe('Carrito · Bodega COCOA');
  });

  it('vacío: invita a explorar el catálogo', async () => {
    vi.mocked(carrito.obtenerCarrito).mockResolvedValue(resp(null));
    abrir();
    expect(await screen.findByRole('heading', { name: 'Tu carrito está vacío.' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Explorar catálogo' })).toHaveAttribute('href', '/catalogo');
  });

  it('error recuperable con «Reintentar» que vuelve a pedir el carrito', async () => {
    vi.mocked(carrito.obtenerCarrito).mockRejectedValueOnce(
      new carrito.ErrorCarrito('No pudimos completar este paso. Revisa tu conexión e inténtalo de nuevo.'));
    const usuario = userEvent.setup();
    abrir();
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos completar este paso.');
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { level: 3, name: 'Tascam DR-40' })).toBeInTheDocument();
    expect(carrito.obtenerCarrito).toHaveBeenCalledTimes(2);
  });

  it('una cuenta pendiente ve el aviso y no se llama a la base', async () => {
    vi.mocked(cuenta.obtenerMiPerfil).mockResolvedValue(perfil({ estado: 'pendiente' }));
    abrir();
    expect(await screen.findByRole('heading', { name: 'Tu cuenta está en revisión; podrás solicitar cuando COCOA la habilite.' }))
      .toBeInTheDocument();
    expect(carrito.obtenerCarrito).not.toHaveBeenCalled();
  });
});

describe('CA-3.1 · cantidades con tope de la base', () => {
  it('sube a 3 y al intentar 4 muestra «Solo hay 3 unidades de este equipo.» sin perder la línea', async () => {
    const tres = carritoCon({ lineas: [{ productoId: 2, kitId: null, nombre: 'Tascam DR-40', cantidad: 3 }] });
    vi.mocked(carrito.cambiarCantidad)
      .mockResolvedValueOnce(resp(tres))
      .mockRejectedValueOnce(new carrito.ErrorCarrito('Solo hay 3 unidades de este equipo.', '22023'));
    vi.mocked(carrito.obtenerCarrito)
      .mockResolvedValueOnce(resp(carritoCon({ lineas: [{ productoId: 2, kitId: null, nombre: 'Tascam DR-40', cantidad: 2 }] })))
      .mockResolvedValue(resp(tres)); // lo que la base devuelve tras el error
    const usuario = userEvent.setup();
    abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Agregar una unidad de Tascam DR-40' }));
    await waitFor(() => expect(screen.getByRole('group', { name: 'Cantidad de Tascam DR-40' })).toHaveTextContent('3'));
    expect(carrito.cambiarCantidad).toHaveBeenLastCalledWith(expect.objectContaining({ productoId: 2, cantidad: 2 }), 3);

    await usuario.click(screen.getByRole('button', { name: 'Agregar una unidad de Tascam DR-40' }));
    expect(await within(lineaDe('Tascam DR-40')).findByRole('alert')).toHaveTextContent('Solo hay 3 unidades de este equipo.');
    expect(screen.getByRole('group', { name: 'Cantidad de Tascam DR-40' })).toHaveTextContent('3');
  });

  it('«Quitar» llama a quitarDelCarrito con esa línea', async () => {
    vi.mocked(carrito.quitarDelCarrito).mockResolvedValue(resp(carritoCon({ lineas: [carritoCon().lineas[1]!] })));
    const usuario = userEvent.setup();
    abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Quitar Tascam DR-40 del carrito' }));
    await waitFor(() => expect(screen.queryByRole('heading', { level: 3, name: 'Tascam DR-40' })).toBeNull());
    expect(carrito.quitarDelCarrito).toHaveBeenCalledWith(expect.objectContaining({ productoId: 2 }));
  });
});

describe('CA-3.2 · el carrito vence a los 60 minutos', () => {
  it('al abrir un carrito vencido se ve vacío con «Tu carrito venció. Vuelve a armarlo.»', async () => {
    vi.mocked(carrito.obtenerCarrito).mockResolvedValue(resp(null, 'Tu carrito venció. Vuelve a armarlo.'));
    abrir();
    expect(await screen.findByRole('heading', { name: 'Tu carrito venció. Vuelve a armarlo.' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar solicitud' })).toBeNull();
  });

  it('con la pantalla abierta, al llegar a 0 vuelve a pedir el carrito y muestra el aviso', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(carrito.obtenerCarrito)
      .mockResolvedValueOnce(resp(carritoCon({ venceEn: enMinutos(1) })))
      .mockResolvedValueOnce(resp(null, 'Tu carrito venció. Vuelve a armarlo.'));
    abrir();
    expect(await screen.findByText(/Tu carrito vence en 1 min/)).toBeInTheDocument();
    await act(async () => {}); // aplica los efectos pendientes: el intervalo ya existe antes de adelantar
    for (let s = 0; s < 61; s++) act(() => vi.advanceTimersByTime(1000));
    expect(await screen.findByRole('heading', { name: 'Tu carrito venció. Vuelve a armarlo.' })).toBeInTheDocument();
    expect(carrito.obtenerCarrito).toHaveBeenCalledTimes(2);
  });

  it('avisa cuando faltan 10 minutos o menos', async () => {
    vi.mocked(carrito.obtenerCarrito).mockResolvedValue(resp(carritoCon({ venceEn: enMinutos(5) })));
    abrir();
    expect(await screen.findByText('Tu carrito vence en 5 min. Envía la solicitud antes de que se vacíe.')).toBeInTheDocument();
  });
});

describe('CA-3.3 · una sola ventana, hora de Ecuador y 24 h', () => {
  it('retiro y devolución ofrecen solo el horario de atención (10:00–13:00 y 14:30–17:00, cada 30 min)', async () => {
    abrir();
    const opciones = async (etiqueta: string) =>
      within(await screen.findByLabelText(etiqueta)).getAllByRole('option').map((o) => o.textContent);
    expect(await opciones('Retiro: hora')).toEqual(['Elige la hora', ...HORAS_NUEVAS]);
    expect(await opciones('Devolución: hora')).toEqual(['Elige la hora', ...HORAS_NUEVAS]);
  });

  it('una ventana guardada fuera del horario se muestra «sin elegir» y no deja enviar', async () => {
    // 08:30–13:30 del 10 de enero de 2099 (válida con el horario anterior).
    vi.mocked(carrito.obtenerCarrito).mockResolvedValue(resp(carritoCon({ inicio: '2099-01-10T13:30:00Z', fin: '2099-01-10T18:30:00Z' })));
    abrir();
    expect(await screen.findByLabelText('Retiro: hora')).toHaveValue('');
    expect(screen.getByLabelText('Devolución: hora')).toHaveValue('');
    expect(screen.getByLabelText('Retiro: fecha')).toHaveValue('2099-01-10');
    expect(screen.getByRole('button', { name: 'Enviar solicitud' })).toBeDisabled();
    // El estado también quedó sin hora (no solo el <select>): consultar pide elegirla y no llama a la base.
    await userEvent.setup().click(screen.getByRole('button', { name: 'Consultar disponibilidad' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Elige la fecha y hora de inicio y de fin.');
    expect(carrito.fijarVentana).not.toHaveBeenCalled();
  });

  it('exige fin posterior al inicio sin llamar a la base ni borrar lo elegido', async () => {
    const usuario = userEvent.setup();
    abrir();
    await screen.findByLabelText('Retiro: fecha');
    await elegirVentana(usuario, { fi: '2099-01-10', hi: '12:00', ff: '2099-01-10', hf: '10:00' });
    expect(await screen.findByRole('alert')).toHaveTextContent('La fecha de fin debe ser posterior a la de inicio.');
    expect(carrito.fijarVentana).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Retiro: hora')).toHaveValue('12:00');
    expect(screen.getByLabelText('Retiro: fecha')).toHaveAttribute('aria-invalid', 'true');
  });

  it('exige inicio en el futuro', async () => {
    const usuario = userEvent.setup();
    abrir();
    await screen.findByLabelText('Retiro: fecha');
    await elegirVentana(usuario, { fi: '2020-01-10', hi: '10:00', ff: '2020-01-10', hf: '12:00' });
    expect(await screen.findByRole('alert')).toHaveTextContent('El inicio debe ser en el futuro.');
    expect(carrito.fijarVentana).not.toHaveBeenCalled();
  });

  it('manda la ventana en hora de Ecuador y muestra en español el error de la base', async () => {
    vi.mocked(carrito.fijarVentana).mockRejectedValue(
      new carrito.ErrorCarrito('Los retiros son de 08:30 a 17:00 (hora de Ecuador).', '22023'));
    const usuario = userEvent.setup();
    abrir();
    await screen.findByLabelText('Retiro: fecha');
    await elegirVentana(usuario, { fi: '2099-01-10', hi: '10:00', ff: '2099-01-11', hf: '10:30' });
    expect(carrito.fijarVentana).toHaveBeenCalledWith('2099-01-10T10:00:00-05:00', '2099-01-11T10:30:00-05:00');
    expect(await screen.findByRole('alert')).toHaveTextContent('Los retiros son de 08:30 a 17:00 (hora de Ecuador).');
    expect(screen.getByLabelText('Devolución: fecha')).toHaveValue('2099-01-11');
  });
});

describe('CA-3.4 · disponibilidad por ítem en la ventana', () => {
  it('cada ítem muestra «Disponible» o «No disponible» y no se puede enviar si algo falta', async () => {
    vi.mocked(carrito.fijarVentana).mockResolvedValue(resp(carritoCon(CON_VENTANA)));
    vi.mocked(carrito.consultarDisponibilidad).mockResolvedValue({ 'p:2': true, 'k:7': false });
    const usuario = userEvent.setup();
    abrir();
    await screen.findByLabelText('Retiro: fecha');
    expect(screen.getByRole('button', { name: 'Enviar solicitud' })).toBeDisabled();
    await elegirVentana(usuario, { fi: '2099-01-10', hi: '10:00', ff: '2099-01-10', hf: '12:00' });

    expect(await within(lineaDe('Tascam DR-40')).findByText('Disponible')).toBeInTheDocument();
    expect(within(lineaDe('KIT Sony FX3')).getByText('No disponible')).toBeInTheDocument();
    expect(carrito.consultarDisponibilidad).toHaveBeenCalledWith(expect.objectContaining(CON_VENTANA));
    expect(screen.getByRole('button', { name: 'Enviar solicitud' })).toBeDisabled();
    expect(screen.getByText('Algún equipo no está disponible en esas fechas. Cambia las fechas o quítalo del carrito.'))
      .toBeInTheDocument();
    expect(screen.getByText(/Retiro: .* · 10:00/)).toBeInTheDocument();
    expect(screen.getByText(/Devolución: .* · 12:00/)).toBeInTheDocument();
  });

  it('cambiar las fechas sin consultar de nuevo vuelve a bloquear el envío', async () => {
    vi.mocked(carrito.obtenerCarrito).mockResolvedValue(resp(carritoCon(CON_VENTANA)));
    abrir();
    const enviar = await screen.findByRole('button', { name: 'Enviar solicitud' });
    await waitFor(() => expect(enviar).toBeEnabled());
    expect(screen.getByLabelText('Retiro: hora')).toHaveValue('10:00'); // se recupera la ventana guardada
    fireEvent.change(screen.getByLabelText('Devolución: fecha'), { target: { value: '2099-01-12' } });
    expect(enviar).toBeDisabled();
    expect(within(lineaDe('Tascam DR-40')).queryByText('Disponible')).toBeNull();
  });
});

describe('CA-3.5 · enviar la solicitud', () => {
  beforeEach(() => {
    vi.mocked(carrito.obtenerCarrito).mockResolvedValue(resp(carritoCon(CON_VENTANA)));
  });

  it('el propósito es obligatorio', async () => {
    const usuario = userEvent.setup();
    abrir();
    const enviar = await screen.findByRole('button', { name: 'Enviar solicitud' });
    await waitFor(() => expect(enviar).toBeEnabled());
    await usuario.type(screen.getByLabelText('Propósito de uso'), '   ');
    await usuario.click(enviar);
    expect(await screen.findByRole('alert')).toHaveTextContent('Escribe para qué usarás los equipos.');
    expect(screen.getByLabelText('Propósito de uso')).toHaveFocus();
    expect(carrito.enviarSolicitud).not.toHaveBeenCalled();
  });

  it('muestra «Pendiente de aprobación», el número y deja el carrito vacío; el doble clic envía una vez', async () => {
    let terminar!: () => void;
    vi.mocked(carrito.enviarSolicitud).mockReturnValue(new Promise((r) => {
      terminar = () => r({ tipo: 'enviada', id: 42, ...CON_VENTANA });
    }));
    const usuario = userEvent.setup();
    abrir();
    const enviar = await screen.findByRole('button', { name: 'Enviar solicitud' });
    await waitFor(() => expect(enviar).toBeEnabled());
    await usuario.type(screen.getByLabelText('Propósito de uso'), 'Documental de clase');
    await usuario.dblClick(enviar);
    const enviando = screen.getByRole('button', { name: 'Enviando solicitud…' });
    expect(enviando).toBeDisabled();
    await usuario.click(enviando);
    expect(carrito.enviarSolicitud).toHaveBeenCalledTimes(1);
    expect(carrito.enviarSolicitud).toHaveBeenCalledWith('Documental de clase');

    await act(async () => terminar());
    const titulo = await screen.findByRole('heading', { name: 'Solicitud enviada. Está pendiente de aprobación.' });
    expect(titulo).toHaveFocus();
    expect(screen.getByText('Pendiente de aprobación')).toBeInTheDocument();
    expect(screen.getByText('#42')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver mis solicitudes' })).toHaveAttribute('href', '/mis-solicitudes');
    expect(screen.queryByRole('heading', { level: 3, name: 'Tascam DR-40' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Enviar solicitud/ })).toBeNull();
  });

  it('carrito vencido al enviar: se ve el aviso y no se crea nada', async () => {
    vi.mocked(carrito.enviarSolicitud).mockResolvedValue({ tipo: 'vencido', aviso: 'Tu carrito venció. Vuelve a armarlo.' });
    const usuario = userEvent.setup();
    abrir();
    const enviar = await screen.findByRole('button', { name: 'Enviar solicitud' });
    await waitFor(() => expect(enviar).toBeEnabled());
    await usuario.type(screen.getByLabelText('Propósito de uso'), 'Doc');
    await usuario.click(enviar);
    expect(await screen.findByRole('heading', { name: 'Tu carrito venció. Vuelve a armarlo.' })).toBeInTheDocument();
  });
});

describe('CA-3.6 a CA-3.9 · «ya no está disponible» al enviar', () => {
  it('muestra el mensaje con el nombre y conserva carrito, fechas y propósito', async () => {
    vi.mocked(carrito.obtenerCarrito).mockResolvedValue(resp(carritoCon(CON_VENTANA)));
    vi.mocked(carrito.enviarSolicitud).mockRejectedValue(new carrito.ErrorCarrito(
      'Ese equipo ya no está disponible en esas fechas. Equipo: Tascam DR-40.', 'P0001', 2));
    vi.mocked(carrito.consultarDisponibilidad)
      .mockResolvedValueOnce({ 'p:2': true, 'k:7': true })
      .mockResolvedValue({ 'p:2': false, 'k:7': true });
    const usuario = userEvent.setup();
    abrir();
    const enviar = await screen.findByRole('button', { name: 'Enviar solicitud' });
    await waitFor(() => expect(enviar).toBeEnabled());
    await usuario.type(screen.getByLabelText('Propósito de uso'), 'Documental de clase');
    await usuario.click(enviar);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ese equipo ya no está disponible en esas fechas. Equipo: Tascam DR-40.');
    expect(screen.getByRole('heading', { level: 3, name: 'Tascam DR-40' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'KIT Sony FX3' })).toBeInTheDocument();
    expect(screen.getByLabelText('Propósito de uso')).toHaveValue('Documental de clase');
    expect(screen.getByLabelText('Retiro: hora')).toHaveValue('10:00');
    // Carga + relectura antes de enviar + relectura tras el error.
    expect(carrito.obtenerCarrito).toHaveBeenCalledTimes(3);
    expect(await within(lineaDe('Tascam DR-40')).findByText('No disponible')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar solicitud' })).toBeDisabled();
  });
});

describe('hallazgos de la revisión: reloj, aviso único, foco y otra pestaña', () => {
  it('si el reloj va adelantado, sigue preguntando cada 15 s hasta que la base lo vence', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const vigente = carritoCon({ venceEn: enMinutos(1) });
    vi.mocked(carrito.obtenerCarrito)
      .mockResolvedValueOnce(resp(vigente))
      .mockResolvedValueOnce(resp(vigente)) // la base dice que todavía no vence
      .mockResolvedValueOnce(resp(null, 'Tu carrito venció. Vuelve a armarlo.'));
    abrir();
    await screen.findByText(/Tu carrito vence en 1 min/);
    await act(async () => {}); // aplica los efectos pendientes: el intervalo ya existe antes de adelantar
    for (let s = 0; s < 61; s++) act(() => vi.advanceTimersByTime(1000));
    await waitFor(() => expect(carrito.obtenerCarrito).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Tu carrito está venciendo…')).toBeInTheDocument();
    for (let s = 0; s < 16; s++) act(() => vi.advanceTimersByTime(1000));
    const titulo = await screen.findByRole('heading', { name: 'Tu carrito venció. Vuelve a armarlo.' });
    expect(titulo.closest('[role="status"]')).not.toBeNull(); // se anuncia
    await waitFor(() => expect(titulo.closest('[tabindex="-1"]')).toHaveFocus());
    expect(carrito.obtenerCarrito).toHaveBeenCalledTimes(3);
  });

  it('el aviso de vencido se muestra una vez y desaparece con la siguiente respuesta', async () => {
    const nuevo = carritoCon({ lineas: [{ productoId: 2, kitId: null, nombre: 'Tascam DR-40', cantidad: 1 }] });
    vi.mocked(carrito.cambiarCantidad).mockResolvedValue(resp(nuevo, 'Tu carrito venció. Vuelve a armarlo.'));
    vi.mocked(carrito.quitarDelCarrito).mockResolvedValue(resp(carritoCon({ lineas: [carritoCon().lineas[1]!] })));
    const usuario = userEvent.setup();
    abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Agregar una unidad de Tascam DR-40' }));
    expect(await screen.findByText('Tu carrito venció. Vuelve a armarlo.')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Quitar Tascam DR-40 del carrito' }));
    await waitFor(() => expect(screen.queryByText('Tu carrito venció. Vuelve a armarlo.')).toBeNull());
  });

  it('con teclado, «+» conserva el foco, no responde mientras trabaja y la línea no cambia de lugar', async () => {
    let terminar!: () => void;
    const subido = carritoCon({ lineas: [
      { productoId: null, kitId: 7, nombre: 'KIT Sony FX3', cantidad: 1 }, // la base la devuelve primero
      { productoId: 2, kitId: null, nombre: 'Tascam DR-40', cantidad: 3 },
    ] });
    vi.mocked(carrito.cambiarCantidad).mockReturnValue(new Promise((r) => { terminar = () => r(resp(subido)); }));
    const usuario = userEvent.setup();
    abrir();
    const mas = await screen.findByRole('button', { name: 'Agregar una unidad de Tascam DR-40' });
    mas.focus();
    await usuario.keyboard('{Enter}');
    expect(mas).toHaveAttribute('aria-disabled', 'true');
    expect(mas).toHaveFocus();
    await usuario.keyboard('{Enter}');
    expect(carrito.cambiarCantidad).toHaveBeenCalledTimes(1);
    await act(async () => terminar());
    await waitFor(() => expect(screen.getByRole('group', { name: 'Cantidad de Tascam DR-40' })).toHaveTextContent('3'));
    expect(mas).toHaveFocus();
    expect(mas).not.toHaveAttribute('aria-disabled');
    const nombres = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(nombres).toEqual(['Tascam DR-40', 'KIT Sony FX3']);
  });

  it('tras «Quitar», el foco va al título de la lista', async () => {
    vi.mocked(carrito.quitarDelCarrito).mockResolvedValue(resp(carritoCon({ lineas: [carritoCon().lineas[1]!] })));
    const usuario = userEvent.setup();
    abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Quitar Tascam DR-40 del carrito' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Equipos en tu carrito' })).toHaveFocus());
  });

  it('un error de la ventana lleva el foco al primer campo', async () => {
    const usuario = userEvent.setup();
    abrir();
    await screen.findByLabelText('Retiro: fecha');
    await elegirVentana(usuario, { fi: '2099-01-10', hi: '12:00', ff: '2099-01-10', hf: '10:00' });
    await waitFor(() => expect(screen.getByLabelText('Retiro: fecha')).toHaveFocus());
  });

  it('si el carrito cambió en otra pestaña, no envía y muestra lo nuevo', async () => {
    const otra = carritoCon({ ...CON_VENTANA, lineas: [...carritoCon().lineas, { productoId: 9, kitId: null, nombre: 'Micrófono Rode', cantidad: 1 }] });
    vi.mocked(carrito.obtenerCarrito)
      .mockResolvedValueOnce(resp(carritoCon(CON_VENTANA)))
      .mockResolvedValue(resp(otra));
    const usuario = userEvent.setup();
    abrir();
    const enviar = await screen.findByRole('button', { name: 'Enviar solicitud' });
    await waitFor(() => expect(enviar).toBeEnabled());
    await usuario.type(screen.getByLabelText('Propósito de uso'), 'Doc');
    await usuario.click(enviar);
    expect(await screen.findByRole('alert')).toHaveTextContent('Tu carrito cambió en otra pestaña o ventana.');
    expect(screen.getByRole('heading', { level: 3, name: 'Micrófono Rode' })).toBeInTheDocument();
    expect(carrito.enviarSolicitud).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Propósito de uso')).toHaveValue('Doc');
  });
});

describe('/mis-solicitudes', () => {
  it('lista estado, ventana, ítems y motivo de rechazo', async () => {
    vi.mocked(solicitudes.listarMisSolicitudes).mockResolvedValue([
      { id: 42, estado: 'pendiente', ...CON_VENTANA, proposito: 'Documental', motivoRechazo: null,
        creadaEn: '2098-12-01T15:00:00Z', items: [{ productoId: 2, nombre: 'Tascam DR-40', cantidad: 2 }] },
      { id: 41, estado: 'rechazada', ...CON_VENTANA, proposito: null, motivoRechazo: 'Una unidad está en mantenimiento',
        creadaEn: '2098-11-01T15:00:00Z', items: [{ productoId: 1, nombre: 'Sony FX3', cantidad: 1 }] },
    ]);
    abrir('/mis-solicitudes');
    const primera = (await screen.findByRole('heading', { name: 'Solicitud #42' })).closest('article') as HTMLElement;
    expect(within(primera).getByText('Pendiente de aprobación')).toBeInTheDocument();
    expect(within(primera).getByText(/Retiro: .* · 10:00/)).toBeInTheDocument();
    expect(within(primera).getByText('Tascam DR-40 · 2 unidades')).toBeInTheDocument();
    const segunda = screen.getByRole('heading', { name: 'Solicitud #41' }).closest('article') as HTMLElement;
    expect(within(segunda).getByText('Rechazada')).toBeInTheDocument();
    expect(within(segunda).getByText(/Una unidad está en mantenimiento/)).toBeInTheDocument();
    expect(document.title).toBe('Mis solicitudes · Bodega COCOA');
  });

  it('CA-7.2: cada solicitud dice cuándo se envió, en hora de Ecuador y 24 h, además de la ventana', async () => {
    vi.mocked(solicitudes.listarMisSolicitudes).mockResolvedValue([
      { id: 43, estado: 'en_prestamo', ...CON_VENTANA, proposito: null, motivoRechazo: null,
        creadaEn: '2026-12-12T19:35:00Z', items: [{ productoId: 2, nombre: 'Tascam DR-40', cantidad: 1 }] },
    ]);
    abrir('/mis-solicitudes');
    const tarjeta = (await screen.findByRole('heading', { name: 'Solicitud #43' })).closest('article') as HTMLElement;
    const enviada = within(tarjeta).getByText(/^Enviada el/);
    expect(enviada).toHaveTextContent('Enviada el 12 dic 2026, 14:35');
    expect(enviada.querySelector('time')).toHaveAttribute('dateTime', '2026-12-12T19:35:00Z');
    expect(within(tarjeta).getByText(/Retiro: .* · 10:00/)).toBeInTheDocument();
    expect(within(tarjeta).getByText(/Devolución: .* · 12:00/)).toBeInTheDocument();
    expect(within(tarjeta).getByText('En préstamo')).toBeInTheDocument();
    expect(tarjeta).not.toHaveTextContent('en_prestamo');
  });

  it('vacío y error recuperable', async () => {
    vi.mocked(solicitudes.listarMisSolicitudes)
      .mockRejectedValueOnce(new solicitudes.ErrorSolicitudes('No pudimos cargar tus solicitudes. Revisa tu conexión e inténtalo de nuevo.'))
      .mockResolvedValueOnce([]);
    const usuario = userEvent.setup();
    abrir('/mis-solicitudes');
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar tus solicitudes.');
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { name: 'Todavía no tienes solicitudes.' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Explorar catálogo' })).toHaveAttribute('href', '/catalogo');
  });
});
