// Acceso y estados de cuenta (CA-1.1 a CA-1.4), guardas de ruta y salir, con la API simulada.
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as catalogo from '../api/catalogo';
import * as carrito from '../api/carrito';
import * as cuenta from '../api/cuenta';
import type { Perfil, Usuario } from '../api/cuenta';
import { rutas } from '../rutas';

vi.mock('../api/cuenta', async (original) => {
  const real = await original<typeof import('../api/cuenta')>();
  return {
    ...real, // esCorreoUsfq, MENSAJE_DOMINIO, ErrorCuenta… reales
    enviarCodigo: vi.fn(), verificarCodigo: vi.fn(), obtenerSesion: vi.fn(), escucharSesion: vi.fn(),
    obtenerMiPerfil: vi.fn(), guardarNombreCarrera: vi.fn(), salir: vi.fn(),
  };
});
vi.mock('../api/catalogo', async (original) => {
  const real = await original<typeof import('../api/catalogo')>();
  return {
    ErrorCatalogo: real.ErrorCatalogo,
    listarProductos: vi.fn(async () => [{ id: 2, nombre: 'Tascam DR-40', slug: 'tascam-dr-40', categoria: 'Grabadoras y Mezcladoras', marca: 'TASCAM', imagenUrl: null, unidades: 9 }]),
    listarCategorias: vi.fn(async () => []),
    listarKits: vi.fn(async () => []),
    obtenerProducto: vi.fn(async () => null),
    obtenerKit: vi.fn(async () => null),
  };
});
// /admin ya es real: su API se simula para que ninguna prueba salga a la red.
vi.mock('../api/cuentasAdmin', async (original) => {
  const real = await original<typeof import('../api/cuentasAdmin')>();
  return { ...real, listarCuentas: vi.fn(async () => []), contarPendientes: vi.fn(async () => 0) };
});
vi.mock('../api/carrito', async (original) => {
  const real = await original<typeof import('../api/carrito')>();
  return { ...real, agregarAlCarrito: vi.fn(async () => ({ ok: true as const })), contarCarrito: vi.fn(async () => null) }; // sin llamar a Supabase
});

const USUARIO: Usuario = { id: 'u1', correo: 'ana@estud.usfq.edu.ec' };
const perfil = (cambios: Partial<Perfil> = {}): Perfil => ({
  id: 'u1', correo: 'ana@estud.usfq.edu.ec', nombre: 'Ana Pérez', carrera: 'Cine',
  tipo: 'estudiante', estado: 'habilitado', motivoRechazo: null, ...cambios,
});

let avisarSesion: (u: Usuario | null) => void = () => {};
let perfilActual: Perfil | null = null;

function sinSesion() {
  vi.mocked(cuenta.obtenerSesion).mockResolvedValue(null);
}
function conSesion(p: Perfil) {
  perfilActual = p;
  vi.mocked(cuenta.obtenerSesion).mockResolvedValue(USUARIO);
}

beforeEach(() => {
  vi.mocked(cuenta.escucharSesion).mockImplementation((cb) => { avisarSesion = cb; return () => {}; });
  vi.mocked(cuenta.obtenerMiPerfil).mockImplementation(async () => perfilActual);
  vi.mocked(cuenta.enviarCodigo).mockResolvedValue(undefined);
  vi.mocked(cuenta.salir).mockResolvedValue(true);
  // verifyOtp con éxito: Supabase avisa la nueva sesión por onAuthStateChange.
  vi.mocked(cuenta.verificarCodigo).mockImplementation(async () => { act(() => avisarSesion(USUARIO)); return USUARIO; });
  vi.mocked(carrito.agregarAlCarrito).mockClear();
  perfilActual = null;
  sinSesion();
});
afterEach(() => vi.useRealTimers());

