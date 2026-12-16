// Perfil de cuenta en /admin (CA-8.2 a CA-8.6): promedio, estrellas, motivos rápidos,
// multas y sanciones, bloquear, chip «Bloqueadas» y rechazo con caracteres visibles.
// API simulada: nada sale a la red.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as cuentasAdmin from '../api/cuentasAdmin';
import type { CuentaAdmin, EstadoCuentaAdmin, Historial } from '../api/cuentasAdmin';
import { rutas } from '../rutas';

vi.mock('../api/carrito', async (original) => {
  const real = await original<typeof import('../api/carrito')>();
  return { ...real, contarCarrito: vi.fn(async () => null) };
});
vi.mock('../api/cuentasAdmin', async (original) => {
  const real = await original<typeof import('../api/cuentasAdmin')>();
  return {
    ...real,
    listarCuentas: vi.fn(), contarPendientes: vi.fn(async () => 0), rechazarCuenta: vi.fn(),
    promediosCalificacion: vi.fn(), historialCuenta: vi.fn(), calificarCuenta: vi.fn(),
    registrarSancion: vi.fn(), cumplirSancion: vi.fn(), bloquearCuenta: vi.fn(), desbloquearCuenta: vi.fn(),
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
  };
});
vi.mock('../api/solicitudes', async (original) => {
  const real = await original<typeof import('../api/solicitudes')>();
  return { ...real, listarSolicitudesAdmin: vi.fn(async () => []) };
});

const cuentaDe = (id: string, estado: EstadoCuentaAdmin, cambios: Partial<CuentaAdmin> = {}): CuentaAdmin => ({
  id, correo: `zz-${id}@estud.usfq.edu.ec`, nombre: `Persona ${id}`, tipo: 'estudiante', estado,
  motivoRechazo: null, registradaEn: '2026-12-01T15:30:00Z', ...cambios,
});
const HISTORIAL: Historial = {
  calificaciones: [{ id: 1, estrellas: 4, observacion: 'Devolvió todo completo', motivos: [], autor: 'Admin de prueba', fecha: '2026-12-10T15:00:00Z' }],
  sanciones: [{ id: 7, tipo: 'multa', descripcion: 'Lente rayado', montoUsd: 12.5, estado: 'vigente', autor: 'Admin de prueba',
    fecha: '2026-12-11T15:00:00Z', cumplidaPor: null, cumplidaEl: null }],
};

let base: Record<EstadoCuentaAdmin, CuentaAdmin[]>;

beforeEach(() => {
  base = {
    pendiente: [cuentaDe('p1', 'pendiente')],
    habilitado: [cuentaDe('h1', 'habilitado'), cuentaDe('h2', 'habilitado')],
    rechazado: [],
    deshabilitado: [cuentaDe('d1', 'deshabilitado', { motivoRechazo: 'Equipo no devuelto' })],
  };
  vi.mocked(cuentasAdmin.listarCuentas).mockReset().mockImplementation(async (e) => [...base[e]]);
  vi.mocked(cuentasAdmin.promediosCalificacion).mockReset().mockResolvedValue(new Map([['h1', { promedio: 3.5, total: 2 }]]));
  vi.mocked(cuentasAdmin.historialCuenta).mockReset().mockResolvedValue(HISTORIAL);
  vi.mocked(cuentasAdmin.rechazarCuenta).mockReset().mockResolvedValue();
  vi.mocked(cuentasAdmin.calificarCuenta).mockReset().mockResolvedValue();
  vi.mocked(cuentasAdmin.registrarSancion).mockReset().mockResolvedValue();
  vi.mocked(cuentasAdmin.cumplirSancion).mockReset().mockResolvedValue();
  vi.mocked(cuentasAdmin.bloquearCuenta).mockReset().mockImplementation(async (id) => {
    const c = base.habilitado.find((x) => x.id === id)!;
    base.habilitado = base.habilitado.filter((x) => x.id !== id);
    base.deshabilitado = [...base.deshabilitado, { ...c, estado: 'deshabilitado' }];
  });
  vi.mocked(cuentasAdmin.desbloquearCuenta).mockReset().mockImplementation(async (id) => {
    const c = base.deshabilitado.find((x) => x.id === id)!;
    base.deshabilitado = base.deshabilitado.filter((x) => x.id !== id);
    base.habilitado = [...base.habilitado, { ...c, estado: 'habilitado' }];
  });
});

