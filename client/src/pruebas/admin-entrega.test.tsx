// Pestaña «Solicitudes» de /admin: entrega con checklist y PDF, y devolución (CA-10.1 a
// CA-10.4) con la API simulada. El PDF no se dibuja aquí: se comprueba QUÉ se le pide
// (la función pura se prueba en comprobante-entrega.test.ts).
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as cuenta from '../api/cuenta';
import type { Perfil } from '../api/cuenta';
import * as api from '../api/solicitudes';
import type { SolicitudAdmin } from '../api/solicitudes';
import { ProveedorSesion } from '../estado/Sesion';
import { PestanaSolicitudes } from '../paginas/admin/PestanaSolicitudes';
import type { ComprobanteEntrega } from '../utils/comprobanteEntrega';
import { descargarPdfEntrega } from '../utils/descargarPdfEntrega';

vi.mock('../api/carrito', async (original) => {
  const real = await original<typeof import('../api/carrito')>();
  return { ...real, contarCarrito: vi.fn(async () => null), leerHorario: vi.fn() };
});
vi.mock('../api/solicitudes', async (original) => {
  const real = await original<typeof import('../api/solicitudes')>();
  return {
    ...real, listarSolicitudesAdmin: vi.fn(), entregarSolicitud: vi.fn(), registrarDevolucion: vi.fn(),
    aprobarSolicitud: vi.fn(), rechazarSolicitud: vi.fn(), editarSolicitud: vi.fn(),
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
vi.mock('../utils/descargarPdfEntrega', () => ({ descargarPdfEntrega: vi.fn(async () => {}) }));

const perfil: Perfil = {
  id: 'a1', correo: 'admin@usfq.edu.ec', nombre: 'Admin COCOA', carrera: null,
  tipo: 'administrador', estado: 'habilitado', motivoRechazo: null,
};
// Retiro 10:00–12:00 del 10 de enero de 2099, hora de Ecuador.
const solicitud = (cambios: Partial<SolicitudAdmin> = {}): SolicitudAdmin => ({
  id: 42, estado: 'aprobada', solicitante: 'Ana Pérez', correo: 'ana@estud.usfq.edu.ec',
  inicio: '2099-01-10T15:00:00Z', fin: '2099-01-10T17:00:00Z', proposito: 'Documental de clase',
  motivoRechazo: null, creadaEn: '2098-12-01T15:00:00Z', resueltaEn: '2098-12-02T15:00:00Z',
  items: [{ productoId: 2, nombre: 'Tascam DR-40', cantidad: 2 }, { productoId: 3, nombre: 'Trípode', cantidad: 1 }],
  ...cambios,
});
const ENTREGADA = { entregadaEn: '2099-01-10T15:20:00Z', entregadaPor: 'Admin COCOA' };
const EN_PRESTAMO = solicitud({ estado: 'en_prestamo', ...ENTREGADA });
/** Respuesta de entregarSolicitud: lo que quedó registrado en la base. */
const RESPUESTA_ENTREGA = {
  estado: 'en_prestamo' as const, ...ENTREGADA, inicio: solicitud().inicio, fin: solicitud().fin, items: solicitud().items,
};
const MARCADOS = [{ productoId: 2, cantidad: 2 }, { productoId: 3, cantidad: 1 }];

beforeEach(() => {
  vi.mocked(cuenta.obtenerMiPerfil).mockResolvedValue(perfil);
  vi.mocked(api.listarSolicitudesAdmin).mockReset().mockResolvedValue([solicitud()]);
  vi.mocked(api.entregarSolicitud).mockReset();
  vi.mocked(api.registrarDevolucion).mockReset();
  vi.mocked(descargarPdfEntrega).mockReset().mockResolvedValue(undefined);
});

function montar() {
  render(<MemoryRouter><ProveedorSesion><PestanaSolicitudes /></ProveedorSesion></MemoryRouter>);
}
/** Muestra «Todas» (las aprobadas y en préstamo no están en «Pendientes») y devuelve la tarjeta. */
async function tarjeta(usuario: ReturnType<typeof userEvent.setup>, id = 42) {
  await usuario.click(await screen.findByRole('button', { name: /^Todas/ }));
  return (await screen.findByRole('heading', { level: 3, name: `Solicitud #${id}` })).closest('article') as HTMLElement;
}
const checklist = (t: HTMLElement) => within(t).getByRole('form');

describe('CA-10.1 · «Entregar» abre el checklist en la misma tarjeta', () => {
  it('solo una aprobada ofrece «Entregar»; una pendiente no', async () => {
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValue([solicitud(), solicitud({ id: 43, estado: 'pendiente' })]);
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(usuario);
    expect(within(t).getAllByRole('button').map((b) => b.textContent)).toEqual(['Entregar', 'Editar']);
    const p = (await screen.findByRole('heading', { level: 3, name: 'Solicitud #43' })).closest('article') as HTMLElement;
    expect(within(p).queryByRole('button', { name: 'Entregar' })).toBeNull();
  });

  it('una fila por producto y cantidad, con casilla y etiqueta; sin modal', async () => {
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(usuario);
    await usuario.click(within(t).getByRole('button', { name: 'Entregar' }));
    const f = checklist(t);
    expect(f).toHaveAccessibleName('Entregar la solicitud #42');
    expect(within(f).getByText('Entregar la solicitud #42')).toHaveFocus();
    const casillas = within(f).getAllByRole('checkbox');
    expect(casillas.map((c) => c.closest('label')?.textContent)).toEqual(['Tascam DR-40· 2 unidades', 'Trípode· 1 unidad']);
    expect(within(f).getByRole('checkbox', { name: /Tascam DR-40.*2 unidades/ })).not.toBeChecked();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('CA-10.2 · confirmar solo con todo marcado', () => {
  it('«Confirmar entrega» deshabilitado hasta marcar todos; «Marcar todo» los marca', async () => {
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(usuario);
    await usuario.click(within(t).getByRole('button', { name: 'Entregar' }));
    const f = checklist(t);
    const confirmar = within(f).getByRole('button', { name: 'Confirmar entrega' });
    expect(confirmar).toBeDisabled();
    expect(within(f).getByText(/0 de 2 marcados/)).toBeInTheDocument();

    await usuario.click(within(f).getByRole('checkbox', { name: /Tascam/ }));
    expect(confirmar).toBeDisabled();
    expect(within(f).getByText(/1 de 2 marcados\. Marca todos los equipos para confirmar\./)).toBeInTheDocument();
    // Enter en el formulario tampoco envía con algo sin marcar.
    await usuario.keyboard('{Enter}');
    expect(api.entregarSolicitud).not.toHaveBeenCalled();

    await usuario.click(within(f).getByRole('checkbox', { name: /Tascam/ }));
    await usuario.click(within(f).getByRole('button', { name: 'Marcar todo' }));
    for (const c of within(f).getAllByRole('checkbox')) expect(c).toBeChecked();
    expect(confirmar).toBeEnabled();
    expect(within(f).getByRole('button', { name: 'Marcar todo' })).toBeDisabled();
    // «Marcar todo» se desactiva: el foco pasa a «Confirmar entrega» en vez de perderse.
    expect(confirmar).toHaveFocus();
    expect(within(f).getByText('2 de 2 marcados')).toBeInTheDocument();
  });

  it('entrega una sola vez aunque se pulse dos veces, genera el PDF y la tarjeta queda «En préstamo»', async () => {
    let terminar!: (v: Awaited<ReturnType<typeof api.entregarSolicitud>>) => void;
    vi.mocked(api.entregarSolicitud).mockReturnValue(new Promise((ok) => { terminar = ok; }));
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValueOnce([solicitud()]).mockResolvedValue([EN_PRESTAMO]);
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(usuario);
    await usuario.click(within(t).getByRole('button', { name: 'Entregar' }));
    await usuario.click(within(checklist(t)).getByRole('button', { name: 'Marcar todo' }));
    const confirmar = within(checklist(t)).getByRole('button', { name: 'Confirmar entrega' });
    await usuario.click(confirmar);
    await usuario.click(confirmar);
    // Mientras espera: botón deshabilitado y casillas bloqueadas.
    expect(within(checklist(t)).getByRole('button', { name: /Entregando/ })).toBeDisabled();
    for (const c of within(checklist(t)).getAllByRole('checkbox')) expect(c).toBeDisabled();
    expect(api.entregarSolicitud).toHaveBeenCalledTimes(1);
    expect(api.entregarSolicitud).toHaveBeenCalledWith(42, MARCADOS);

    terminar(RESPUESTA_ENTREGA);
    expect(await screen.findByText(/Solicitud #42 entregada: está «En préstamo»\. Se descargó el comprobante en PDF\./))
      .toBeInTheDocument();
    expect(descargarPdfEntrega).toHaveBeenCalledTimes(1);
    const c = vi.mocked(descargarPdfEntrega).mock.calls[0]![0] as ComprobanteEntrega;
    expect(c.nombreArchivo).toBe('entrega-0042-2099-01-10.pdf');
    expect(Object.fromEntries(c.datos)).toMatchObject({
      Solicitante: 'Ana Pérez', Correo: 'ana@estud.usfq.edu.ec', 'Entregado por': 'Admin COCOA',
    });
    expect(c.filas).toEqual([['Tascam DR-40', '2'], ['Trípode', '1']]);

    const despues = await tarjeta(usuario);
    expect(within(despues).getByText('En préstamo')).toBeInTheDocument();
    expect(within(despues).getByText(/Entregada el 10 ene\.? 2099, 10:20 por Admin COCOA/)).toBeInTheDocument();
    expect(within(despues).getAllByRole('button').map((b) => b.textContent)).toEqual(['Registrar devolución', 'Descargar PDF']);
  });

  it('error de estado: se muestra con el rótulo legible, se cierra el checklist y se recarga la lista', async () => {
    vi.mocked(api.entregarSolicitud).mockRejectedValue(
      new api.ErrorSolicitudes('La solicitud está «En préstamo» y no se puede entregar.'));
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValueOnce([solicitud()]).mockResolvedValue([EN_PRESTAMO]);
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(usuario);
    await usuario.click(within(t).getByRole('button', { name: 'Entregar' }));
    await usuario.click(within(checklist(t)).getByRole('button', { name: 'Marcar todo' }));
    await usuario.click(within(checklist(t)).getByRole('button', { name: 'Confirmar entrega' }));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('La solicitud está «En préstamo» y no se puede entregar.');
    expect(alerta).toHaveFocus();
    await waitFor(() => expect(api.listarSolicitudesAdmin).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('form')).toBeNull();
    expect(descargarPdfEntrega).not.toHaveBeenCalled();
  });

  it('otro error (red): el checklist sigue abierto con lo marcado', async () => {
    vi.mocked(api.entregarSolicitud).mockRejectedValue(
      new api.ErrorSolicitudes('No pudimos completar esta acción. Revisa tu conexión e inténtalo de nuevo.'));
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(usuario);
    await usuario.click(within(t).getByRole('button', { name: 'Entregar' }));
    await usuario.click(within(checklist(t)).getByRole('button', { name: 'Marcar todo' }));
    await usuario.click(within(checklist(t)).getByRole('button', { name: 'Confirmar entrega' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos completar esta acción.');
    await waitFor(() => expect(within(checklist(t)).getByRole('button', { name: 'Confirmar entrega' })).toBeEnabled());
    for (const c of within(checklist(t)).getAllByRole('checkbox')) expect(c).toBeChecked();
  });

  it('si el PDF falla, la entrega ya quedó hecha y se avisa que se puede volver a generar', async () => {
    vi.mocked(api.entregarSolicitud).mockResolvedValue(RESPUESTA_ENTREGA);
    vi.mocked(descargarPdfEntrega).mockRejectedValue(new Error('no cargó jsPDF'));
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValueOnce([solicitud()]).mockResolvedValue([EN_PRESTAMO]);
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(usuario);
    await usuario.click(within(t).getByRole('button', { name: 'Entregar' }));
    await usuario.click(within(checklist(t)).getByRole('button', { name: 'Marcar todo' }));
    await usuario.click(within(checklist(t)).getByRole('button', { name: 'Confirmar entrega' }));
    const aviso = await screen.findByRole('status');
    expect(aviso).toHaveTextContent('Solicitud #42 entregada: está «En préstamo».');
    expect(aviso).toHaveTextContent('No pudimos generar el comprobante en PDF. Usa «Descargar PDF» para intentarlo de nuevo.');
  });

  it('«Cancelar» y Esc cierran sin entregar y devuelven el foco a «Entregar»', async () => {
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(usuario);
    await usuario.click(within(t).getByRole('button', { name: 'Entregar' }));
    await usuario.click(within(checklist(t)).getByRole('button', { name: 'Cancelar' }));
    expect(within(t).getByRole('button', { name: 'Entregar' })).toHaveFocus();
    await usuario.click(within(t).getByRole('button', { name: 'Entregar' }));
    await usuario.keyboard('{Escape}');
    expect(within(t).queryByRole('form')).toBeNull();
    expect(within(t).getByRole('button', { name: 'Entregar' })).toHaveFocus();
    expect(api.entregarSolicitud).not.toHaveBeenCalled();
  });
});

describe('CA-10.3 · «Descargar PDF» vuelve a generar el comprobante', () => {
  it('en préstamo y devuelta, sin llamar a la base', async () => {
    const devuelta = solicitud({
      id: 44, estado: 'devuelta', ...ENTREGADA, recibidaEn: '2099-01-10T17:00:00Z', recibidaPor: 'Otra Admin',
    });
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValue([EN_PRESTAMO, devuelta]);
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(usuario, 42);
    await usuario.click(within(t).getByRole('button', { name: 'Descargar PDF' }));
    await waitFor(() => expect(descargarPdfEntrega).toHaveBeenCalledTimes(1));
    expect((vi.mocked(descargarPdfEntrega).mock.calls[0]![0] as ComprobanteEntrega).nombreArchivo)
      .toBe('entrega-0042-2099-01-10.pdf');

    const d = (await screen.findByRole('heading', { level: 3, name: 'Solicitud #44' })).closest('article') as HTMLElement;
    expect(within(d).getByText('Devuelta')).toBeInTheDocument();
    expect(within(d).getByText(/Devuelta el 10 ene\.? 2099, 12:00 · recibió Otra Admin/)).toBeInTheDocument();
    expect(within(d).getAllByRole('button').map((b) => b.textContent)).toEqual(['Descargar PDF']);
    await usuario.click(within(d).getByRole('button', { name: 'Descargar PDF' }));
    await waitFor(() => expect(descargarPdfEntrega).toHaveBeenCalledTimes(2));
    expect(api.entregarSolicitud).not.toHaveBeenCalled();
  });

  it('una aprobada, pendiente o rechazada no ofrece «Descargar PDF»', async () => {
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValue([
      solicitud(), solicitud({ id: 43, estado: 'pendiente' }), solicitud({ id: 45, estado: 'rechazada', motivoRechazo: 'Sin unidades' }),
    ]);
    const usuario = userEvent.setup();
    montar();
    await tarjeta(usuario);
    expect(screen.queryByRole('button', { name: 'Descargar PDF' })).toBeNull();
  });

  it('si el PDF falla, se avisa con un error recuperable', async () => {
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValue([EN_PRESTAMO]);
    vi.mocked(descargarPdfEntrega).mockRejectedValue(new Error('sin red'));
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(usuario);
    await usuario.click(within(t).getByRole('button', { name: 'Descargar PDF' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos generar el comprobante en PDF.');
    expect(within(t).getByRole('button', { name: 'Descargar PDF' })).toBeEnabled();
  });
});

describe('CA-10.4 · devolución con el mismo checklist', () => {
  it('«Registrar devolución» exige todo marcado y deja la solicitud «Devuelta»', async () => {
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValueOnce([EN_PRESTAMO])
      .mockResolvedValue([{ ...EN_PRESTAMO, estado: 'devuelta', recibidaEn: '2099-01-10T17:00:00Z', recibidaPor: 'Admin COCOA' }]);
    vi.mocked(api.registrarDevolucion).mockResolvedValue({
      estado: 'devuelta', recibidaEn: '2099-01-10T17:00:00Z', recibidaPor: 'Admin COCOA',
    });
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(usuario);
    await usuario.click(within(t).getByRole('button', { name: 'Registrar devolución' }));
    const f = checklist(t);
    expect(f).toHaveAccessibleName('Registrar la devolución de la solicitud #42');
    const confirmar = within(f).getByRole('button', { name: 'Confirmar devolución' });
    expect(confirmar).toBeDisabled();
    await usuario.click(within(f).getByRole('checkbox', { name: /Tascam/ }));
    expect(confirmar).toBeDisabled();
    await usuario.click(within(f).getByRole('checkbox', { name: /Trípode/ }));
    expect(confirmar).toBeEnabled();
    await usuario.click(confirmar);

    expect(await screen.findByText('Solicitud #42 devuelta. Sus unidades quedan libres.')).toBeInTheDocument();
    expect(api.registrarDevolucion).toHaveBeenCalledWith(42, MARCADOS);
    expect(descargarPdfEntrega).not.toHaveBeenCalled(); // sin PDF de devolución
    const despues = await tarjeta(usuario);
    expect(within(despues).getByText('Devuelta')).toBeInTheDocument();
    expect(within(despues).getAllByRole('button').map((b) => b.textContent)).toEqual(['Descargar PDF']);
  });

  it('error de estado al recibir: se muestra legible y se cierra el checklist', async () => {
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValue([EN_PRESTAMO]);
    vi.mocked(api.registrarDevolucion).mockRejectedValue(
      new api.ErrorSolicitudes('La solicitud está «Devuelta» y no se puede recibir.'));
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(usuario);
    await usuario.click(within(t).getByRole('button', { name: 'Registrar devolución' }));
    await usuario.click(within(checklist(t)).getByRole('button', { name: 'Marcar todo' }));
    await usuario.click(within(checklist(t)).getByRole('button', { name: 'Confirmar devolución' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('La solicitud está «Devuelta» y no se puede recibir.');
    await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
  });
});

describe('hallazgos de la revisión: lista vieja, PDF con lo registrado y PDF en curso', () => {
  it('el PDF se arma con lo que registró la base, no con la copia en pantalla', async () => {
    // Otra persona editó la solicitud: la base devuelve 3 Tascam y otra hora de devolución.
    vi.mocked(api.entregarSolicitud).mockResolvedValue({
      ...RESPUESTA_ENTREGA, fin: '2099-01-10T19:00:00Z', items: [{ productoId: 2, nombre: 'Tascam DR-40', cantidad: 3 }],
    });
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValueOnce([solicitud()]).mockResolvedValue([EN_PRESTAMO]);
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(usuario);
    await usuario.click(within(t).getByRole('button', { name: 'Entregar' }));
    await usuario.click(within(checklist(t)).getByRole('button', { name: 'Marcar todo' }));
    await usuario.click(within(checklist(t)).getByRole('button', { name: 'Confirmar entrega' }));
    await waitFor(() => expect(descargarPdfEntrega).toHaveBeenCalledTimes(1));
    const c = vi.mocked(descargarPdfEntrega).mock.calls[0]![0] as ComprobanteEntrega;
    expect(c.filas).toEqual([['Tascam DR-40', '3']]);
    expect(Object.fromEntries(c.datos)['Devolución']).toMatch(/14:00$/);
  });

  for (const mensaje of [
    'La lista marcada no coincide con los equipos de la solicitud. Recarga e inténtalo de nuevo.',
    'Marca todos los equipos antes de confirmar la entrega.',
    'La ventana de esta solicitud ya terminó. Edita sus fechas antes de entregarla.',
  ]) {
    it(`si la base responde «${mensaje.slice(0, 40)}…», el checklist viejo se cierra y la lista se recarga`, async () => {
      vi.mocked(api.entregarSolicitud).mockRejectedValue(new api.ErrorSolicitudes(mensaje));
      const usuario = userEvent.setup();
      montar();
      const t = await tarjeta(usuario);
      await usuario.click(within(t).getByRole('button', { name: 'Entregar' }));
      await usuario.click(within(checklist(t)).getByRole('button', { name: 'Marcar todo' }));
      await usuario.click(within(checklist(t)).getByRole('button', { name: 'Confirmar entrega' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(mensaje);
      await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
      await waitFor(() => expect(api.listarSolicitudesAdmin).toHaveBeenCalledTimes(2));
    });
  }

  it('mientras se genera el PDF de la entrega, el aviso tiene el foco y «Descargar PDF» no genera otro', async () => {
    let terminarPdf!: () => void;
    vi.mocked(descargarPdfEntrega).mockReturnValueOnce(new Promise((ok) => { terminarPdf = () => ok(undefined); }));
    vi.mocked(api.entregarSolicitud).mockResolvedValue(RESPUESTA_ENTREGA);
    vi.mocked(api.listarSolicitudesAdmin).mockResolvedValueOnce([solicitud()]).mockResolvedValue([EN_PRESTAMO]);
    const usuario = userEvent.setup();
    montar();
    const t = await tarjeta(usuario);
    await usuario.click(within(t).getByRole('button', { name: 'Entregar' }));
    await usuario.click(within(checklist(t)).getByRole('button', { name: 'Marcar todo' }));
    await usuario.click(within(checklist(t)).getByRole('button', { name: 'Confirmar entrega' }));

    const aviso = await screen.findByText(/Generando el comprobante en PDF…/);
    expect(aviso.closest('[role="status"]')).toHaveFocus();
    const descargar = await within(t).findByRole('button', { name: /Generando PDF/ });
    expect(descargar).toBeDisabled();
    await usuario.click(descargar);
    expect(descargarPdfEntrega).toHaveBeenCalledTimes(1);

    terminarPdf();
    expect(await screen.findByText(/Se descargó el comprobante en PDF\./)).toBeInTheDocument();
    expect(within(t).getByRole('button', { name: 'Descargar PDF' })).toBeEnabled();
  });
});
