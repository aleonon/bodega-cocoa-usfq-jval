// CA-7.1: ícono del carrito con la suma de cantidades en la barra. Se simula SOLO el
// cliente de Supabase: así se prueba el api/carrito.ts real (contarCarrito y el aviso
// «el carrito cambió» de agregarAlCarrito / quitarDelCarrito / cambiarCantidad).
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agregarAlCarrito, cambiarCantidad, enviarSolicitud, obtenerCarrito, quitarDelCarrito } from '../api/carrito';
import * as cuenta from '../api/cuenta';
import type { Perfil } from '../api/cuenta';
import { rutas } from '../rutas';
import { fijarEscritorio } from './configuracion';

// Cliente de Supabase simulado (las pruebas no importan el cliente: solo src/api/ lo usa).
const supabase = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('../api/supabase', () => ({ supabase }));
vi.mock('../api/catalogo', async (original) => {
  const real = await original<typeof import('../api/catalogo')>();
  return { ...real, listarProductos: vi.fn(async () => []), listarKits: vi.fn(async () => []) };
});
vi.mock('../api/cuenta', async (original) => {
  const real = await original<typeof import('../api/cuenta')>();
  return {
    ...real,
    obtenerSesion: vi.fn(async () => ({ id: 'u1', correo: 'ana@estud.usfq.edu.ec' })),
    escucharSesion: vi.fn(() => () => {}),
    obtenerMiPerfil: vi.fn(),
  };
});

const perfil = (cambios: Partial<Perfil> = {}): Perfil => ({
  id: 'u1', correo: 'ana@estud.usfq.edu.ec', nombre: 'Ana Pérez', carrera: 'Cine',
  tipo: 'estudiante', estado: 'habilitado', motivoRechazo: null, ...cambios,
});
const enMinutos = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

/** Lo que devuelve la lectura de carts + cart_items (contarCarrito). */
let filaCarts: { expires_at: string; cart_items: { quantity: number }[] } | null;
const consultas: { tabla: string; filtro: [string, unknown] | null }[] = [];

/** Respuesta de add_to_cart / remove_from_cart / get_cart con estas cantidades. */
const jsonCarrito = (cantidades: number[]) => ({
  aviso: null,
  cart: {
    id: 1, start_at: null, end_at: null, created_at: enMinutos(0), expires_at: enMinutos(60),
    items: cantidades.map((q, i) => ({ product_id: i + 1, kit_id: null, name: `Equipo ${i + 1}`, quantity: q })),
  },
});

beforeEach(() => {
  filaCarts = null;
  consultas.length = 0;
  vi.mocked(cuenta.obtenerSesion).mockResolvedValue({ id: 'u1', correo: 'ana@estud.usfq.edu.ec' });
  vi.mocked(cuenta.obtenerMiPerfil).mockResolvedValue(perfil());
  vi.mocked(supabase.rpc).mockReset();
  vi.mocked(supabase.from).mockReset().mockImplementation(((tabla: string) => {
    const c = { tabla, filtro: null as [string, unknown] | null };
    consultas.push(c);
    const cadena = {
      select: () => cadena,
      eq: (col: string, valor: unknown) => { c.filtro = [col, valor]; return cadena; },
      maybeSingle: async () => ({ data: filaCarts, error: null }),
    };
    return cadena;
  }));
});
afterEach(() => vi.useRealTimers());

const conUnidades = (...cantidades: number[]) => {
  filaCarts = { expires_at: enMinutos(60), cart_items: cantidades.map((quantity) => ({ quantity })) };
};

async function abrir() {
  render(<RouterProvider router={createMemoryRouter(rutas, { initialEntries: ['/'] })} />);
  await screen.findByRole('heading', { level: 1 });
}
const navegacion = () => within(screen.getByRole('navigation', { name: 'Principal' }));
const enlaceCarrito = () => navegacion().getByRole('link', { name: /^Carrito/ });