function abrir() {
  render(<RouterProvider router={createMemoryRouter(rutas, { initialEntries: ['/admin'] })} />);
}
async function abrirHabilitadas(usuario: ReturnType<typeof userEvent.setup>) {
  abrir();
  await screen.findByRole('article', { name: 'Persona p1' });
  await usuario.click(screen.getByRole('button', { name: 'Habilitadas' }));
  return screen.findByRole('article', { name: 'Persona h1' });
}
async function abrirPerfil(usuario: ReturnType<typeof userEvent.setup>, nombre = 'Persona h1') {
  await abrirHabilitadas(usuario);
  const t = screen.getByRole('article', { name: nombre });
  await usuario.click(within(t).getByRole('button', { name: `Ver perfil de ${nombre}` }));
  const perfil = within(t).getByRole('region', { name: `Perfil de ${nombre}` });
  await within(perfil).findByText('Lente rayado');
  return within(perfil);
}

describe('CA-8.6 · rechazar una cuenta cuenta caracteres visibles', () => {
  it('«No va» (4 visibles) da error junto al campo y no llama a la base', async () => {
    const usuario = userEvent.setup();
    abrir();
    const t = await screen.findByRole('article', { name: 'Persona p1' });
    await usuario.click(within(t).getByRole('button', { name: 'Rechazar la cuenta de Persona p1' }));
    const campo = within(t).getByLabelText('Motivo del rechazo');
    await usuario.type(campo, 'No va');
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar rechazo' }));
    expect(within(t).getByRole('alert')).toHaveTextContent('Escribe un motivo de al menos 5 caracteres.');
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(campo).toHaveFocus();
    expect(cuentasAdmin.rechazarCuenta).not.toHaveBeenCalled();
  });
});

describe('CA-8.2 · promedio en la lista', () => {
  it('cada fila muestra su promedio o «Sin calificar»', async () => {
    const usuario = userEvent.setup();
    const t = await abrirHabilitadas(usuario);
    expect(within(t).getByText('Promedio: 3,5 de 5 (2 calificaciones)')).toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: 'Persona h2' })).getByText('Sin calificar')).toBeInTheDocument();
  });

  it('si falla la recarga tras calificar, se conserva el promedio anterior con un aviso', async () => {
    const usuario = userEvent.setup();
    const perfil = await abrirPerfil(usuario);
    vi.mocked(cuentasAdmin.promediosCalificacion).mockRejectedValueOnce(new Error('red'));
    await usuario.click(perfil.getByRole('radio', { name: '1 estrella' }));
    await usuario.click(perfil.getByRole('button', { name: 'Guardar calificación' }));
    const t = screen.getByRole('article', { name: 'Persona h1' });
    expect(await within(t).findByText('No se pudo actualizar el promedio.')).toBeInTheDocument();
    expect(within(t).getByText('Promedio: 3,5 de 5 (2 calificaciones)')).toBeInTheDocument();
    expect(within(t).queryByText('Calificación no disponible')).toBeNull();
  });

  it('si los promedios fallan, la lista igual se muestra', async () => {
    vi.mocked(cuentasAdmin.promediosCalificacion).mockRejectedValue(new Error('red'));
    const usuario = userEvent.setup();
    const t = await abrirHabilitadas(usuario);
    expect(within(t).getByText('Calificación no disponible')).toBeInTheDocument();
  });
});

