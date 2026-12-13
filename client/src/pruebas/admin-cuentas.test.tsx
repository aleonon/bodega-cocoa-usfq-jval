// /admin con pestañas «Cuentas» y «Solicitudes» (CA-1.5, CA-1.6, CA-1.7, CA-4.1), API simulada.
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as cuentasAdmin from '../api/cuentasAdmin';
import type { CuentaAdmin, EstadoCuentaAdmin } from '../api/cuentasAdmin';
import * as solicitudes from '../api/solicitudes';
import { rutas } from '../rutas';

// La barra cuenta el carrito (CA-7.1): sin salir a la red.
vi.mock('../api/carrito', async (original) => {
  const real = await original<typeof import('../api/carrito')>();
  return { ...real, contarCarrito: vi.fn(async () => null) };
});
vi.mock('../api/cuentasAdmin', async (original) => {
  const real = await original<typeof import('../api/cuentasAdmin')>();
  return {
    ...real, listarCuentas: vi.fn(), contarPendientes: vi.fn(), aprobarCuenta: vi.fn(), rechazarCuenta: vi.fn(),
    promediosCalificacion: vi.fn(async () => new Map()),
  };
});
vi.mock('../api/cuenta', async (original) => {
  const real = await original<typeof import('../api/cuenta')>();
  return {
    ...real,
    obtenerSesion: vi.fn(async () => ({ id: 'adm', correo: 'zz-prueba-admin@usfq.edu.ec' })),
    escucharSesion: vi.fn(() => () => {}),
    obtenerMiPerfil: vi.fn(async () => ({
      id: 'adm', correo: 'zz-prueba-admin@usfq.edu.ec', nombre: 'Admin de prueba', carrera: 'COCOA',
      tipo: 'administrador', estado: 'habilitado', motivoRechazo: null,
    })),
    salir: vi.fn(async () => true),
  };
});
vi.mock('../api/kitsAdmin', async (original) => {
  const real = await original<typeof import('../api/kitsAdmin')>();
  return { ...real, listarKitsAdmin: vi.fn(async () => []) };
});
vi.mock('../api/solicitudes', async (original) => {
  const real = await original<typeof import('../api/solicitudes')>();
  return { ...real, listarSolicitudesAdmin: vi.fn(async () => []) };
});

const cuentaDe = (id: string, estado: EstadoCuentaAdmin, cambios: Partial<CuentaAdmin> = {}): CuentaAdmin => ({
  id, correo: `zz-${id}@estud.usfq.edu.ec`, nombre: `Persona ${id}`, tipo: 'estudiante', estado,
  motivoRechazo: null, registradaEn: '2026-12-01T15:30:00Z', ...cambios,
});

let base: Record<EstadoCuentaAdmin, CuentaAdmin[]>;

beforeEach(() => {
  base = {
    pendiente: [cuentaDe('p1', 'pendiente'), cuentaDe('p2', 'pendiente', { tipo: 'docente_personal', nombre: null, correo: 'zz-doc@usfq.edu.ec' })],
    habilitado: [cuentaDe('h1', 'habilitado')],
    rechazado: [cuentaDe('r1', 'rechazado', { motivoRechazo: 'No pertenece a COCOA' })],
    deshabilitado: [],
  };
  vi.mocked(cuentasAdmin.listarCuentas).mockReset().mockImplementation(async (e) => [...base[e]]);
  vi.mocked(cuentasAdmin.contarPendientes).mockReset().mockImplementation(async () => base.pendiente.length);
  vi.mocked(cuentasAdmin.aprobarCuenta).mockReset().mockImplementation(async (id) => {
    const c = base.pendiente.find((x) => x.id === id)!;
    base.pendiente = base.pendiente.filter((x) => x.id !== id);
    base.habilitado = [...base.habilitado, { ...c, estado: 'habilitado' }];
  });
  vi.mocked(cuentasAdmin.rechazarCuenta).mockReset().mockImplementation(async (id, motivo) => {
    const c = base.pendiente.find((x) => x.id === id)!;
    base.pendiente = base.pendiente.filter((x) => x.id !== id);
    base.rechazado = [...base.rechazado, { ...c, estado: 'rechazado', motivoRechazo: motivo }];
  });
  vi.mocked(solicitudes.listarSolicitudesAdmin).mockClear();
});