function abrir(url: string) {
  const router = createMemoryRouter(rutas, { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return router;
}

async function pedirCodigo(usuario: ReturnType<typeof userEvent.setup>, correo = 'ana@estud.usfq.edu.ec') {
  await usuario.type(await screen.findByLabelText('Correo USFQ'), correo);
  await usuario.click(screen.getByRole('button', { name: 'Enviar código' }));
}
async function entrarCon(usuario: ReturnType<typeof userEvent.setup>, p: Perfil) {
  perfilActual = p;
  await pedirCodigo(usuario);
  await usuario.type(await screen.findByLabelText('Código de 6 dígitos'), '123456');
  await usuario.click(screen.getByRole('button', { name: 'Verificar y entrar' }));
}

describe('CA-1.1 · solo correos USFQ', () => {
  it('avisa antes de llamar a Supabase si el correo no es USFQ', async () => {
    const usuario = userEvent.setup();
    abrir('/entrar');
    await pedirCodigo(usuario, 'ana@gmail.com');
    expect(await screen.findByRole('alert')).toHaveTextContent('Usa tu correo USFQ (…@estud.usfq.edu.ec o …@usfq.edu.ec).');
    expect(cuenta.enviarCodigo).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Correo USFQ')).toHaveAttribute('aria-invalid', 'true');
  });

  it('si el servidor rechaza el alta (hook 403) muestra el mismo mensaje', async () => {
    vi.mocked(cuenta.enviarCodigo).mockRejectedValue(new cuenta.ErrorCuenta(cuenta.MENSAJE_DOMINIO));
    const usuario = userEvent.setup();
    abrir('/entrar');
    await pedirCodigo(usuario);
    expect(await screen.findByRole('alert')).toHaveTextContent(cuenta.MENSAJE_DOMINIO);
    expect(screen.queryByLabelText('Código de 6 dígitos')).toBeNull();
  });

  it('mientras envía, el botón queda en «cargando» y no se puede pulsar dos veces', async () => {
    let terminar!: () => void;
    vi.mocked(cuenta.enviarCodigo).mockReturnValue(new Promise<void>((r) => { terminar = r; }));
    const usuario = userEvent.setup();
    abrir('/entrar');
    await pedirCodigo(usuario);
    const boton = screen.getByRole('button', { name: 'Enviando código…' });
    expect(boton).toBeDisabled();
    expect(boton).toHaveAttribute('aria-busy', 'true');
    await usuario.click(boton);
    expect(cuenta.enviarCodigo).toHaveBeenCalledTimes(1);
    await act(async () => terminar());
    expect(await screen.findByLabelText('Código de 6 dígitos')).toBeInTheDocument();
  });
});

describe('CA-1.3 · código incorrecto o vencido', () => {
  it('muestra un mensaje genérico, permite reintentar y pedir otro código tras 60 s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const usuario = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    vi.mocked(cuenta.verificarCodigo).mockRejectedValueOnce(
      new cuenta.ErrorCuenta('El código no es correcto o ya venció. Revísalo o pide uno nuevo.'));
    abrir('/entrar');
    await pedirCodigo(usuario);

    const reenviar = await screen.findByRole('button', { name: /Enviar otro código en \d+ s/ });
    expect(reenviar).toBeDisabled();

    await usuario.type(screen.getByLabelText('Código de 6 dígitos'), '000000');
    await usuario.click(screen.getByRole('button', { name: 'Verificar y entrar' }));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('El código no es correcto o ya venció. Revísalo o pide uno nuevo.');
    expect(alerta).not.toHaveTextContent(/existe|registrad/i);

    // Un temporizador por segundo. A los 59 s sigue bloqueado; a los 60 s se habilita.
    for (let s = 0; s < 58; s++) act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByRole('button', { name: /Enviar otro código en \d+ s/ })).toBeDisabled();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByRole('button', { name: 'Enviar otro código en 1 s' })).toBeDisabled();
    act(() => vi.advanceTimersByTime(1000));
    await usuario.click(await screen.findByRole('button', { name: 'Enviar otro código' }));
    expect(cuenta.enviarCodigo).toHaveBeenCalledTimes(2);

    perfilActual = perfil({ estado: 'pendiente' });
    await usuario.clear(screen.getByLabelText('Código de 6 dígitos'));
    await usuario.type(screen.getByLabelText('Código de 6 dígitos'), '123456');
    await usuario.click(screen.getByRole('button', { name: 'Verificar y entrar' }));
    expect(await screen.findByText('Tu solicitud fue enviada a COCOA. Te avisaremos cuando tu cuenta esté habilitada.')).toBeInTheDocument();
  });
});

