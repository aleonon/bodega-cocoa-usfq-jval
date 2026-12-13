// «Crear cuenta» por preautorización en /admin (CA-8.1, CA-8.6), con la API simulada.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as cuentasAdmin from '../api/cuentasAdmin';
import * as cuenta from '../api/cuenta';
import { rutas } from '../rutas';

vi.mock('../api/cuentasAdmin', async (original) => {
  const real = await original<typeof import('../api/cuentasAdmin')>();
  return {
    ...real,
    listarCuentas: vi.fn(async () => []), contarPendientes: vi.fn(async () => 0),
    listarPreautorizadas: vi.fn(), crearCuenta: vi.fn(), revocarPreautorizacion: vi.fn(),
    promediosCalificacion: vi.fn(async () => new Map()),
  };
});
vi.mock('../api/cuenta', async (original) => {
  const real = await original<typeof import('../api/cuenta')>();
  return { ...real, obtenerSesion: vi.fn(), escucharSesion: vi.fn(() => () => {}), obtenerMiPerfil: vi.fn() };
});
vi.mock('../api/solicitudes', async (original) => {
  const real = await original<typeof import('../api/solicitudes')>();
  return { ...real, listarSolicitudesAdmin: vi.fn(async () => []) };
});

const perfil = (tipo: 'administrador' | 'estudiante') => ({
  id: 'u1', correo: 'zz-prueba@usfq.edu.ec', nombre: 'Persona', carrera: 'COCOA', tipo, estado: 'habilitado' as const, motivoRechazo: null,
});

beforeEach(() => {
  vi.mocked(cuenta.obtenerSesion).mockResolvedValue({ id: 'u1', correo: 'zz-prueba@usfq.edu.ec' });
  vi.mocked(cuenta.obtenerMiPerfil).mockResolvedValue(perfil('administrador'));
  vi.mocked(cuentasAdmin.crearCuenta).mockReset().mockResolvedValue('preautorizada');
  vi.mocked(cuentasAdmin.revocarPreautorizacion).mockReset().mockResolvedValue();
  vi.mocked(cuentasAdmin.listarPreautorizadas).mockReset().mockResolvedValue([
    { correo: 'zz-nueva@estud.usfq.edu.ec', nombre: 'Ana Nueva', creadaEn: '2026-12-12T15:00:00Z' },
  ]);
});