describe('CA-8.2 · perfil y estrellas', () => {
  it('«Ver perfil» lo despliega en la misma tarjeta (sin modal) con el historial', async () => {
    const usuario = userEvent.setup();
    const perfil = await abrirPerfil(usuario);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Ocultar perfil de Persona h1' })).toHaveAttribute('aria-expanded', 'true');
    expect(perfil.getByText('Devolvió todo completo')).toBeInTheDocument();
    expect(perfil.getByText('4 estrellas')).toBeInTheDocument();
    expect(perfil.getByText(/Multa · \$12,50|Multa · US\$12,50|Multa · 12,50/)).toBeInTheDocument();
    expect(cuentasAdmin.historialCuenta).toHaveBeenCalledWith('h1');
  });

  it('las estrellas son un radiogroup con «1 estrella»…«5 estrellas» y se manejan con el teclado', async () => {
    const usuario = userEvent.setup();
    const perfil = await abrirPerfil(usuario);
    const grupo = perfil.getByRole('radiogroup', { name: 'Calificación' });
    const radios = within(grupo).getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual(['1 estrella', '2 estrellas', '3 estrellas', '4 estrellas', '5 estrellas']);
    await usuario.click(within(grupo).getByRole('radio', { name: '2 estrellas' }));
    await usuario.keyboard('{ArrowRight}');
    expect(within(grupo).getByRole('radio', { name: '3 estrellas' })).toBeChecked();
  });

  it('sin estrellas, error junto al grupo; los motivos rápidos se guardan aparte de la observación', async () => {
    const usuario = userEvent.setup();
    const perfil = await abrirPerfil(usuario);
    await usuario.click(perfil.getByRole('button', { name: 'Guardar calificación' }));
    expect(perfil.getByText('Elige de 1 a 5 estrellas.')).toBeInTheDocument();
    expect(perfil.getByRole('radio', { name: '1 estrella' })).toHaveFocus();
    expect(cuentasAdmin.calificarCuenta).not.toHaveBeenCalled();

    await usuario.click(perfil.getByRole('radio', { name: '2 estrellas' }));
    await usuario.click(perfil.getByRole('button', { name: 'Retraso' }));
    await usuario.click(perfil.getByRole('button', { name: 'Accesorio faltante' }));
    expect(perfil.getByRole('button', { name: 'Retraso' })).toHaveAttribute('aria-pressed', 'true');
    // El chip no escribe en la observación: el texto no queda duplicado en el historial.
    expect(perfil.getByLabelText('Observación (opcional)')).toHaveValue('');
    await usuario.click(perfil.getByRole('button', { name: 'Accesorio faltante' })); // se alterna
    expect(perfil.getByRole('button', { name: 'Accesorio faltante' })).toHaveAttribute('aria-pressed', 'false');
    await usuario.click(perfil.getByRole('button', { name: 'Accesorio faltante' }));
    await usuario.type(perfil.getByLabelText('Observación (opcional)'), 'Llegó dos horas tarde');
    await usuario.click(perfil.getByRole('button', { name: 'Guardar calificación' }));
    expect(cuentasAdmin.calificarCuenta).toHaveBeenCalledWith('h1', 2, 'Llegó dos horas tarde', ['retraso', 'accesorio_faltante']);
    expect(await perfil.findByText('Calificación guardada.')).toBeInTheDocument();
    await waitFor(() => expect(cuentasAdmin.promediosCalificacion).toHaveBeenCalledTimes(3)); // lista ×2 + recálculo
  });

  it('CA-8.6: una observación de solo tabuladores o espacios se rechaza; vacía es válida', async () => {
    const usuario = userEvent.setup();
    const perfil = await abrirPerfil(usuario);
    await usuario.click(perfil.getByRole('radio', { name: '5 estrellas' }));
    const obs = perfil.getByLabelText('Observación (opcional)');
    await usuario.type(obs, '\t\t   ');
    await usuario.click(perfil.getByRole('button', { name: 'Guardar calificación' }));
    expect(perfil.getByText('Escribe una observación de al menos 5 caracteres o déjala vacía.')).toBeInTheDocument();
    expect(obs).toHaveAttribute('aria-invalid', 'true');
    expect(cuentasAdmin.calificarCuenta).not.toHaveBeenCalled();
    await usuario.clear(obs);
    await usuario.click(perfil.getByRole('button', { name: 'Guardar calificación' }));
    expect(cuentasAdmin.calificarCuenta).toHaveBeenCalledWith('h1', 5, '', []);
  });

  it('mientras guarda, el botón queda deshabilitado y un doble clic llama una sola vez', async () => {
    let terminar = () => {};
    vi.mocked(cuentasAdmin.calificarCuenta).mockImplementation(() => new Promise<void>((r) => { terminar = r; }));
    const usuario = userEvent.setup();
    const perfil = await abrirPerfil(usuario);
    await usuario.click(perfil.getByRole('radio', { name: '3 estrellas' }));
    await usuario.dblClick(perfil.getByRole('button', { name: 'Guardar calificación' }));
    expect(cuentasAdmin.calificarCuenta).toHaveBeenCalledTimes(1);
    expect(perfil.getByRole('button', { name: /Guardando/ })).toBeDisabled();
    expect(perfil.getByRole('button', { name: 'Registrar' })).toBeDisabled();
    terminar();
    expect(await perfil.findByText('Calificación guardada.')).toBeInTheDocument();
  });

  it('error del historial con «Reintentar»', async () => {
    vi.mocked(cuentasAdmin.historialCuenta).mockRejectedValueOnce(
      new cuentasAdmin.ErrorCuentasAdmin('No pudimos cargar el historial. Revisa tu conexión e inténtalo de nuevo.'));
    const usuario = userEvent.setup();
    await abrirHabilitadas(usuario);
    const t = screen.getByRole('article', { name: 'Persona h1' });
    await usuario.click(within(t).getByRole('button', { name: 'Ver perfil de Persona h1' }));
    expect(await within(t).findByText('No pudimos cargar el historial. Revisa tu conexión e inténtalo de nuevo.')).toBeInTheDocument();
    await usuario.click(within(t).getByRole('button', { name: /Reintentar/ }));
    expect(await within(t).findByText('Lente rayado')).toBeInTheDocument();
  });

  it('sin historial: mensaje de vacío', async () => {
    vi.mocked(cuentasAdmin.historialCuenta).mockResolvedValue({ calificaciones: [], sanciones: [] });
    const usuario = userEvent.setup();
    await abrirHabilitadas(usuario);
    const t = screen.getByRole('article', { name: 'Persona h1' });
    await usuario.click(within(t).getByRole('button', { name: 'Ver perfil de Persona h1' }));
    expect(await within(t).findByText('Todavía no tiene calificaciones, multas ni sanciones.')).toBeInTheDocument();
  });
});