describe('CA-1.2 · estado de la cuenta tras verificar', () => {
  it('pendiente: mensaje de la spec', async () => {
    const usuario = userEvent.setup();
    abrir('/entrar');
    await entrarCon(usuario, perfil({ estado: 'pendiente' }));
    expect(await screen.findByText('Tu solicitud fue enviada a COCOA. Te avisaremos cuando tu cuenta esté habilitada.')).toBeInTheDocument();
    expect(cuenta.verificarCodigo).toHaveBeenCalledWith('ana@estud.usfq.edu.ec', '123456');
  });

  it('rechazado: muestra el motivo', async () => {
    const usuario = userEvent.setup();
    abrir('/entrar');
    await entrarCon(usuario, perfil({ estado: 'rechazado', motivoRechazo: 'No pertenece a COCOA' }));
    expect(await screen.findByRole('heading', { name: 'COCOA no aprobó tu cuenta' })).toBeInTheDocument();
    expect(screen.getByText('No pertenece a COCOA')).toBeInTheDocument();
  });

  it('deshabilitado: aviso con contacto de COCOA', async () => {
    const usuario = userEvent.setup();
    abrir('/entrar');
    await entrarCon(usuario, perfil({ estado: 'deshabilitado', motivoRechazo: 'Equipo no devuelto' }));
    expect(await screen.findByRole('heading', { name: 'Tu cuenta está deshabilitada' })).toBeInTheDocument();
    expect(screen.getByText(/Acércate a la Bodega COCOA/)).toBeInTheDocument();
  });

  it('habilitado: entra a /catalogo', async () => {
    const usuario = userEvent.setup();
    const router = abrir('/entrar');
    await entrarCon(usuario, perfil());
    await waitFor(() => expect(router.state.location.pathname).toBe('/catalogo'));
  });

  it('administrador: ve el enlace a /admin y, al abrirlo, las pestañas «Cuentas», «Solicitudes» y «Kits»', async () => {
    const usuario = userEvent.setup();
    const router = abrir('/entrar');
    await entrarCon(usuario, perfil({ tipo: 'administrador' }));
    const enlace = await screen.findByRole('link', { name: 'Administración' });
    expect(enlace).toHaveAttribute('href', '/admin');
    await usuario.click(enlace);
    expect(await screen.findByRole('heading', { level: 1, name: 'Panel de administración' })).toBeInTheDocument();
    const pestanas = await screen.findAllByRole('tab');
    expect(pestanas.map((p) => p.textContent)).toEqual(['Cuentas', 'Solicitudes', 'Kits']);
    expect(screen.getByRole('tab', { name: 'Cuentas' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText('Próximamente')).toBeNull(); // ya no es la pantalla provisional
    expect(router.state.location.pathname).toBe('/admin');
  });

  it('sin nombre: pide nombre y carrera, guarda solo esas dos y luego muestra el estado', async () => {
    vi.mocked(cuenta.guardarNombreCarrera).mockImplementation(async () => { perfilActual = perfil({ estado: 'pendiente' }); });
    const usuario = userEvent.setup();
    abrir('/entrar');
    await entrarCon(usuario, perfil({ estado: 'pendiente', nombre: null, carrera: null }));
    const nombre = await screen.findByLabelText('Nombre y apellido');
    expect(nombre).toHaveAttribute('maxLength', '120');
    expect(screen.getByLabelText('Carrera o área')).toHaveAttribute('maxLength', '120');
    await usuario.type(nombre, 'Ana Pérez');
    await usuario.type(screen.getByLabelText('Carrera o área'), 'Cine');
    await usuario.click(screen.getByRole('button', { name: 'Guardar y continuar' }));
    expect(cuenta.guardarNombreCarrera).toHaveBeenCalledWith('u1', 'Ana Pérez', 'Cine');
    expect(await screen.findByText('Tu solicitud fue enviada a COCOA. Te avisaremos cuando tu cuenta esté habilitada.')).toBeInTheDocument();
  });
});

describe('CA-1.4 · «Agregar a mi solicitud» según la sesión', () => {
  it('sin sesión: aviso con «Iniciar sesión» que vuelve al equipo, y se cierra solo a los 8 s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const usuario = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    abrir('/catalogo?q=tascam');
    await usuario.click(await screen.findByRole('button', { name: 'Agregar a mi solicitud: Tascam DR-40' }));
    const region = document.querySelector('[data-avisos]') as HTMLElement;
    expect(region).toHaveAttribute('role', 'status');
    expect(region).toHaveTextContent('Inicia sesión para agregar equipos a tu solicitud.');
    expect(within(region).getByRole('link', { name: 'Iniciar sesión' }))
      .toHaveAttribute('href', `/entrar?volver=${encodeURIComponent('/catalogo?q=tascam')}`);
    expect(carrito.agregarAlCarrito).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1, name: 'Catálogo' })).toBeInTheDocument(); // no bloquea la página

    act(() => vi.advanceTimersByTime(7900));
    expect(region).toHaveTextContent('Inicia sesión para agregar equipos a tu solicitud.'); // sigue a los 7,9 s
    act(() => vi.advanceTimersByTime(100));
    expect(region).toBeEmptyDOMElement(); // se cierra a los 8 s
  });

  it('el aviso no se cierra mientras el foco está en él (tiempo para pulsar «Iniciar sesión»)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const usuario = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    abrir('/catalogo');
    await usuario.click(await screen.findByRole('button', { name: 'Agregar a mi solicitud: Tascam DR-40' }));
    const region = document.querySelector('[data-avisos]') as HTMLElement;
    act(() => within(region).getByRole('link', { name: 'Iniciar sesión' }).focus());
    act(() => vi.advanceTimersByTime(20_000));
    expect(region).toHaveTextContent('Inicia sesión para agregar equipos a tu solicitud.');
  });

  it('recorrido completo: aviso → «Iniciar sesión» → código → vuelve al catálogo filtrado', async () => {
    const usuario = userEvent.setup();
    const router = abrir('/catalogo?q=tascam');
    await usuario.click(await screen.findByRole('button', { name: 'Agregar a mi solicitud: Tascam DR-40' }));
    await usuario.click(within(document.querySelector('[data-avisos]') as HTMLElement).getByRole('link', { name: 'Iniciar sesión' }));
    await entrarCon(usuario, perfil());
    await waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe('/catalogo?q=tascam'));
  });

  it('tras entrar desde el aviso, regresa al equipo', async () => {
    const usuario = userEvent.setup();
    const router = abrir('/entrar?volver=%2Fcatalogo%2Ftascam-dr-40');
    await entrarCon(usuario, perfil());
    await waitFor(() => expect(router.state.location.pathname).toBe('/catalogo/tascam-dr-40'));
  });

  it('un ?volver= externo se ignora y lleva a /catalogo', async () => {
    const usuario = userEvent.setup();
    const router = abrir('/entrar?volver=%2F%2Fevil.example');
    await entrarCon(usuario, perfil());
    await waitFor(() => expect(router.state.location.pathname).toBe('/catalogo'));
  });

  it('cuenta pendiente: aviso de revisión sin llamar a nada', async () => {
    conSesion(perfil({ estado: 'pendiente' }));
    const usuario = userEvent.setup();
    abrir('/catalogo');
    await screen.findByRole('link', { name: 'Ana Pérez, mi cuenta' });
    await usuario.click(await screen.findByRole('button', { name: 'Agregar a mi solicitud: Tascam DR-40' }));
    expect(document.querySelector('[data-avisos]')).toHaveTextContent('Tu cuenta está en revisión; podrás solicitar cuando COCOA la habilite.');
    expect(carrito.agregarAlCarrito).not.toHaveBeenCalled();
  });

  it('cuenta habilitada: llama a agregarAlCarrito() y muestra su resultado', async () => {
    conSesion(perfil());
    const usuario = userEvent.setup();
    abrir('/catalogo');
    await screen.findByRole('link', { name: 'Ana Pérez, mi cuenta' });
    await usuario.click(await screen.findByRole('button', { name: 'Agregar a mi solicitud: Tascam DR-40' }));
    expect(carrito.agregarAlCarrito).toHaveBeenCalledWith({ productoId: 2, cantidad: 1 });
    await waitFor(() => expect(document.querySelector('[data-avisos]')).toHaveTextContent('Agregado a tu solicitud.'));
  });
});