describe('CA-7.1 · número de equipos en la barra', () => {
  it('con el carrito vacío no muestra número', async () => {
    conUnidades();
    await abrir();
    await waitFor(() => expect(consultas).toHaveLength(1));
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito');
    expect(enlaceCarrito()).toHaveTextContent(/^Carrito$/);
  });

  it('sin carrito (0) tampoco muestra número', async () => {
    await abrir();
    await waitFor(() => expect(consultas).toHaveLength(1));
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito');
  });

  it('cuenta solo el carrito propio (filtra por la persona con sesión)', async () => {
    conUnidades(1);
    await abrir();
    await waitFor(() => expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 1 equipo'));
    expect(consultas[0]).toEqual({ tabla: 'carts', filtro: ['user_id', 'u1'] });
    expect(supabase.rpc).not.toHaveBeenCalled(); // no usa get_cart: no le roba el aviso a /carrito
  });

  it('1 → «1» y «Carrito, 1 equipo»', async () => {
    conUnidades(1);
    await abrir();
    await waitFor(() => expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 1 equipo'));
    expect(enlaceCarrito()).toHaveTextContent(/^Carrito1$/);
  });

  it('suma cantidades, no líneas: 2 + 1 → «Carrito, 3 equipos»', async () => {
    conUnidades(2, 1);
    await abrir();
    await waitFor(() => expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 3 equipos'));
    expect(enlaceCarrito()).toHaveTextContent(/^Carrito3$/);
  });

  it('99 → «99»', async () => {
    conUnidades(50, 49);
    await abrir();
    await waitFor(() => expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 99 equipos'));
    expect(enlaceCarrito()).toHaveTextContent(/^Carrito99$/);
  });

  it('100 → «99+», y la etiqueta dice el número real', async () => {
    conUnidades(60, 40);
    await abrir();
    await waitFor(() => expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 100 equipos'));
    expect(enlaceCarrito()).toHaveTextContent(/^Carrito99\+$/);
  });
});

describe('CA-7.1 · se actualiza sin recargar', () => {
  it('al agregar desde cualquier parte (agregarAlCarrito, el que usa useAgregarAlCarrito) sube', async () => {
    conUnidades(1);
    await abrir();
    await waitFor(() => expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 1 equipo'));
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: jsonCarrito([1, 2]), error: null } as never);
    await act(async () => { expect(await agregarAlCarrito({ productoId: 2, cantidad: 2 })).toEqual({ ok: true }); });
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 3 equipos');
    expect(consultas).toHaveLength(1); // usa la respuesta de la base; no vuelve a contar
  });

  it('si agregar falla, el número no cambia', async () => {
    conUnidades(1);
    await abrir();
    await waitFor(() => expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 1 equipo'));
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: null, error: { code: '22023', message: 'Solo hay 1 unidad de este equipo.' } } as never);
    await act(async () => { await agregarAlCarrito({ productoId: 1, cantidad: 1 }); });
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 1 equipo');
  });

  it('al quitar baja, y al quedar vacío desaparece el número', async () => {
    conUnidades(2, 1);
    await abrir();
    await waitFor(() => expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 3 equipos'));
    const linea = { productoId: 1, kitId: null, nombre: 'Equipo 1', cantidad: 2 };
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: jsonCarrito([1]), error: null } as never);
    await act(async () => { await quitarDelCarrito(linea); });
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 1 equipo');
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: { cart: null, aviso: null }, error: null } as never);
    await act(async () => { await quitarDelCarrito({ ...linea, productoId: 2, cantidad: 1 }); });
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito');
  });

  it('al cambiar una cantidad se actualiza', async () => {
    conUnidades(1);
    await abrir();
    await waitFor(() => expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 1 equipo'));
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: jsonCarrito([4]), error: null } as never);
    await act(async () => { await cambiarCantidad({ productoId: 1, kitId: null, nombre: 'Equipo 1', cantidad: 1 }, 4); });
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 4 equipos');
  });

  it('al enviar la solicitud el número desaparece', async () => {
    conUnidades(2, 1);
    await abrir();
    await waitFor(() => expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 3 equipos'));
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: { ok: true, request_id: 9, aviso: null }, error: null } as never);
    await act(async () => { await enviarSolicitud('Documental para Cine'); });
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito');
  });

  it('si al enviar la base dice que el carrito venció, el número también desaparece', async () => {
    conUnidades(2);
    await abrir();
    await waitFor(() => expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 2 equipos'));
    vi.mocked(supabase.rpc).mockResolvedValueOnce(
      { data: { ok: false, request_id: null, aviso: 'Tu carrito venció. Vuelve a armarlo.' }, error: null } as never);
    await act(async () => { expect((await enviarSolicitud('Documental')).tipo).toBe('vencido'); });
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito');
  });

  it('si enviar falla (equipo no disponible), el número se queda', async () => {
    conUnidades(2);
    await abrir();
    await waitFor(() => expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 2 equipos'));
    vi.mocked(supabase.rpc).mockResolvedValueOnce(
      { data: null, error: { code: 'P0001', message: 'Ese equipo ya no está disponible en esas fechas. Equipo: Zoom H6.' } } as never);
    await act(async () => { await enviarSolicitud('Documental').catch(() => undefined); });
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 2 equipos');
  });

  it('cuando /carrito recibe «Tu carrito venció» (get_cart), el número desaparece y el aviso le llega a quien lo pidió', async () => {
    conUnidades(2);
    await abrir();
    await waitFor(() => expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 2 equipos'));
    vi.mocked(supabase.rpc).mockResolvedValueOnce(
      { data: { cart: null, aviso: 'Tu carrito venció. Vuelve a armarlo.' }, error: null } as never);
    let r: Awaited<ReturnType<typeof obtenerCarrito>> | undefined;
    await act(async () => { r = await obtenerCarrito(); });
    expect(r).toEqual({ carrito: null, aviso: 'Tu carrito venció. Vuelve a armarlo.' });
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito');
  });

  it('una cuenta lenta que llega después de agregar no pisa el número nuevo', async () => {
    let soltar!: () => void;
    vi.mocked(supabase.from).mockImplementation((() => {
      consultas.push({ tabla: 'carts', filtro: null });
      const cadena = {
        select: () => cadena,
        eq: () => cadena,
        maybeSingle: () => new Promise((ok) => {
          soltar = () => ok({ data: { expires_at: enMinutos(60), cart_items: [{ quantity: 1 }] }, error: null });
        }),
      };
      return cadena;
    }));
    await abrir();
    await waitFor(() => expect(consultas).toHaveLength(1));
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: jsonCarrito([5]), error: null } as never);
    await act(async () => { await agregarAlCarrito({ productoId: 1, cantidad: 5 }); });
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 5 equipos');
    await act(async () => { soltar(); });
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 5 equipos');
  });

  it('al vencer el carrito (60 min) el número desaparece solo', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    filaCarts = { expires_at: new Date(Date.now() + 2_000).toISOString(), cart_items: [{ quantity: 3 }] };
    await abrir();
    await waitFor(() => expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 3 equipos'));
    act(() => { vi.advanceTimersByTime(2_500); });
    await waitFor(() => expect(enlaceCarrito()).toHaveAccessibleName('Carrito'));
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('un carrito que ya venció en la base no cuenta', async () => {
    filaCarts = { expires_at: enMinutos(-1), cart_items: [{ quantity: 5 }] };
    await abrir();
    await waitFor(() => expect(consultas).toHaveLength(1));
    await act(async () => {});
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito');
  });
});

describe('CA-7.1 · solo con cuenta habilitada', () => {
  it('sin sesión no aparece número ni se consulta el carrito', async () => {
    vi.mocked(cuenta.obtenerSesion).mockResolvedValue(null);
    conUnidades(3);
    await abrir();
    await act(async () => {});
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito');
    expect(consultas).toHaveLength(0);
  });

  it('con la cuenta pendiente no aparece número ni se consulta el carrito', async () => {
    vi.mocked(cuenta.obtenerMiPerfil).mockResolvedValue(perfil({ estado: 'pendiente' }));
    conUnidades(3);
    await abrir();
    await screen.findByRole('link', { name: 'Ana Pérez, mi cuenta' });
    await act(async () => {});
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito');
    expect(consultas).toHaveLength(0);
  });

  it('con la cuenta pendiente, un aviso de cambio (por ejemplo, de otra sesión) no muestra número', async () => {
    vi.mocked(cuenta.obtenerMiPerfil).mockResolvedValue(perfil({ estado: 'pendiente' }));
    await abrir();
    await screen.findByRole('link', { name: 'Ana Pérez, mi cuenta' });
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: jsonCarrito([2]), error: null } as never);
    await act(async () => { await agregarAlCarrito({ productoId: 1, cantidad: 2 }); });
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito');
  });
});

describe('CA-7.1 · menú móvil (390 px)', () => {
  it('con el menú cerrado el botón lo anuncia; al abrirlo, el enlace muestra el número', async () => {
    fijarEscritorio(false);
    conUnidades(2, 1);
    const usuario = userEvent.setup();
    await abrir();
    const boton = await screen.findByRole('button', { name: 'Menú, 3 equipos en el carrito' });
    expect(boton).toHaveTextContent(/^Menú3$/);
    await usuario.click(boton);
    expect(screen.getByRole('button', { name: 'Menú' })).toHaveAttribute('aria-expanded', 'true');
    expect(enlaceCarrito()).toHaveAccessibleName('Carrito, 3 equipos');
    expect(enlaceCarrito()).toHaveTextContent(/^Carrito3$/);
  });
});