describe('CA-8.3 · multas y sanciones', () => {
  it('descripción en blanco y monto negativo dan error junto al campo; uno válido se registra', async () => {
    const usuario = userEvent.setup();
    const perfil = await abrirPerfil(usuario);
    const form = within(perfil.getByRole('form', { name: 'Registrar multa o sanción' }));
    await usuario.type(form.getByLabelText('Descripción'), '\t\t\t\t\t');
    await usuario.click(form.getByRole('button', { name: 'Registrar' }));
    expect(form.getByText('Escribe una descripción de al menos 5 caracteres.')).toBeInTheDocument();
    await usuario.clear(form.getByLabelText('Descripción'));
    await usuario.type(form.getByLabelText('Descripción'), 'Lente rayado otra vez');
    await usuario.type(form.getByLabelText('Monto en USD (opcional)'), '-5');
    await usuario.click(form.getByRole('button', { name: 'Registrar' }));
    expect(form.getByText('El monto no puede ser negativo.')).toBeInTheDocument();
    expect(form.getByLabelText('Monto en USD (opcional)')).toHaveFocus();
    expect(cuentasAdmin.registrarSancion).not.toHaveBeenCalled();

    await usuario.clear(form.getByLabelText('Monto en USD (opcional)'));
    await usuario.type(form.getByLabelText('Monto en USD (opcional)'), '12,50');
    await usuario.click(form.getByRole('button', { name: 'Registrar' }));
    expect(cuentasAdmin.registrarSancion).toHaveBeenCalledWith('h1', 'multa', 'Lente rayado otra vez', 12.5);
    expect(await perfil.findByText('Multa registrada.')).toBeInTheDocument();
  });

  it('monto: más de 2 decimales o más de 99999.99 dan error junto al campo; 99999.99 vale', async () => {
    const usuario = userEvent.setup();
    const perfil = await abrirPerfil(usuario);
    const form = within(perfil.getByRole('form', { name: 'Registrar multa o sanción' }));
    const campo = form.getByLabelText('Monto en USD (opcional)');
    await usuario.type(form.getByLabelText('Descripción'), 'Cámara perdida');
    const casos: [string, string][] = [
      ['99999999.995', 'El monto puede tener como máximo 2 decimales.'],
      ['12,345', 'El monto puede tener como máximo 2 decimales.'],
      ['100000', 'El monto no puede pasar de 99999.99 dólares.'],
      ['12.5.0', 'Escribe un monto en dólares, por ejemplo 12.50, o déjalo vacío.'],
    ];
    for (const [texto, error] of casos) {
      await usuario.clear(campo);
      await usuario.type(campo, texto);
      await usuario.click(form.getByRole('button', { name: 'Registrar' }));
      expect(form.getByText(error)).toBeInTheDocument();
      expect(campo).toHaveAttribute('aria-invalid', 'true');
      expect(campo).toHaveFocus();
    }
    expect(cuentasAdmin.registrarSancion).not.toHaveBeenCalled();
    await usuario.clear(campo);
    await usuario.type(campo, '99999.99');
    await usuario.click(form.getByRole('button', { name: 'Registrar' }));
    expect(cuentasAdmin.registrarSancion).toHaveBeenCalledWith('h1', 'multa', 'Cámara perdida', 99999.99);
  });

  it('una sanción sin monto; «Marcar cumplida» llama con su id', async () => {
    const usuario = userEvent.setup();
    const perfil = await abrirPerfil(usuario);
    const form = within(perfil.getByRole('form', { name: 'Registrar multa o sanción' }));
    await usuario.selectOptions(form.getByLabelText('Tipo'), 'sancion');
    await usuario.type(form.getByLabelText('Descripción'), 'Sin drones por un mes');
    await usuario.click(form.getByRole('button', { name: 'Registrar' }));
    expect(cuentasAdmin.registrarSancion).toHaveBeenCalledWith('h1', 'sancion', 'Sin drones por un mes', null);
    expect(await perfil.findByText('Sanción registrada.')).toBeInTheDocument();
    await usuario.click(perfil.getByRole('button', { name: 'Marcar cumplida: multa «Lente rayado»' }));
    expect(cuentasAdmin.cumplirSancion).toHaveBeenCalledWith(7);
    expect(await perfil.findByText('Sanción marcada como cumplida.')).toBeInTheDocument();
  });
});