describe('guardas de ruta (comodidad; la seguridad la impone la base)', () => {
  for (const ruta of ['/mi-cuenta', '/carrito', '/mis-solicitudes']) {
    it(`${ruta} sin sesión lleva a /entrar y luego vuelve`, async () => {
      const router = abrir(ruta);
      await screen.findByRole('heading', { level: 1, name: 'Entrar o registrarte' });
      expect(router.state.location.pathname).toBe('/entrar');
      expect(router.state.location.search).toBe(`?volver=${encodeURIComponent(ruta)}`);
    });
  }

  it('/admin para un estudiante redirige a / con aviso', async () => {
    conSesion(perfil());
    const router = abrir('/admin');
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(document.querySelector('[data-avisos]')).toHaveTextContent('Esa sección es solo para el personal de COCOA.');
    expect(screen.queryByRole('link', { name: 'Administración' })).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull(); // no ve las pestañas de administración
  });

  it('/admin sin sesión pide entrar y guarda la vuelta (CA-12.5)', async () => {
    const router = abrir('/admin');
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
    expect(router.state.location.search).toBe(`?volver=${encodeURIComponent('/admin')}`);
  });

  it('/mi-cuenta con sesión muestra los datos y el estado', async () => {
    conSesion(perfil({ estado: 'pendiente' }));
    abrir('/mi-cuenta');
    expect(await screen.findByRole('heading', { level: 1, name: 'Mi cuenta' })).toBeInTheDocument();
    expect(screen.getByText('ana@estud.usfq.edu.ec')).toBeInTheDocument();
    expect(screen.getByText('Tu solicitud fue enviada a COCOA. Te avisaremos cuando tu cuenta esté habilitada.')).toBeInTheDocument();
  });
});