function abrir(url = '/admin') {
  const router = createMemoryRouter(rutas, { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return router;
}
async function abrirFormulario(usuario: ReturnType<typeof userEvent.setup>) {
  abrir();
  await usuario.click(await screen.findByRole('button', { name: 'Crear cuenta' }));
  return within(screen.getByRole('form', { name: 'Crear cuenta' }));
}

describe('CA-8.1 · formulario «Crear cuenta»', () => {
  it('abre en la misma página, con foco en el correo; Enter envía y se muestra el mensaje', async () => {
    const usuario = userEvent.setup();
    const f = await abrirFormulario(usuario);
    expect(f.getByLabelText('Correo USFQ')).toHaveFocus();
    expect(screen.queryByRole('dialog')).toBeNull(); // sin modal
    await usuario.type(f.getByLabelText('Correo USFQ'), 'zz-nueva@estud.usfq.edu.ec');
    await usuario.type(f.getByLabelText('Nombre y apellido'), 'Ana Nueva{Enter}');
    expect(cuentasAdmin.crearCuenta).toHaveBeenCalledWith('zz-nueva@estud.usfq.edu.ec', 'Ana Nueva');
    expect(await screen.findByText('Cuenta creada. Dile a la persona que entre con su correo USFQ y su código.')).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Crear cuenta' })).toBeNull();
  });

  it('correo no USFQ: error junto al campo y no llama a la base', async () => {
    const usuario = userEvent.setup();
    const f = await abrirFormulario(usuario);
    await usuario.type(f.getByLabelText('Correo USFQ'), 'alguien@gmail.com');
    await usuario.type(f.getByLabelText('Nombre y apellido'), 'Alguien');
    await usuario.click(f.getByRole('button', { name: 'Crear cuenta' }));
    expect(f.getByRole('alert')).toHaveTextContent('Usa tu correo USFQ');
    expect(f.getByLabelText('Correo USFQ')).toHaveAttribute('aria-invalid', 'true');
    expect(f.getByLabelText('Correo USFQ')).toHaveFocus();
    expect(cuentasAdmin.crearCuenta).not.toHaveBeenCalled();
  });

  it('CA-8.6: nombre de solo espacios, tabuladores o saltos de línea se rechaza', async () => {
    const usuario = userEvent.setup();
    const f = await abrirFormulario(usuario);
    await usuario.type(f.getByLabelText('Correo USFQ'), 'zz-x@usfq.edu.ec');
    await usuario.click(f.getByLabelText('Nombre y apellido'));
    await usuario.paste(' \t\n ');
    await usuario.click(f.getByRole('button', { name: 'Crear cuenta' }));
    expect(f.getByRole('alert')).toHaveTextContent('Escribe el nombre de la persona.');
    expect(f.getByLabelText('Nombre y apellido')).toHaveAttribute('aria-invalid', 'true');
    expect(cuentasAdmin.crearCuenta).not.toHaveBeenCalled();
  });

  it('duplicado: el error de la base sobre el correo aparece junto al correo', async () => {
    vi.mocked(cuentasAdmin.crearCuenta).mockRejectedValue(
      new cuentasAdmin.ErrorCuentasAdmin('Ese correo ya está preautorizado y espera su primer ingreso.'));
    const usuario = userEvent.setup();
    const f = await abrirFormulario(usuario);
    await usuario.type(f.getByLabelText('Correo USFQ'), 'zz-nueva@estud.usfq.edu.ec');
    await usuario.type(f.getByLabelText('Nombre y apellido'), 'Ana{Enter}');
    expect(await f.findByRole('alert')).toHaveTextContent('Ese correo ya está preautorizado');
    expect(f.getByLabelText('Correo USFQ')).toHaveAttribute('aria-invalid', 'true');
  });

  it('si la persona ya estaba pendiente, el mensaje dice que quedó habilitada', async () => {
    vi.mocked(cuentasAdmin.crearCuenta).mockResolvedValue('habilitada');
    const usuario = userEvent.setup();
    const f = await abrirFormulario(usuario);
    await usuario.type(f.getByLabelText('Correo USFQ'), 'zz-pend@estud.usfq.edu.ec');
    await usuario.type(f.getByLabelText('Nombre y apellido'), 'Pepe{Enter}');
    expect(await screen.findByText(/su cuenta quedó habilitada/)).toBeInTheDocument();
  });

  it('mientras envía no se puede volver a enviar', async () => {
    let terminar!: (r: 'preautorizada') => void;
    vi.mocked(cuentasAdmin.crearCuenta).mockReturnValue(new Promise((r) => { terminar = r; }));
    const usuario = userEvent.setup();
    const f = await abrirFormulario(usuario);
    await usuario.type(f.getByLabelText('Correo USFQ'), 'zz-x@usfq.edu.ec');
    await usuario.type(f.getByLabelText('Nombre y apellido'), 'X{Enter}');
    await usuario.keyboard('{Enter}');
    expect(f.getByRole('button', { name: 'Creando…' })).toBeDisabled();
    expect(cuentasAdmin.crearCuenta).toHaveBeenCalledTimes(1);
    terminar('preautorizada');
    expect(await screen.findByText(/Cuenta creada/)).toBeInTheDocument();
  });

  it('«Cancelar» cierra el formulario sin llamar', async () => {
    const usuario = userEvent.setup();
    const f = await abrirFormulario(usuario);
    await usuario.click(f.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('form', { name: 'Crear cuenta' })).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Crear cuenta' })).toHaveFocus()); // el foco vuelve
    expect(cuentasAdmin.crearCuenta).not.toHaveBeenCalled();
  });
});

describe('CA-8.1 · chip «Esperando primer ingreso»', () => {
  it('lista las preautorizaciones y «Revocar» la quita con aviso', async () => {
    const usuario = userEvent.setup();
    abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Esperando primer ingreso' }));
    const t = await screen.findByRole('article', { name: 'Ana Nueva' });
    expect(within(t).getByText('zz-nueva@estud.usfq.edu.ec')).toBeInTheDocument();
    expect(within(t).getByText('Esperando primer ingreso')).toBeInTheDocument();
    await usuario.click(within(t).getByRole('button', { name: 'Revocar la preautorización de Ana Nueva' }));
    expect(cuentasAdmin.revocarPreautorizacion).toHaveBeenCalledWith('zz-nueva@estud.usfq.edu.ec');
    expect(await screen.findByText('Se revocó la preautorización de zz-nueva@estud.usfq.edu.ec.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('article', { name: 'Ana Nueva' })).toBeNull());
  });

  it('vacío y error con «Reintentar»', async () => {
    const usuario = userEvent.setup();
    vi.mocked(cuentasAdmin.listarPreautorizadas)
      .mockRejectedValueOnce(new cuentasAdmin.ErrorCuentasAdmin('No pudimos cargar las cuentas. Revisa tu conexión e inténtalo de nuevo.'))
      .mockResolvedValueOnce([]);
    abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Esperando primer ingreso' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar las cuentas.');
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('No hay cuentas esperando su primer ingreso.')).toBeInTheDocument();
  });

  it('al crear una cuenta con ese chip abierto, la lista se recarga', async () => {
    const usuario = userEvent.setup();
    abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Esperando primer ingreso' }));
    await screen.findByRole('article', { name: 'Ana Nueva' });
    vi.mocked(cuentasAdmin.listarPreautorizadas).mockResolvedValue([
      { correo: 'zz-nueva@estud.usfq.edu.ec', nombre: 'Ana Nueva', creadaEn: '2026-12-12T15:00:00Z' },
      { correo: 'zz-otra@usfq.edu.ec', nombre: 'Otra Persona', creadaEn: '2026-12-12T16:00:00Z' },
    ]);
    await usuario.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    const f = within(screen.getByRole('form', { name: 'Crear cuenta' }));
    await usuario.type(f.getByLabelText('Correo USFQ'), 'zz-otra@usfq.edu.ec');
    await usuario.type(f.getByLabelText('Nombre y apellido'), 'Otra Persona{Enter}');
    expect(await screen.findByRole('article', { name: 'Otra Persona' })).toBeInTheDocument();
  });
});

describe('un estudiante nunca ve esta pantalla', () => {
  it('/admin lo redirige y no hay «Crear cuenta»', async () => {
    vi.mocked(cuenta.obtenerMiPerfil).mockResolvedValue(perfil('estudiante'));
    const router = abrir();
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(screen.queryByRole('button', { name: 'Crear cuenta' })).toBeNull();
    expect(cuentasAdmin.crearCuenta).not.toHaveBeenCalled();
  });
});
