// Pestaña «Solicitudes» de /admin (CA-4.1 a CA-4.5, CA-4.7, CA-9.1 a CA-9.4) con la API simulada.
// Se monta sola, sin props, como la importará la página de administración.
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as carrito from '../api/carrito';
import * as catalogo from '../api/catalogo';
import type { Producto } from '../api/catalogo';
import * as cuenta from '../api/cuenta';
import type { Perfil } from '../api/cuenta';
import * as api from '../api/solicitudes';
import type { SolicitudAdmin } from '../api/solicitudes';
import { ProveedorSesion } from '../estado/Sesion';
import { PestanaSolicitudes } from '../paginas/admin/PestanaSolicitudes';

// La barra cuenta el carrito (CA-7.1): sin salir a la red.
vi.mock('../api/carrito', async (original) => {
  const real = await original<typeof import('../api/carrito')>();
  return {
    ...real,
    contarCarrito: vi.fn(async () => null),
    leerHorario: vi.fn(),
  };
});
vi.mock('../api/catalogo', async (original) => {
  const real = await original<typeof import('../api/catalogo')>();
  return { ...real, listarProductos: vi.fn() };
});
vi.mock('../api/solicitudes', async (original) => {
  const real = await original<typeof import('../api/solicitudes')>();
  return {
    ...real, listarSolicitudesAdmin: vi.fn(), aprobarSolicitud: vi.fn(), rechazarSolicitud: vi.fn(), editarSolicitud: vi.fn(),
  };
});
vi.mock('../api/cuenta', async (original) => {
  const real = await original<typeof import('../api/cuenta')>();
  return {
    ...real,
    obtenerSesion: vi.fn(async () => ({ id: 'a1', correo: 'admin@usfq.edu.ec' })),
    escucharSesion: vi.fn(() => () => {}),
    obtenerMiPerfil: vi.fn(),
    salir: vi.fn(async () => true),
  };
});

const perfil = (cambios: Partial<Perfil> = {}): Perfil => ({
  id: 'a1', correo: 'admin@usfq.edu.ec', nombre: 'Admin COCOA', carrera: null,
  tipo: 'administrador', estado: 'habilitado', motivoRechazo: null, ...cambios,
});
// 10:00–12:00 del 10 de enero de 2099, hora de Ecuador.
const solicitud = (cambios: Partial<SolicitudAdmin> = {}): SolicitudAdmin => ({
  id: 42, estado: 'pendiente', solicitante: 'Ana Pérez', correo: 'ana@estud.usfq.edu.ec',
  inicio: '2099-01-10T15:00:00Z', fin: '2099-01-10T17:00:00Z', proposito: 'Documental de clase',
  motivoRechazo: null, creadaEn: '2098-12-01T15:00:00Z', resueltaEn: null,
  items: [{ productoId: 2, nombre: 'Tascam DR-40', cantidad: 2 }, { productoId: 3, nombre: 'Trípode', cantidad: 1 }],
  ...cambios,
});
const RECHAZADA = solicitud({ id: 41, estado: 'rechazada', motivoRechazo: 'Una unidad está en mantenimiento' });
const producto = (id: number, nombre: string): Producto => ({
  id, nombre, slug: `p-${id}`, categoria: 'Audio', marca: null, imagenUrl: null, unidades: 3,
});
const HORARIO = { intervalo: 30, retiroDesde: '08:30', retiroHasta: '17:00', devolucionDesde: null, devolucionHasta: null };
// Horario de atención (15 dic 2026), escrito a mano a propósito: no se importa de utils/horario.
const HORAS_NUEVAS = ['10:00', '10:30', '11:00', '11:30', '12:00', '12:30', '13:00',
  '14:30', '15:00', '15:30', '16:00', '16:30', '17:00'];

beforeEach(() => {
  vi.mocked(cuenta.obtenerMiPerfil).mockResolvedValue(perfil());
  vi.mocked(api.listarSolicitudesAdmin).mockReset().mockResolvedValue([RECHAZADA, solicitud()]);
  vi.mocked(api.aprobarSolicitud).mockReset();
  vi.mocked(api.rechazarSolicitud).mockReset();
  vi.mocked(api.editarSolicitud).mockReset();
  vi.mocked(carrito.leerHorario).mockReset().mockResolvedValue(HORARIO);
  vi.mocked(catalogo.listarProductos).mockReset().mockResolvedValue([
    producto(2, 'Tascam DR-40'), producto(3, 'Trípode'), producto(7, 'Micrófono Rode NTG'), producto(8, 'Grabadora Zoom H6'),
  ]);
});

function montar() {
  render(<MemoryRouter><ProveedorSesion><PestanaSolicitudes /></ProveedorSesion></MemoryRouter>);
}
const tarjeta = async (id: number) =>
  (await screen.findByRole('heading', { level: 3, name: `Solicitud #${id}` })).closest('article') as HTMLElement;