describe('navbar y salir', () => {
  it('sin sesión muestra «Entrar»; con sesión, el nombre y «Salir», que limpia el estado', async () => {
    conSesion(perfil());
    const usuario = userEvent.setup();
    const router = abrir('/catalogo');
    expect(await screen.findByRole('link', { name: 'Ana Pérez, mi cuenta' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Entrar' })).toBeNull();
    await usuario.click(screen.getByRole('button', { name: 'Salir' }));
    expect(cuenta.salir).toHaveBeenCalled();
    expect(await screen.findByRole('link', { name: 'Entrar' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /mi cuenta/ })).toBeNull();
    expect(router.state.location.pathname).toBe('/');
  });

  it('sin perfil devuelto por la base no se permite solicitar (el permiso no sale del navegador)', async () => {
    vi.mocked(cuenta.obtenerSesion).mockResolvedValue(USUARIO);
    perfilActual = null; // la base no devolvió perfil
    const usuario = userEvent.setup();
    abrir('/catalogo');
    await usuario.click(await screen.findByRole('button', { name: 'Agregar a mi solicitud: Tascam DR-40' }));
    expect(carrito.agregarAlCarrito).not.toHaveBeenCalled();
  });
});

void catalogo;

describe('salir cuando el servidor no responde', () => {
  it('si solo se cerró en este equipo, lo avisa; si falla del todo, la sesión sigue', async () => {
    conSesion(perfil());
    vi.mocked(cuenta.salir).mockResolvedValueOnce(false);
    const usuario = userEvent.setup();
    abrir('/catalogo');
    await usuario.click(await screen.findByRole('button', { name: 'Salir' }));
    expect(await screen.findByRole('link', { name: 'Entrar' })).toBeInTheDocument();
    expect(document.querySelector('[data-avisos]')).toHaveTextContent('Cerramos tu sesión en este equipo.');
  });

  it('si no se pudo cerrar, la persona sigue dentro y ve el error', async () => {
    conSesion(perfil());
    vi.mocked(cuenta.salir).mockRejectedValueOnce(new cuenta.ErrorCuenta('No pudimos cerrar tu sesión. Inténtalo de nuevo.'));
    const usuario = userEvent.setup();
    abrir('/catalogo');
    await usuario.click(await screen.findByRole('button', { name: 'Salir' }));
    await waitFor(() => expect(document.querySelector('[data-avisos]')).toHaveTextContent('No pudimos cerrar tu sesión.'));
    expect(screen.getByRole('link', { name: 'Ana Pérez, mi cuenta' })).toBeInTheDocument();
  });
});