describe('CA-8.4 · bloquear y chip «Bloqueadas»', () => {
  it('el interruptor «Bloquear usuario» pide motivo con caracteres visibles y bloquea', async () => {
    const usuario = userEvent.setup();
    const perfil = await abrirPerfil(usuario);
    const interruptor = perfil.getByRole('switch', { name: /Bloquear usuario/ });
    expect(interruptor).toHaveAttribute('aria-checked', 'false');
    await usuario.click(interruptor);
    // Moverlo solo abre la confirmación: sigue «false» hasta que la base confirme.
    expect(interruptor).toHaveAttribute('aria-checked', 'false');
    const motivo = perfil.getByLabelText('Motivo del bloqueo');
    expect(motivo).toHaveFocus();
    await usuario.type(motivo, '\t\t\t\t\t\t');
    await usuario.click(perfil.getByRole('button', { name: 'Confirmar bloqueo' }));
    expect(perfil.getByText('Escribe un motivo de al menos 5 caracteres.')).toBeInTheDocument();
    expect(cuentasAdmin.bloquearCuenta).not.toHaveBeenCalled();
    await usuario.clear(motivo);
    await usuario.type(motivo, 'Equipo no devuelto');
    await usuario.click(perfil.getByRole('button', { name: 'Confirmar bloqueo' }));
    expect(cuentasAdmin.bloquearCuenta).toHaveBeenCalledWith('h1', 'Equipo no devuelto');
    expect(await screen.findByText(/Cuenta bloqueada\./)).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Persona h1' })).toBeNull();
  });

  it('mientras bloquea, el interruptor queda deshabilitado con aria-busy y sin cambiar aria-checked', async () => {
    let terminar = () => {};
    vi.mocked(cuentasAdmin.bloquearCuenta).mockImplementationOnce(() => new Promise<void>((r) => { terminar = r; }));
    const usuario = userEvent.setup();
    const perfil = await abrirPerfil(usuario);
    const interruptor = perfil.getByRole('switch', { name: /Bloquear usuario/ });
    await usuario.click(interruptor);
    await usuario.type(perfil.getByLabelText('Motivo del bloqueo'), 'Equipo no devuelto');
    await usuario.click(perfil.getByRole('button', { name: 'Confirmar bloqueo' }));
    expect(interruptor).toBeDisabled();
    expect(interruptor).toHaveAttribute('aria-busy', 'true');
    expect(interruptor).toHaveAttribute('aria-checked', 'false');
    terminar();
    expect(await screen.findByText(/Cuenta bloqueada\./)).toBeInTheDocument();
  });

  it('si bloquear falla, el error sale junto al motivo (no arriba) y el interruptor sigue «false»', async () => {
    const ERROR = 'No pudimos completar esta acción. Revisa tu conexión e inténtalo de nuevo.';
    vi.mocked(cuentasAdmin.bloquearCuenta).mockRejectedValueOnce(new cuentasAdmin.ErrorCuentasAdmin(ERROR));
    const usuario = userEvent.setup();
    const perfil = await abrirPerfil(usuario);
    const interruptor = perfil.getByRole('switch', { name: /Bloquear usuario/ });
    await usuario.click(interruptor);
    const motivo = perfil.getByLabelText('Motivo del bloqueo');
    await usuario.type(motivo, 'Equipo no devuelto');
    await usuario.click(perfil.getByRole('button', { name: 'Confirmar bloqueo' }));
    const confirmar = perfil.getByRole('form', { name: 'Confirmar bloqueo' });
    expect(await within(confirmar).findByRole('alert')).toHaveTextContent(ERROR);
    expect(motivo).toHaveFocus();
    expect(motivo).toHaveValue('Equipo no devuelto');
    expect(interruptor).toHaveAttribute('aria-checked', 'false');
    // Arriba de la pestaña no aparece el aviso: la única alerta es la de la confirmación.
    const alertas = screen.getAllByRole('alert').filter((a) => a.textContent?.includes(ERROR));
    expect(alertas).toHaveLength(1);
    expect(confirmar).toContainElement(alertas[0]!);
  });

  it('si otro administrador ya la bloqueó, el aviso va arriba y sobrevive a la recarga que quita la tarjeta', async () => {
    vi.mocked(cuentasAdmin.bloquearCuenta).mockImplementationOnce(async () => {
      base.habilitado = base.habilitado.filter((x) => x.id !== 'h1'); // la recarga ya no la trae
      throw new cuentasAdmin.ErrorCuentasAdmin(cuentasAdmin.MENSAJE_YA_REVISADA);
    });
    const usuario = userEvent.setup();
    const perfil = await abrirPerfil(usuario);
    await usuario.click(perfil.getByRole('switch', { name: /Bloquear usuario/ }));
    await usuario.type(perfil.getByLabelText('Motivo del bloqueo'), 'Equipo no devuelto');
    await usuario.click(perfil.getByRole('button', { name: 'Confirmar bloqueo' }));
    await waitFor(() => expect(screen.queryByRole('article', { name: 'Persona h1' })).toBeNull());
    expect(screen.getByRole('alert')).toHaveTextContent(cuentasAdmin.MENSAJE_YA_REVISADA);
  });

  it('si desbloquear falla en la tarjeta, el error sale junto a la confirmación', async () => {
    vi.mocked(cuentasAdmin.desbloquearCuenta).mockRejectedValueOnce(new cuentasAdmin.ErrorCuentasAdmin('No tienes permiso para esta acción.'));
    const usuario = userEvent.setup();
    abrir();
    await screen.findByRole('article', { name: 'Persona p1' });
    await usuario.click(screen.getByRole('button', { name: 'Bloqueadas' }));
    const t = await screen.findByRole('article', { name: 'Persona d1' });
    await usuario.click(within(t).getByRole('button', { name: 'Desbloquear la cuenta de Persona d1' }));
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar desbloqueo' }));
    expect(await within(t).findByRole('alert')).toHaveTextContent('No tienes permiso para esta acción.');
  });

  it('el chip «Bloqueadas» lista las deshabilitadas con su motivo y permite desbloquear', async () => {
    const usuario = userEvent.setup();
    abrir();
    await screen.findByRole('article', { name: 'Persona p1' });
    const chips = within(screen.getByRole('list', { name: 'Filtrar cuentas por estado' })).getAllByRole('button').map((b) => b.textContent);
    expect(chips).toEqual(['Pendientes', 'Habilitadas', 'Rechazadas', 'Bloqueadas', 'Esperando primer ingreso']);
    await usuario.click(screen.getByRole('button', { name: 'Bloqueadas' }));
    const t = await screen.findByRole('article', { name: 'Persona d1' });
    expect(within(t).getByText('Bloqueada')).toBeInTheDocument();
    expect(within(t).getByText('Equipo no devuelto')).toBeInTheDocument();
    await usuario.click(within(t).getByRole('button', { name: 'Desbloquear la cuenta de Persona d1' }));
    await usuario.click(within(t).getByRole('button', { name: 'Confirmar desbloqueo' }));
    expect(cuentasAdmin.desbloquearCuenta).toHaveBeenCalledWith('d1');
    expect(await screen.findByText('Cuenta desbloqueada. Ya puede volver a solicitar equipos.')).toBeInTheDocument();
    expect(await screen.findByText('No hay cuentas bloqueadas.')).toBeInTheDocument();
  });

  it('una cuenta pendiente no muestra el interruptor', async () => {
    const usuario = userEvent.setup();
    abrir();
    const t = await screen.findByRole('article', { name: 'Persona p1' });
    await usuario.click(within(t).getByRole('button', { name: 'Ver perfil de Persona p1' }));
    expect(await within(t).findByText('Solo se puede bloquear una cuenta habilitada.')).toBeInTheDocument();
    expect(within(t).queryByRole('switch')).toBeNull();
  });
});
