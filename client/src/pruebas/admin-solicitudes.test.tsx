// Pestaña «Solicitudes» de /admin (CA-4.1 a CA-4.5, CA-4.7) con la API simulada.
// Se monta sola, sin props, como la importará la página de administración.
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as cuenta from '../api/cuenta';
import type { Perfil } from '../api/cuenta';
import * as api from '../api/solicitudes';
import type { SolicitudAdmin } from '../api/solicitudes';
import { ProveedorSesion } from '../estado/Sesion';
import { PestanaSolicitudes } from '../paginas/admin/PestanaSolicitudes';

// La barra cuenta el carrito (CA-7.1): sin salir a la red.
vi.mock('../api/carrito', async (original) => {
  const real = await original<typeof import('../api/carrito')>();
  return { ...real, contarCarrito: vi.fn(async () => null) };
});
vi.mock('../api/solicitudes', async (original) => {
  const real = await original<typeof import('../api/solicitudes')>();
  return { ...real, listarSolicitudesAdmin: vi.fn(), aprobarSolicitud: vi.fn(), rechazarSolicitud: vi.fn() };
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

beforeEach(() => {
  vi.mocked(cuenta.obtenerMiPerfil).mockResolvedValue(perfil());
  vi.mocked(api.listarSolicitudesAdmin).mockReset().mockResolvedValue([RECHAZADA, solicitud()]);
  vi.mocked(api.aprobarSolicitud).mockReset();
  vi.mocked(api.rechazarSolicitud).mockReset();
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

  it('CA-4.4: no hay campos para editar ítems ni fechas; solo «Aprobar» y «Rechazar»', async () => {
    montar();
    const t = await tarjeta(42);
    expect(within(t).queryAllByRole('textbox')).toHaveLength(0);
    expect(within(t).queryAllByRole('spinbutton')).toHaveLength(0);
    expect(within(t).queryAllByRole('combobox')).toHaveLength(0);
    expect(within(t).getAllByRole('button').map((b) => b.textContent)).toEqual(['Aprobar', 'Rechazar']);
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
    expect(within(aprobada).queryByRole('button')).toBeNull();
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