describe('CA-4.1 · lista y estados de la pestaña', () => {
  it('muestra solicitante, ventana, ítems y estado; por defecto solo pendientes', async () => {
    montar();
    const t = await tarjeta(42);
    expect(within(t).getByText(/Ana Pérez · ana@estud\.usfq\.edu\.ec/)).toBeInTheDocument();
    expect(within(t).getByText(/Retiro: .* · 10:00/)).toBeInTheDocument();
    expect(within(t).getByText(/Devolución: .* · 12:00/)).toBeInTheDocument();
    expect(within(t).getByText('Tascam DR-40 · 2 unidades')).toBeInTheDocument();
    expect(within(t).getByText('Trípode · 1 unidad')).toBeInTheDocument();
    expect(within(t).getByText('Pendiente de aprobación')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Solicitud #41' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Pendientes (1)' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('«Todas» muestra también las resueltas, en solo lectura y con su motivo', async () => {
    const usuario = userEvent.setup();
    montar();
    await tarjeta(42);
    await usuario.click(screen.getByRole('button', { name: 'Todas (2)' }));
    const t = await tarjeta(41);
    expect(within(t).getByText('Rechazada')).toBeInTheDocument();
    expect(within(t).getByText(/Una unidad está en mantenimiento/)).toBeInTheDocument();
    expect(within(t).queryByRole('button')).toBeNull();
  });

  it('CA-9.1 (reemplaza CA-4.4): sin abrir «Editar» no hay campos; la pendiente ofrece «Aprobar», «Rechazar» y «Editar»', async () => {
    montar();
    const t = await tarjeta(42);
    expect(within(t).queryAllByRole('textbox')).toHaveLength(0);
    expect(within(t).queryAllByRole('spinbutton')).toHaveLength(0);
    expect(within(t).queryAllByRole('combobox')).toHaveLength(0);
    expect(within(t).getAllByRole('button').map((b) => b.textContent)).toEqual(['Aprobar', 'Rechazar', 'Editar']);
  });

  it('cargando, vacío y error con «Reintentar»', async () => {
    let fallar!: (e: Error) => void;
    vi.mocked(api.listarSolicitudesAdmin)
      .mockReturnValueOnce(new Promise((_, r) => { fallar = r; }))
      .mockResolvedValueOnce([]);
    const usuario = userEvent.setup();
    montar();
    expect(await screen.findByText('Cargando solicitudes…')).toBeInTheDocument();
    await act(async () => fallar(new api.ErrorSolicitudes('No pudimos cargar las solicitudes. Revisa tu conexión e inténtalo de nuevo.')));
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar las solicitudes.');
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { name: 'No hay solicitudes pendientes.' })).toBeInTheDocument();
  });

  it('quien no es administrador ve un aviso y no se llama a la base', async () => {
    vi.mocked(cuenta.obtenerMiPerfil).mockResolvedValue(perfil({ tipo: 'estudiante' }));
    montar();
    expect(await screen.findByRole('heading', { name: 'Esta sección es solo para el personal de COCOA.' })).toBeInTheDocument();
    expect(api.listarSolicitudesAdmin).not.toHaveBeenCalled();
  });
});