function abrir(url = '/admin') {
  const router = createMemoryRouter(rutas, { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return router;
}
const tarjeta = (nombre: string) => screen.getByRole('article', { name: nombre });

describe('pestañas de /admin', () => {
  it('«Cuentas» va primero, está activa por defecto y muestra cuántas pendientes hay', async () => {
    abrir();
    const pestanas = await screen.findAllByRole('tab');
    expect(pestanas.map((p) => p.textContent)).toEqual(['Cuentas', 'Solicitudes', 'Kits']);
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Cuentas (2)' })).toHaveAttribute('aria-selected', 'true'));
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'pestana-cuentas');
    expect(screen.getByRole('tablist', { name: 'Secciones de administración' })).toBeInTheDocument();
  });

  it('sin pendientes la etiqueta dice solo «Cuentas»', async () => {
    base.pendiente = [];
    abrir();
    expect(await screen.findByText('No hay cuentas pendientes.')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Cuentas' })).toBeInTheDocument();
  });

  it('se recorren con las flechas, Inicio y Fin, y la pestaña queda en la URL', async () => {
    const usuario = userEvent.setup();
    const router = abrir();
    const cuentas = await screen.findByRole('tab', { name: /^Cuentas/ });
    cuentas.focus();
    await usuario.keyboard('{ArrowRight}');
    const sol = screen.getByRole('tab', { name: 'Solicitudes' });
    expect(sol).toHaveFocus();
    expect(sol).toHaveAttribute('aria-selected', 'true');
    expect(sol).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: /^Cuentas/ })).toHaveAttribute('tabindex', '-1');
    expect(router.state.location.search).toBe('?pestana=solicitudes');
    await usuario.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Kits' })).toHaveFocus();
    expect(router.state.location.search).toBe('?pestana=kits');
    await usuario.keyboard('{ArrowRight}'); // vuelve al inicio
    expect(screen.getByRole('tab', { name: /^Cuentas/ })).toHaveFocus();
    await usuario.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Kits' })).toHaveFocus();
    await usuario.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: /^Cuentas/ })).toHaveFocus();
    expect(router.state.location.search).toBe('?pestana=cuentas');
  });

  it('?pestana=solicitudes sobrevive a una recarga y monta <PestanaSolicitudes />', async () => {
    abrir('/admin?pestana=solicitudes');
    expect(await screen.findByRole('tab', { name: 'Solicitudes' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('heading', { level: 2, name: 'Solicitudes' })).toBeInTheDocument();
    await waitFor(() => expect(solicitudes.listarSolicitudesAdmin).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { level: 2, name: 'Cuentas' })).toBeNull();
  });

  it('un valor desconocido en ?pestana= abre «Cuentas»', async () => {
    abrir('/admin?pestana=otra');
    expect(await screen.findByRole('heading', { level: 2, name: 'Cuentas' })).toBeInTheDocument();
  });
});