describe('CA-4.2 · aprobar con confirmación', () => {
  it('pide confirmación, aprueba una sola vez aunque se pulse dos veces y refresca la lista', async () => {
    let terminar!: () => void;
    vi.mocked(api.aprobarSolicitud).mockReturnValue(new Promise((r) => { terminar = () => r({ tipo: 'aprobada' }); }));
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(42);
    await usuario.click(within(t).getByRole('button', { name: 'Aprobar' }));
    expect(api.aprobarSolicitud).not.toHaveBeenCalled(); // primero confirma
    expect(within(t).getByText('¿Aprobar la solicitud #42 completa?')).toHaveFocus();

    await usuario.dblClick(within(t).getByRole('button', { name: 'Sí, aprobar' }));
    const aprobando = within(t).getByRole('button', { name: 'Aprobando…' });
    expect(aprobando).toBeDisabled();
    expect(within(t).getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    expect(api.aprobarSolicitud).toHaveBeenCalledTimes(1);
    expect(api.aprobarSolicitud).toHaveBeenCalledWith(42);

    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValue([RECHAZADA, solicitud({ estado: 'aprobada' })]);
    await act(async () => terminar());
    const resultado = (await screen.findByText('Solicitud #42 aprobada.')).closest('[role]')!;
    expect(resultado).toHaveAttribute('role', 'status');
    await waitFor(() => expect(resultado).toHaveFocus());
    await waitFor(() => expect(screen.queryByRole('heading', { level: 3, name: 'Solicitud #42' })).toBeNull());
    expect(api.listarSolicitudesAdmin).toHaveBeenCalledTimes(2);
  });

  it('«Cancelar» y Esc cierran sin aprobar y devuelven el foco al botón', async () => {
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(42);
    await usuario.click(within(t).getByRole('button', { name: 'Aprobar' }));
    await usuario.click(within(t).getByRole('button', { name: 'Cancelar' }));
    expect(within(t).getByRole('button', { name: 'Aprobar' })).toHaveFocus();
    await usuario.click(within(t).getByRole('button', { name: 'Aprobar' }));
    await usuario.keyboard('{Escape}');
    expect(within(t).getByRole('button', { name: 'Aprobar' })).toHaveFocus();
    expect(api.aprobarSolicitud).not.toHaveBeenCalled();
  });

  it('CA-4.5: si su inicio ya pasó, muestra que venció (no un error) y refresca la lista', async () => {
    vi.mocked(api.aprobarSolicitud).mockResolvedValue({ tipo: 'vencida' });
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(42);
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValue([RECHAZADA, solicitud({ estado: 'vencida' })]);
    await usuario.click(within(t).getByRole('button', { name: 'Aprobar' }));
    await usuario.click(within(t).getByRole('button', { name: 'Sí, aprobar' }));
    const aviso = (await screen.findByText('Esta solicitud venció porque su fecha de inicio ya pasó.')).closest('[role]')!;
    expect(aviso).toHaveAttribute('role', 'status');
    expect(aviso).toHaveTextContent('Solicitud #42');
    await waitFor(() => expect(api.listarSolicitudesAdmin).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('heading', { name: 'No hay solicitudes pendientes.' })).toBeInTheDocument();
  });

  it('CA-4.7: la unidad ya no disponible se muestra en español y se puede rechazar después', async () => {
    const texto = 'No se puede aprobar: «Tascam DR-40» ya no está disponible (mantenimiento o baja). Rechaza la solicitud con un motivo.';
    vi.mocked(api.aprobarSolicitud).mockRejectedValue(new api.ErrorSolicitudes(texto));
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(42);
    await usuario.click(within(t).getByRole('button', { name: 'Aprobar' }));
    await usuario.click(within(t).getByRole('button', { name: 'Sí, aprobar' }));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent(texto);
    expect(alerta).toHaveFocus();
    await waitFor(() => expect(api.listarSolicitudesAdmin).toHaveBeenCalledTimes(2));
    expect(within(await tarjeta(42)).getByRole('button', { name: 'Rechazar' })).toBeEnabled();
  });

  it('un error genérico (red) también llega en español', async () => {
    vi.mocked(api.aprobarSolicitud).mockRejectedValue(new Error('TypeError: Failed to fetch'));
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(42);
    await usuario.click(within(t).getByRole('button', { name: 'Aprobar' }));
    await usuario.click(within(t).getByRole('button', { name: 'Sí, aprobar' }));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('No pudimos completar esta acción. Revisa tu conexión e inténtalo de nuevo.');
    expect(alerta).not.toHaveTextContent(/TypeError|fetch/);
  });
});

describe('CA-4.3 · rechazar con motivo obligatorio', () => {
  it('el motivo debe tener al menos 5 caracteres: no se llama a la base', async () => {
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(42);
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar' }));
    const campo = within(t).getByLabelText('Motivo del rechazo');
    expect(campo).toHaveFocus();
    await usuario.type(campo, '  no  ');
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar rechazo' }));
    expect(within(t).getByRole('alert')).toHaveTextContent('Escribe un motivo de al menos 5 caracteres.');
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(campo).toHaveFocus();
    expect(api.rechazarSolicitud).not.toHaveBeenCalled();
  });

  it('con motivo válido rechaza la solicitud completa y refresca la lista', async () => {
    vi.mocked(api.rechazarSolicitud).mockResolvedValue(undefined);
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(42);
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValue([RECHAZADA, solicitud({ estado: 'rechazada' })]);
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar' }));
    await usuario.type(within(t).getByLabelText('Motivo del rechazo'), 'Una unidad está en mantenimiento');
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar rechazo' }));
    expect(api.rechazarSolicitud).toHaveBeenCalledWith(42, 'Una unidad está en mantenimiento');
    expect(await screen.findByText('Solicitud #42 rechazada. Sus unidades quedan libres.')).toBeInTheDocument();
    await waitFor(() => expect(api.listarSolicitudesAdmin).toHaveBeenCalledTimes(2));
  });

  it('mientras rechaza, el botón queda bloqueado y las demás tarjetas no aceptan acciones', async () => {
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValue([solicitud(), solicitud({ id: 43 })]);
    vi.mocked(api.rechazarSolicitud).mockReturnValue(new Promise(() => {}));
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(42);
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar' }));
    await usuario.type(within(t).getByLabelText('Motivo del rechazo'), 'Fechas no disponibles');
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar rechazo' }));
    expect(within(t).getByRole('button', { name: 'Rechazando…' })).toBeDisabled();
    const otra = await tarjeta(43);
    expect(within(otra).getByRole('button', { name: 'Aprobar' })).toBeDisabled();
    expect(within(otra).getByRole('button', { name: 'Rechazar' })).toBeDisabled();
    expect(api.rechazarSolicitud).toHaveBeenCalledTimes(1);
  });
});

describe('hallazgos de la revisión: recarga, errores del rechazo y foco', () => {
  it('tras aprobar, la tarjeta deja de ofrecer acciones aunque la recarga tarde', async () => {
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValueOnce([solicitud(), solicitud({ id: 43 })]);
    vi.mocked(api.aprobarSolicitud).mockResolvedValue({ tipo: 'aprobada' });
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(42);
    await usuario.click(screen.getByRole('button', { name: /^Todas/ }));
    vi.mocked(api.listarSolicitudesAdmin).mockReturnValue(new Promise(() => {})); // la recarga no termina
    await usuario.click(within(t).getByRole('button', { name: 'Aprobar' }));
    await usuario.click(within(t).getByRole('button', { name: 'Sí, aprobar' }));
    expect(await screen.findByText('Solicitud #42 aprobada.')).toBeInTheDocument();
    const aprobada = await tarjeta(42);
    expect(within(aprobada).getByText('Aprobada')).toBeInTheDocument();
    // Una aprobada ofrece «Entregar» (CA-10.1) y «Editar» (CA-9.1), bloqueados hasta que llegue la lista.
    expect(within(aprobada).getAllByRole('button').map((b) => b.textContent)).toEqual(['Entregar', 'Editar']);
    expect(within(aprobada).getByRole('button', { name: 'Editar' })).toBeDisabled();
    // Mientras llega la lista, las demás tarjetas siguen bloqueadas.
    expect(within(await tarjeta(43)).getByRole('button', { name: 'Aprobar' })).toBeDisabled();
  });

  it('si la recarga falla tras actuar, se avisa con «Reintentar»', async () => {
    vi.mocked(api.rechazarSolicitud).mockResolvedValue(undefined);
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(42);
    vi.mocked(api.listarSolicitudesAdmin)
      .mockRejectedValueOnce(new api.ErrorSolicitudes('No pudimos cargar las solicitudes. Revisa tu conexión e inténtalo de nuevo.'))
      .mockResolvedValueOnce([RECHAZADA, solicitud({ estado: 'rechazada' })]);
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar' }));
    await usuario.type(within(t).getByLabelText('Motivo del rechazo'), 'Fechas no disponibles');
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar rechazo' }));
    const alerta = await screen.findByText(/No pudimos actualizar la lista\./);
    expect(alerta.closest('[role="alert"]')).not.toBeNull();
    expect(screen.getByText('Solicitud #42 rechazada. Sus unidades quedan libres.')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.queryByText(/No pudimos actualizar la lista\./)).toBeNull());
    expect(api.listarSolicitudesAdmin).toHaveBeenCalledTimes(3);
  });

  it('si la base rechaza el rechazo, el formulario sigue abierto con el motivo escrito', async () => {
    vi.mocked(api.rechazarSolicitud).mockRejectedValue(new api.ErrorSolicitudes('Escribe un motivo de al menos 5 caracteres.'));
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(42);
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar' }));
    await usuario.type(within(t).getByLabelText('Motivo del rechazo'), 'Fechas no disponibles');
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar rechazo' }));
    expect(await screen.findByText('Escribe un motivo de al menos 5 caracteres.')).toBeInTheDocument();
    await waitFor(() => expect(within(t).getByRole('button', { name: 'Confirmar rechazo' })).toBeEnabled());
    expect(within(t).getByLabelText('Motivo del rechazo')).toHaveValue('Fechas no disponibles');
  });

  it('el motivo cuenta caracteres reales: tres emojis no alcanzan', async () => {
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(42);
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar' }));
    await usuario.type(within(t).getByLabelText('Motivo del rechazo'), '😀😀😀');
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar rechazo' }));
    expect(within(t).getByRole('alert')).toHaveTextContent('Escribe un motivo de al menos 5 caracteres.');
    expect(api.rechazarSolicitud).not.toHaveBeenCalled();
  });

  it('CA-8.6: «No va» (4 visibles) o caracteres invisibles no alcanzan; el error queda junto al campo', async () => {
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(42);
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar' }));
    const campo = within(t).getByLabelText('Motivo del rechazo');
    await usuario.type(campo, 'No va');
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar rechazo' }));
    expect(within(t).getByRole('alert')).toHaveTextContent('Escribe un motivo de al menos 5 caracteres.');
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(campo).toHaveFocus();
    await usuario.clear(campo);
    await usuario.type(campo, 'ab\u200b\u200bcd');
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar rechazo' }));
    expect(within(t).getByRole('alert')).toHaveTextContent('Escribe un motivo de al menos 5 caracteres.');
    expect(api.rechazarSolicitud).not.toHaveBeenCalled();
  });

  it('en el rechazo, Esc y «Cancelar» cierran, limpian el motivo y devuelven el foco a «Rechazar»', async () => {
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(42);
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar' }));
    await usuario.type(within(t).getByLabelText('Motivo del rechazo'), 'Borrador');
    await usuario.keyboard('{Escape}');
    expect(within(t).getByRole('button', { name: 'Rechazar' })).toHaveFocus();
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar' }));
    expect(within(t).getByLabelText('Motivo del rechazo')).toHaveValue('');
    await usuario.click(within(t).getByRole('button', { name: 'Cancelar' }));
    expect(within(t).getByRole('button', { name: 'Rechazar' })).toHaveFocus();
    expect(api.rechazarSolicitud).not.toHaveBeenCalled();
  });

  it('CA-4.7 completo: falla la aprobación y luego se rechaza con motivo', async () => {
    vi.mocked(api.aprobarSolicitud).mockRejectedValue(new api.ErrorSolicitudes(
      'No se puede aprobar: «Tascam DR-40» ya no está disponible (mantenimiento o baja). Rechaza la solicitud con un motivo.'));
    vi.mocked(api.rechazarSolicitud).mockResolvedValue(undefined);
    const usuario = userEvent.setup();
    montar();
    let t = await tarjeta(42);
    await usuario.click(within(t).getByRole('button', { name: 'Aprobar' }));
    await usuario.click(within(t).getByRole('button', { name: 'Sí, aprobar' }));
    await screen.findByRole('alert');
    await waitFor(() => expect(api.listarSolicitudesAdmin).toHaveBeenCalledTimes(2));
    t = await tarjeta(42);
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar' }));
    await usuario.type(within(t).getByLabelText('Motivo del rechazo'), 'La grabadora está en mantenimiento');
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar rechazo' }));
    expect(api.rechazarSolicitud).toHaveBeenCalledWith(42, 'La grabadora está en mantenimiento');
    expect(await screen.findByText('Solicitud #42 rechazada. Sus unidades quedan libres.')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// CA-9.1 a CA-9.4 · editar fechas e ítems (RC2-01)
// ---------------------------------------------------------------------------
async function abrirEditor(usuario: ReturnType<typeof userEvent.setup>, id = 42) {
  const t = await tarjeta(id);
  await usuario.click(within(t).getByRole('button', { name: 'Editar' }));
  const form = await within(t).findByRole('form', { name: `Editar la solicitud #${id}` });
  return { t, form };
}
const linea = (form: HTMLElement, nombre: string) =>
  within(within(form).getByRole('list', { name: /en edición/ })).getByText(nombre).closest('li') as HTMLElement;

describe('CA-9.1 · editar en la misma tarjeta', () => {
  it('abre el formulario dentro de la tarjeta (sin modal) con las fechas y equipos actuales', async () => {
    const usuario = userEvent.setup();
    montar();
    const { t, form } = await abrirEditor(usuario);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(t).toContainElement(form);
    expect(within(form).getByRole('heading', { name: 'Editar la solicitud #42' })).toHaveFocus();
    expect(within(form).getByLabelText('Retiro: fecha')).toHaveValue('2099-01-10');
    expect(within(form).getByLabelText('Retiro: hora')).toHaveValue('10:00');
    expect(within(form).getByLabelText('Devolución: fecha')).toHaveValue('2099-01-10');
    expect(within(form).getByLabelText('Devolución: hora')).toHaveValue('12:00');
    expect(within(linea(form, 'Tascam DR-40')).getByText('2')).toBeInTheDocument();
    expect(within(linea(form, 'Trípode')).getByText('1')).toBeInTheDocument();
    // Mientras está abierto no se ofrecen «Aprobar» ni «Rechazar».
    expect(within(t).queryByRole('button', { name: 'Aprobar' })).toBeNull();
  });

  it('+, −, «Quitar» y el buscador cambian la lista; «Guardar cambios» envía todo y muestra «Solicitud actualizada.»', async () => {
    let terminar!: () => void;
    vi.mocked(api.editarSolicitud).mockReturnValue(new Promise((r) => {
      terminar = () => r({
        estado: 'pendiente', inicio: '2099-01-11T19:00:00Z', fin: '2099-01-11T21:30:00Z',
        items: [{ productoId: 2, nombre: 'Tascam DR-40', cantidad: 3 }, { productoId: 7, nombre: 'Micrófono Rode NTG', cantidad: 1 }],
      });
    }));
    const usuario = userEvent.setup();
    montar();
    const { t, form } = await abrirEditor(usuario);

    await usuario.clear(within(form).getByLabelText('Retiro: fecha'));
    await usuario.type(within(form).getByLabelText('Retiro: fecha'), '2099-01-11');
    await usuario.selectOptions(within(form).getByLabelText('Retiro: hora'), '14:30');
    await usuario.clear(within(form).getByLabelText('Devolución: fecha'));
    await usuario.type(within(form).getByLabelText('Devolución: fecha'), '2099-01-11');
    await usuario.selectOptions(within(form).getByLabelText('Devolución: hora'), '16:30');

    await usuario.click(within(form).getByRole('button', { name: 'Agregar una unidad de Tascam DR-40' }));
    expect(within(linea(form, 'Tascam DR-40')).getByText('3')).toBeInTheDocument();
    // «−» no baja de 1.
    const menos = within(linea(form, 'Trípode')).getByRole('button', { name: 'Quitar una unidad de Trípode' });
    expect(menos).toHaveAttribute('aria-disabled', 'true');
    await usuario.click(within(form).getByRole('button', { name: 'Quitar Trípode de la solicitud' }));
    expect(within(form).queryByText('Trípode')).toBeNull();

    // Buscador: ignora tildes y mayúsculas; no ofrece lo que ya está en la lista.
    await usuario.type(within(form).getByLabelText('Agregar un equipo'), 'MICROFONO');
    await usuario.click(within(form).getByRole('button', { name: 'Agregar Micrófono Rode NTG' }));
    expect(linea(form, 'Micrófono Rode NTG')).toBeInTheDocument();
    await usuario.type(within(form).getByLabelText('Agregar un equipo'), 'tascam');
    expect(within(form).getByText(/No encontramos equipos con ese nombre/)).toBeInTheDocument();

    await usuario.type(within(form).getByLabelText('Motivo del cambio (opcional)'), 'Pedido del docente');
    await usuario.dblClick(within(form).getByRole('button', { name: 'Guardar cambios' }));
    expect(api.editarSolicitud).toHaveBeenCalledTimes(1);
    expect(api.editarSolicitud).toHaveBeenCalledWith(42, {
      inicio: '2099-01-11T14:30:00-05:00', fin: '2099-01-11T16:30:00-05:00', motivo: 'Pedido del docente',
      items: [{ productoId: 2, cantidad: 3 }, { productoId: 7, cantidad: 1 }],
    });
    // Mientras espera: botones deshabilitados.
    expect(within(form).getByRole('button', { name: 'Guardando…' })).toBeDisabled();
    expect(within(form).getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    expect(within(linea(form, 'Tascam DR-40')).getByRole('button', { name: 'Agregar una unidad de Tascam DR-40' }))
      .toHaveAttribute('aria-disabled', 'true');

    vi.mocked(api.listarSolicitudesAdmin).mockReturnValue(new Promise(() => {})); // la recarga no termina
    await act(async () => terminar());
    const aviso = (await screen.findByText('Solicitud actualizada.')).closest('[role]')!;
    expect(aviso).toHaveAttribute('role', 'status');
    await waitFor(() => expect(aviso).toHaveFocus());
    // La tarjeta refleja los cambios aunque la recarga no haya llegado.
    expect(within(t).queryByRole('form')).toBeNull();
    expect(within(t).getByText(/Retiro: .* · 14:00/)).toBeInTheDocument();
    expect(within(t).getByText(/Devolución: .* · 16:30/)).toBeInTheDocument();
    expect(within(t).getByText('Tascam DR-40 · 3 unidades')).toBeInTheDocument();
    expect(within(t).getByText('Micrófono Rode NTG · 1 unidad')).toBeInTheDocument();
    expect(within(t).queryByText(/Trípode/)).toBeNull();
  });

  it('una aprobada también se edita y sigue «Aprobada»', async () => {
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValue([solicitud({ estado: 'aprobada' })]);
    vi.mocked(api.editarSolicitud).mockResolvedValue({
      estado: 'aprobada', inicio: '2099-01-10T15:00:00Z', fin: '2099-01-10T17:00:00Z',
      items: [{ productoId: 2, nombre: 'Tascam DR-40', cantidad: 1 }, { productoId: 3, nombre: 'Trípode', cantidad: 1 }],
    });
    const usuario = userEvent.setup();
    montar();
    await usuario.click(await screen.findByRole('button', { name: /^Todas/ }));
    const t = await tarjeta(42);
    expect(within(t).getAllByRole('button').map((b) => b.textContent)).toEqual(['Entregar', 'Editar']); // CA-10.1: una aprobada se entrega
    const { form } = await abrirEditor(usuario);
    await usuario.click(within(form).getByRole('button', { name: 'Quitar una unidad de Tascam DR-40' }));
    await usuario.click(within(form).getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Solicitud actualizada.')).toBeInTheDocument();
    expect(within(await tarjeta(42)).getByText('Aprobada')).toBeInTheDocument();
  });

  it('rechazada, vencida u otro estado no ofrecen «Editar»', async () => {
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValue([
      RECHAZADA, solicitud({ id: 44, estado: 'vencida' }), solicitud({ id: 45, estado: 'en_prestamo' }),
    ]);
    const usuario = userEvent.setup();
    montar();
    await usuario.click(await screen.findByRole('button', { name: /^Todas/ }));
    for (const id of [41, 44, 45]) expect(within(await tarjeta(id)).queryByRole('button', { name: 'Editar' })).toBeNull();
  });

  it('«Cancelar» y Esc cierran sin guardar y devuelven el foco a «Editar»', async () => {
    const usuario = userEvent.setup();
    montar();
    const { t, form } = await abrirEditor(usuario);
    await usuario.click(within(form).getByRole('button', { name: 'Agregar una unidad de Tascam DR-40' }));
    await usuario.click(within(form).getByRole('button', { name: 'Cancelar' }));
    expect(within(t).queryByRole('form')).toBeNull();
    expect(within(t).getByRole('button', { name: 'Editar' })).toHaveFocus();
    expect(within(t).getByText('Tascam DR-40 · 2 unidades')).toBeInTheDocument();
    await usuario.click(within(t).getByRole('button', { name: 'Editar' }));
    await within(t).findByRole('form');
    await usuario.keyboard('{Escape}');
    expect(within(t).queryByRole('form')).toBeNull();
    expect(within(t).getByRole('button', { name: 'Editar' })).toHaveFocus();
    expect(api.editarSolicitud).not.toHaveBeenCalled();
  });

  it('las horas ofrecidas son solo las del horario de atención (10:00–13:00 y 14:30–17:00)', async () => {
    const usuario = userEvent.setup();
    montar();
    const { form } = await abrirEditor(usuario);
    const opciones = (etiqueta: string) =>
      within(within(form).getByLabelText(etiqueta)).getAllByRole('option').map((o) => o.textContent);
    expect(opciones('Retiro: hora')).toEqual(['Elige la hora', ...HORAS_NUEVAS]);
    expect(opciones('Devolución: hora')).toEqual(['Elige la hora', ...HORAS_NUEVAS]);
    expect(within(form).getByLabelText('Retiro: hora')).toHaveAccessibleDescription(
      'Hora de Ecuador, formato 24 h. Retiros y devoluciones de 10:00 a 13:00 y de 14:30 a 17:00, cada 30 minutos.');
  });

  it('una solicitud con horas del horario anterior las muestra como opción actual y se guarda sin perderlas', async () => {
    // 08:30–17:30 del 10 de enero de 2099, hora de Ecuador: fuera del horario nuevo.
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValue([solicitud({ inicio: '2099-01-10T13:30:00Z', fin: '2099-01-10T22:30:00Z' })]);
    vi.mocked(api.editarSolicitud).mockReturnValue(new Promise(() => {}));
    const usuario = userEvent.setup();
    montar();
    const { form } = await abrirEditor(usuario);
    const retiro = within(form).getByLabelText('Retiro: hora');
    const devolucion = within(form).getByLabelText('Devolución: hora');
    expect(retiro).toHaveValue('08:30');
    expect(devolucion).toHaveValue('17:30');
    expect(within(retiro).getAllByRole('option').map((o) => o.textContent)).toEqual(['Elige la hora', '08:30', ...HORAS_NUEVAS]);
    expect(within(devolucion).getAllByRole('option').map((o) => o.textContent)).toEqual(['Elige la hora', '17:30', ...HORAS_NUEVAS]);
    await usuario.click(within(form).getByRole('button', { name: 'Agregar una unidad de Trípode' }));
    await usuario.click(within(form).getByRole('button', { name: 'Guardar cambios' }));
    expect(api.editarSolicitud).toHaveBeenCalledWith(42, expect.objectContaining({
      inicio: '2099-01-10T08:30:00-05:00', fin: '2099-01-10T17:30:00-05:00',
    }));
  });
});

describe('CA-9.2 · errores junto al ítem o a las fechas', () => {
  it('si un equipo no cabe, el mensaje aparece junto a ese ítem y el formulario conserva lo escrito', async () => {
    vi.mocked(api.editarSolicitud).mockRejectedValue(new api.ErrorSolicitudes(
      'Ese equipo ya no está disponible en esas fechas. Equipo: Trípode.', 3));
    const usuario = userEvent.setup();
    montar();
    const { t, form } = await abrirEditor(usuario);
    await usuario.click(within(form).getByRole('button', { name: 'Agregar una unidad de Trípode' }));
    await usuario.click(within(form).getByRole('button', { name: 'Guardar cambios' }));
    const error = await within(linea(form, 'Trípode')).findByRole('alert');
    expect(error).toHaveTextContent('Ese equipo ya no está disponible en esas fechas. Equipo: Trípode.');
    await waitFor(() => expect(error).toHaveFocus());
    expect(within(linea(form, 'Tascam DR-40')).queryByRole('alert')).toBeNull();
    expect(within(linea(form, 'Trípode')).getByText('2')).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();
    // Nada cambió en la tarjeta.
    expect(within(t).getByText('Trípode · 1 unidad')).toBeInTheDocument();
    expect(screen.queryByText('Solicitud actualizada.')).toBeNull();
  });

  it('un error de horario aparece bajo las fechas', async () => {
    vi.mocked(api.editarSolicitud).mockRejectedValue(new api.ErrorSolicitudes('Los retiros son de 08:30 a 17:00 (hora de Ecuador).'));
    const usuario = userEvent.setup();
    montar();
    const { form } = await abrirEditor(usuario);
    await usuario.click(within(form).getByRole('button', { name: 'Agregar una unidad de Trípode' }));
    await usuario.click(within(form).getByRole('button', { name: 'Guardar cambios' }));
    const grupo = within(form).getByRole('group', { name: 'Fechas de retiro y devolución' });
    expect(await within(grupo).findByRole('alert')).toHaveTextContent('Los retiros son de 08:30 a 17:00');
    await waitFor(() => expect(within(form).getByLabelText('Retiro: fecha')).toHaveFocus());
  });

  it('valida en el cliente sin llamar a la base: fin antes del inicio y lista vacía', async () => {
    const usuario = userEvent.setup();
    montar();
    const { form } = await abrirEditor(usuario);
    await usuario.selectOptions(within(form).getByLabelText('Devolución: hora'), '10:00'); // igual al inicio
    await usuario.click(within(form).getByRole('button', { name: 'Guardar cambios' }));
    expect(await within(form).findByText('La fecha de fin debe ser posterior a la de inicio.')).toBeInTheDocument();
    await usuario.selectOptions(within(form).getByLabelText('Devolución: hora'), '12:00');
    await usuario.click(within(form).getByRole('button', { name: 'Quitar Tascam DR-40 de la solicitud' }));
    await usuario.click(within(form).getByRole('button', { name: 'Quitar Trípode de la solicitud' }));
    await usuario.click(within(form).getByRole('button', { name: 'Guardar cambios' }));
    expect(await within(form).findByText('Agrega al menos un equipo a la solicitud.')).toBeInTheDocument();
    expect(api.editarSolicitud).not.toHaveBeenCalled();
  });

  it('CA-9.4: si la solicitud ya no se puede editar, se cierra el formulario, se avisa y se recarga', async () => {
    vi.mocked(api.editarSolicitud).mockRejectedValue(new api.ErrorSolicitudes('Esta solicitud ya no se puede editar.'));
    const usuario = userEvent.setup();
    montar();
    const { t, form } = await abrirEditor(usuario);
    vi.mocked(api.listarSolicitudesAdmin).mockClear();
    await usuario.click(within(form).getByRole('button', { name: 'Agregar una unidad de Trípode' }));
    await usuario.click(within(form).getByRole('button', { name: 'Guardar cambios' }));
    const alerta = await screen.findByText('Esta solicitud ya no se puede editar.');
    expect(alerta.closest('[role]')).toHaveAttribute('role', 'alert');
    expect(within(t).queryByRole('form')).toBeNull();
    await waitFor(() => expect(api.listarSolicitudesAdmin).toHaveBeenCalledTimes(1));
  });

  it('si no cargan los horarios o el catálogo, se ofrece «Reintentar»', async () => {
    vi.mocked(carrito.leerHorario).mockRejectedValueOnce(new carrito.ErrorCarrito('No pudimos cargar los horarios. Inténtalo de nuevo.'));
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(42);
    await usuario.click(within(t).getByRole('button', { name: 'Editar' }));
    expect(await within(t).findByRole('alert')).toHaveTextContent('No pudimos cargar los horarios. Inténtalo de nuevo.');
    await usuario.click(within(t).getByRole('button', { name: 'Reintentar' }));
    expect(await within(t).findByRole('form', { name: 'Editar la solicitud #42' })).toBeInTheDocument();
  });

  it('mientras guarda, las demás tarjetas no aceptan acciones', async () => {
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValue([solicitud(), solicitud({ id: 43 })]);
    vi.mocked(api.editarSolicitud).mockReturnValue(new Promise(() => {}));
    const usuario = userEvent.setup();
    montar();
    const { form } = await abrirEditor(usuario);
    await usuario.click(within(form).getByRole('button', { name: 'Agregar una unidad de Trípode' }));
    await usuario.click(within(form).getByRole('button', { name: 'Guardar cambios' }));
    const otra = await tarjeta(43);
    for (const nombre of ['Aprobar', 'Rechazar', 'Editar']) expect(within(otra).getByRole('button', { name: nombre })).toBeDisabled();
  });
});