describe('pestaña «Cuentas»: lista y estados', () => {
  it('muestra nombre, correo, tipo, fecha en Ecuador e insignia; «Sin nombre» si falta', async () => {
    abrir();
    const t = await screen.findByRole('article', { name: 'Persona p1' });
    expect(within(t).getByText('zz-p1@estud.usfq.edu.ec')).toBeInTheDocument();
    expect(within(t).getByText('Estudiante')).toBeInTheDocument();
    expect(within(t).getByText(/Registrada: .*10:30/)).toBeInTheDocument(); // 15:30 UTC = 10:30 en Ecuador
    expect(within(t).getByText('Pendiente')).toBeInTheDocument();
    expect(within(tarjeta('Sin nombre')).getByText('Personal o docente')).toBeInTheDocument();
    expect(cuentasAdmin.listarCuentas).toHaveBeenCalledWith('pendiente');
  });

  it('los chips cambian entre Pendientes, Habilitadas y Rechazadas', async () => {
    const usuario = userEvent.setup();
    abrir();
    await screen.findByRole('article', { name: 'Persona p1' });
    expect(screen.getByRole('button', { name: 'Pendientes' })).toHaveAttribute('aria-pressed', 'true');
    await usuario.click(screen.getByRole('button', { name: 'Habilitadas' }));
    expect(await screen.findByRole('article', { name: 'Persona h1' })).toBeInTheDocument();
    expect(within(tarjeta('Persona h1')).getByText('Habilitada')).toBeInTheDocument();
    // Una habilitada no tiene «Aprobar» ni «Rechazar»; su único botón es «Ver perfil» (CA-8.2).
    expect(within(tarjeta('Persona h1')).getAllByRole('button').map((b) => b.textContent)).toEqual(['Ver perfil']);
    await usuario.click(screen.getByRole('button', { name: 'Rechazadas' }));
    const r = await screen.findByRole('article', { name: 'Persona r1' });
    expect(within(r).getByText('No pertenece a COCOA')).toBeInTheDocument();
  });

  it('cargando muestra el esqueleto', async () => {
    vi.mocked(cuentasAdmin.listarCuentas).mockReturnValue(new Promise(() => {}));
    abrir();
    expect(await screen.findByText('Cargando cuentas…')).toBeInTheDocument();
  });

  it('vacío: un mensaje por chip', async () => {
    const usuario = userEvent.setup();
    base = { pendiente: [], habilitado: [], rechazado: [], deshabilitado: [] };
    abrir();
    expect(await screen.findByText('No hay cuentas pendientes.')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Habilitadas' }));
    expect(await screen.findByText('No hay cuentas habilitadas.')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Rechazadas' }));
    expect(await screen.findByText('No hay cuentas rechazadas.')).toBeInTheDocument();
  });

  it('error con «Reintentar» que vuelve a cargar', async () => {
    const usuario = userEvent.setup();
    vi.mocked(cuentasAdmin.listarCuentas).mockRejectedValueOnce(
      new cuentasAdmin.ErrorCuentasAdmin('No pudimos cargar las cuentas. Revisa tu conexión e inténtalo de nuevo.'));
    abrir();
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar las cuentas.');
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('article', { name: 'Persona p1' })).toBeInTheDocument();
  });
});

describe('CA-1.5 · aprobar', () => {
  it('«Aprobar» llama a approve_account, la cuenta pasa a Habilitadas y baja el contador', async () => {
    const usuario = userEvent.setup();
    abrir();
    await screen.findByRole('tab', { name: 'Cuentas (2)' });
    await usuario.click(within(await screen.findByRole('article', { name: 'Persona p1' })).getByRole('button', { name: 'Aprobar la cuenta de Persona p1' }));
    expect(cuentasAdmin.aprobarCuenta).toHaveBeenCalledWith('p1');
    const aviso = await screen.findByText('Cuenta habilitada.');
    expect(aviso.closest('[role="status"]')).toHaveFocus();
    expect(screen.queryByRole('article', { name: 'Persona p1' })).toBeNull();
    expect(await screen.findByRole('tab', { name: 'Cuentas (1)' })).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Habilitadas' }));
    expect(await screen.findByRole('article', { name: 'Persona p1' })).toBeInTheDocument();
  });

  it('mientras espera, los botones quedan deshabilitados y un doble clic llama una sola vez', async () => {
    let terminar!: () => void;
    vi.mocked(cuentasAdmin.aprobarCuenta).mockReturnValue(new Promise<void>((r) => { terminar = r; }));
    const usuario = userEvent.setup();
    abrir();
    const t = await screen.findByRole('article', { name: 'Persona p1' });
    const aprobar = within(t).getByRole('button', { name: 'Aprobar la cuenta de Persona p1' });
    await usuario.dblClick(aprobar);
    expect(cuentasAdmin.aprobarCuenta).toHaveBeenCalledTimes(1);
    expect(within(t).getByRole('button', { name: /Aprob/ })).toBeDisabled();
    expect(within(t).getByRole('button', { name: 'Rechazar la cuenta de Persona p1' })).toBeDisabled();
    expect(within(tarjeta('Sin nombre')).getByRole('button', { name: 'Aprobar la cuenta de Sin nombre' })).toBeDisabled();
    await act(async () => terminar());
    expect(await screen.findByText('Cuenta habilitada.')).toBeInTheDocument();
  });
});

describe('CA-1.6 · rechazar con motivo', () => {
  it('abre el motivo en la misma tarjeta; con 4 caracteres no llama a reject_account; con 5 sí', async () => {
    const usuario = userEvent.setup();
    abrir();
    const t = await screen.findByRole('article', { name: 'Persona p1' });
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar la cuenta de Persona p1' }));
    const campo = within(t).getByLabelText('Motivo del rechazo');
    expect(campo).toHaveFocus();
    expect(screen.queryByRole('dialog')).toBeNull(); // sin modal

    await usuario.type(campo, '  abcd  '); // 4 caracteres sin los espacios de los extremos
    expect(within(t).getByText(/^4\/500/)).toBeInTheDocument();
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar rechazo' }));
    expect(within(t).getByRole('alert')).toHaveTextContent('Escribe un motivo de al menos 5 caracteres.');
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(cuentasAdmin.rechazarCuenta).not.toHaveBeenCalled();

    await usuario.clear(campo);
    await usuario.type(campo, 'abcde'); // exactamente 5
    expect(within(t).getByText(/^5\/500/)).toBeInTheDocument();
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar rechazo' }));
    expect(cuentasAdmin.rechazarCuenta).toHaveBeenCalledWith('p1', 'abcde');
    expect(await screen.findByText('Cuenta rechazada.')).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Persona p1' })).toBeNull();
  });

  it('un motivo de solo tabuladores o saltos de línea cuenta 0 y no llama', async () => {
    const usuario = userEvent.setup();
    abrir();
    const t = await screen.findByRole('article', { name: 'Persona p1' });
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar la cuenta de Persona p1' }));
    const campo = within(t).getByLabelText('Motivo del rechazo');
    await usuario.click(campo);
    await usuario.paste('\t\t\t\n\n\t');
    expect(within(t).getByText(/^0\/500/)).toBeInTheDocument();
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar rechazo' }));
    expect(within(t).getByRole('alert')).toHaveTextContent('Escribe un motivo de al menos 5 caracteres.');
    expect(cuentasAdmin.rechazarCuenta).not.toHaveBeenCalled();
  });

  it('al rechazar baja el contador, y al cancelar y reabrir el motivo empieza vacío', async () => {
    const usuario = userEvent.setup();
    abrir();
    await screen.findByRole('tab', { name: 'Cuentas (2)' });
    const t = screen.getByRole('article', { name: 'Persona p1' });
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar la cuenta de Persona p1' }));
    await usuario.type(within(t).getByLabelText('Motivo del rechazo'), 'texto viejo');
    await usuario.click(within(t).getByRole('button', { name: 'Cancelar' }));
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar la cuenta de Persona p1' }));
    expect(within(t).getByLabelText('Motivo del rechazo')).toHaveValue('');
    await usuario.type(within(t).getByLabelText('Motivo del rechazo'), 'No pertenece a COCOA');
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar rechazo' }));
    expect(await screen.findByRole('tab', { name: 'Cuentas (1)' })).toBeInTheDocument();
  });

  it('más de 500 caracteres da error y no llama', async () => {
    const usuario = userEvent.setup();
    abrir();
    const t = await screen.findByRole('article', { name: 'Persona p1' });
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar la cuenta de Persona p1' }));
    const campo = within(t).getByLabelText('Motivo del rechazo');
    await usuario.click(campo);
    await usuario.paste('x'.repeat(501));
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar rechazo' }));
    expect(within(t).getByRole('alert')).toHaveTextContent('El motivo no puede pasar de 500 caracteres.');
    expect(cuentasAdmin.rechazarCuenta).not.toHaveBeenCalled();
  });

  it('«Cancelar» cierra el campo sin llamar', async () => {
    const usuario = userEvent.setup();
    abrir();
    const t = await screen.findByRole('article', { name: 'Persona p1' });
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar la cuenta de Persona p1' }));
    await usuario.click(within(t).getByRole('button', { name: 'Cancelar' }));
    expect(within(t).queryByLabelText('Motivo del rechazo')).toBeNull();
    expect(cuentasAdmin.rechazarCuenta).not.toHaveBeenCalled();
  });
});

describe('contador y carreras', () => {
  it('si el recuento falla, la pestaña dice solo «Cuentas»', async () => {
    vi.mocked(cuentasAdmin.contarPendientes).mockRejectedValue(new Error('red'));
    abrir();
    await screen.findByRole('article', { name: 'Persona p1' });
    expect(screen.getByRole('tab', { name: 'Cuentas' })).toBeInTheDocument();
  });

  it('mientras se aprueba no se puede cambiar de chip (la lista no se mezcla)', async () => {
    let terminar!: () => void;
    vi.mocked(cuentasAdmin.aprobarCuenta).mockReturnValue(new Promise<void>((r) => { terminar = r; }));
    const usuario = userEvent.setup();
    abrir();
    const t = await screen.findByRole('article', { name: 'Persona p1' });
    await usuario.click(within(t).getByRole('button', { name: 'Aprobar la cuenta de Persona p1' }));
    expect(within(t).getByRole('button', { name: 'Aprobando la cuenta de Persona p1' })).toBeDisabled();
    for (const chip of ['Pendientes', 'Habilitadas', 'Rechazadas']) {
      expect(screen.getByRole('button', { name: chip })).toBeDisabled();
    }
    await act(async () => terminar());
    expect(await screen.findByText('Cuenta habilitada.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Habilitadas' })).toBeEnabled();
  });

  it('aria-controls solo en la pestaña activa (su panel es el único que existe)', async () => {
    abrir();
    const cuentas = await screen.findByRole('tab', { name: /^Cuentas/ });
    expect(cuentas).toHaveAttribute('aria-controls', 'panel-cuentas');
    expect(document.getElementById('panel-cuentas')).toHaveAttribute('role', 'tabpanel');
    expect(screen.getByRole('tab', { name: 'Solicitudes' })).not.toHaveAttribute('aria-controls');
    expect(screen.getByRole('tabpanel')).not.toHaveAttribute('tabindex');
  });

  it('si otro administrador ya la revisó, avisa y recarga la lista', async () => {
    vi.mocked(cuentasAdmin.aprobarCuenta).mockImplementation(async (id) => {
      base.pendiente = base.pendiente.filter((x) => x.id !== id); // ya no está pendiente
      throw new cuentasAdmin.ErrorCuentasAdmin(cuentasAdmin.MENSAJE_YA_REVISADA);
    });
    const usuario = userEvent.setup();
    abrir();
    const t = await screen.findByRole('article', { name: 'Persona p1' });
    await usuario.click(within(t).getByRole('button', { name: 'Aprobar la cuenta de Persona p1' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Esta cuenta ya fue revisada.');
    await waitFor(() => expect(screen.queryByRole('article', { name: 'Persona p1' })).toBeNull());
  });
});

describe('CA-1.7 · error de permiso', () => {
  it('muestra «No tienes permiso para esta acción.» y la lista no cambia', async () => {
    vi.mocked(cuentasAdmin.aprobarCuenta).mockRejectedValue(new cuentasAdmin.ErrorCuentasAdmin(cuentasAdmin.MENSAJE_SIN_PERMISO));
    const usuario = userEvent.setup();
    abrir();
    const t = await screen.findByRole('article', { name: 'Persona p1' });
    await usuario.click(within(t).getByRole('button', { name: 'Aprobar la cuenta de Persona p1' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso para esta acción.');
    expect(screen.getByRole('article', { name: 'Persona p1' })).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getByRole('tab', { name: 'Cuentas (2)' })).toBeInTheDocument();
  });
});
