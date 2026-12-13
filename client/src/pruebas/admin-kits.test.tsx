// Pestaña «Kits» de /admin (CA-11.1 a CA-11.4): lista, nuevo, editar, + y −, quitar,
// errores junto al campo, doble clic, archivar y restaurar. API simulada: nada sale a la red.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as kitsAdmin from '../api/kitsAdmin';
import type { KitAdmin } from '../api/kitsAdmin';
import { rutas } from '../rutas';

vi.mock('../api/carrito', async (original) => {
  const real = await original<typeof import('../api/carrito')>();
  return { ...real, contarCarrito: vi.fn(async () => null) };
});
vi.mock('../api/cuentasAdmin', async (original) => {
  const real = await original<typeof import('../api/cuentasAdmin')>();
  return { ...real, contarPendientes: vi.fn(async () => 0), listarCuentas: vi.fn(async () => []), promediosCalificacion: vi.fn(async () => new Map()) };
});
vi.mock('../api/kitsAdmin', async (original) => {
  const real = await original<typeof import('../api/kitsAdmin')>();
  return { ...real, listarKitsAdmin: vi.fn(), guardarKit: vi.fn(), archivarKit: vi.fn(), buscarEquipos: vi.fn() };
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

const kitDe = (id: number, nombre: string, cambios: Partial<KitAdmin> = {}): KitAdmin => ({
  id, nombre, slug: `kit-${id}`, descripcion: null, imagenUrl: null, archivado: false, archivadoEl: null,
  componentes: [{ productId: 5, producto: 'Avenger Steel Baby Stand', cantidad: 2 }], ...cambios,
});

let base: KitAdmin[];

beforeEach(() => {
  base = [kitDe(1, 'Kit Entrevista'), kitDe(2, 'Kit Viejo', { archivado: true, archivadoEl: '2026-12-10T15:00:00Z' })];
  vi.mocked(kitsAdmin.listarKitsAdmin).mockReset().mockImplementation(async () => base.map((k) => ({ ...k })));
  vi.mocked(kitsAdmin.guardarKit).mockReset().mockImplementation(async (id, nombre, _d, comps) => {
    const nuevo = kitDe(id ?? 99, nombre.trim(), {
      componentes: comps.map((c) => ({ productId: c.productId, producto: `Equipo ${c.productId}`, cantidad: c.cantidad })) });
    base = id ? base.map((k) => (k.id === id ? nuevo : k)) : [...base, nuevo];
    return { id: nuevo.id, slug: nuevo.slug };
  });
  vi.mocked(kitsAdmin.archivarKit).mockReset().mockImplementation(async (id, archivar) => {
    base = base.map((k) => (k.id === id ? { ...k, archivado: archivar, archivadoEl: archivar ? '2026-12-13T15:00:00Z' : null } : k));
  });
  vi.mocked(kitsAdmin.buscarEquipos).mockReset().mockResolvedValue([
    { id: 10, nombre: 'Tascam DR-40X', categoria: 'Audio' }, { id: 1, nombre: 'Softbox 60', categoria: 'Luces' }]);
});

function abrir(url = '/admin?pestana=kits') {
  render(<RouterProvider router={createMemoryRouter(rutas, { initialEntries: [url] })} />);
}
async function buscarYAgregar(usuario: ReturnType<typeof userEvent.setup>, texto: string, nombre: string) {
  await usuario.type(screen.getByLabelText('Buscar equipo'), texto);
  await usuario.click(await screen.findByRole('button', { name: `Agregar ${nombre} al kit` }));
}

describe('CA-11.1 · pestaña «Kits»', () => {
  it('?pestana=kits abre la pestaña y lista solo los kits activos; «Archivados» muestra los otros', async () => {
    const usuario = userEvent.setup();
    abrir();
    expect(await screen.findByRole('tab', { name: 'Kits' })).toHaveAttribute('aria-selected', 'true');
    const t = await screen.findByRole('article', { name: 'Kit Entrevista' });
    expect(within(t).getByText('2 × Avenger Steel Baby Stand')).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Kit Viejo' })).not.toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Archivados (1)' }));
    expect(screen.getByRole('article', { name: 'Kit Viejo' })).toBeInTheDocument();
  });

  it('error al cargar con «Reintentar» y vacío con su mensaje', async () => {
    const usuario = userEvent.setup();
    vi.mocked(kitsAdmin.listarKitsAdmin).mockRejectedValueOnce(new kitsAdmin.ErrorKitsAdmin('No pudimos cargar los kits.'));
    abrir();
    expect(await screen.findByText('No pudimos cargar los kits.')).toBeInTheDocument();
    base = [];
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { name: 'Todavía no hay kits' })).toBeInTheDocument();
  });

  it('crear un kit: buscar, agregar, + y −, guardar y ver «Kit guardado.»', async () => {
    const usuario = userEvent.setup();
    abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Nuevo kit' }));
    await usuario.type(screen.getByLabelText('Nombre'), 'Kit Podcast');
    await buscarYAgregar(usuario, 'tas', 'Tascam DR-40X');
    expect(kitsAdmin.buscarEquipos).toHaveBeenCalledWith('tas');
    await usuario.click(screen.getByRole('button', { name: 'Agregar una unidad de Tascam DR-40X' }));
    await usuario.click(screen.getByRole('button', { name: 'Agregar una unidad de Tascam DR-40X' }));
    await usuario.click(screen.getByRole('button', { name: 'Quitar una unidad de Tascam DR-40X' }));
    expect(screen.getByLabelText('Cantidad de Tascam DR-40X: 2')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Kit guardado.')).toBeInTheDocument();
    expect(kitsAdmin.guardarKit).toHaveBeenCalledWith(null, 'Kit Podcast', '', [{ productId: 10, producto: 'Tascam DR-40X', cantidad: 2 }]);
    expect(await screen.findByRole('article', { name: 'Kit Podcast' })).toBeInTheDocument();
  });

  it('− no baja de 1 y agregar dos veces el mismo equipo suma uno', async () => {
    const usuario = userEvent.setup();
    abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Nuevo kit' }));
    await buscarYAgregar(usuario, 'soft', 'Softbox 60');
    const menos = screen.getByRole('button', { name: 'Quitar una unidad de Softbox 60' });
    expect(menos).toHaveAttribute('aria-disabled', 'true');
    await usuario.click(menos);
    expect(screen.getByLabelText('Cantidad de Softbox 60: 1')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Agregar Softbox 60 al kit' }));
    expect(screen.getByLabelText('Cantidad de Softbox 60: 2')).toBeInTheDocument();
  });

  it('editar: trae nombre y equipos; quitar un equipo y guardar manda la lista nueva', async () => {
    const usuario = userEvent.setup();
    abrir();
    const t = await screen.findByRole('article', { name: 'Kit Entrevista' });
    await usuario.click(within(t).getByRole('button', { name: 'Editar Kit Entrevista' }));
    expect(screen.getByLabelText('Nombre')).toHaveValue('Kit Entrevista');
    await buscarYAgregar(usuario, 'tas', 'Tascam DR-40X');
    await usuario.click(screen.getByRole('button', { name: 'Quitar Avenger Steel Baby Stand del kit' }));
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Kit guardado.')).toBeInTheDocument();
    expect(kitsAdmin.guardarKit).toHaveBeenCalledWith(1, 'Kit Entrevista', '', [{ productId: 10, producto: 'Tascam DR-40X', cantidad: 1 }]);
  });
});

describe('CA-11.4 · validaciones y errores junto al campo', () => {
  it('sin nombre ni equipos: errores junto a cada campo y no llama a la base', async () => {
    const usuario = userEvent.setup();
    abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Nuevo kit' }));
    await usuario.type(screen.getByLabelText('Nombre'), '   ');
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(screen.getByText('Escribe el nombre del kit.')).toBeInTheDocument();
    expect(screen.getByText('Agrega al menos un equipo al kit.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Nombre')).toHaveFocus();
    expect(kitsAdmin.guardarKit).not.toHaveBeenCalled();
  });

  it('un error de la base sobre los equipos aparece junto a la tabla', async () => {
    const usuario = userEvent.setup();
    vi.mocked(kitsAdmin.guardarKit).mockRejectedValueOnce(
      new kitsAdmin.ErrorKitsAdmin('Uno de los equipos ya no existe en el catálogo.', 'componentes'));
    abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Nuevo kit' }));
    await usuario.type(screen.getByLabelText('Nombre'), 'Kit X');
    await buscarYAgregar(usuario, 'tas', 'Tascam DR-40X');
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Uno de los equipos ya no existe en el catálogo.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Buscar equipo')).toHaveFocus());
    expect(screen.queryByText('Kit guardado.')).not.toBeInTheDocument();
  });

  it('doble clic en «Guardar» manda una sola vez y el botón queda ocupado mientras espera', async () => {
    const usuario = userEvent.setup();
    let soltar!: () => void;
    vi.mocked(kitsAdmin.guardarKit).mockImplementationOnce(() => new Promise((r) => { soltar = () => r({ id: 99, slug: 'k' }); }));
    abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Nuevo kit' }));
    await usuario.type(screen.getByLabelText('Nombre'), 'Kit Y');
    await buscarYAgregar(usuario, 'tas', 'Tascam DR-40X');
    const guardar = screen.getByRole('button', { name: 'Guardar' });
    await usuario.dblClick(guardar);
    expect(kitsAdmin.guardarKit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /Guardando/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    soltar();
    expect(await screen.findByText('Kit guardado.')).toBeInTheDocument();
  });

  it('Enter en el buscador no guarda el kit y se anuncia cuántos equipos hay', async () => {
    const usuario = userEvent.setup();
    abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Nuevo kit' }));
    await usuario.type(screen.getByLabelText('Nombre'), 'Kit Z');
    await buscarYAgregar(usuario, 'tas', 'Tascam DR-40X');
    await usuario.type(screen.getByLabelText('Buscar equipo'), 'x{Enter}');
    expect(await screen.findByText('2 equipos encontrados.')).toBeInTheDocument();
    expect(kitsAdmin.guardarKit).not.toHaveBeenCalled();
    expect(screen.queryByText('Kit guardado.')).not.toBeInTheDocument();
  });

  it('el buscador muestra el error con «Reintentar» y «sin resultados»', async () => {
    const usuario = userEvent.setup();
    vi.mocked(kitsAdmin.buscarEquipos).mockRejectedValueOnce(new kitsAdmin.ErrorKitsAdmin('No pudimos buscar equipos.'));
    abrir();
    await usuario.click(await screen.findByRole('button', { name: 'Nuevo kit' }));
    await usuario.type(screen.getByLabelText('Buscar equipo'), 'zz');
    expect(await screen.findByText('No pudimos buscar equipos.')).toBeInTheDocument();
    vi.mocked(kitsAdmin.buscarEquipos).mockResolvedValueOnce([]);
    await usuario.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('No encontramos equipos con «zz».')).toBeInTheDocument();
  });
});

describe('CA-11.2 · archivar y restaurar', () => {
  it('archivar saca el kit de la lista y «Restaurar» lo devuelve', async () => {
    const usuario = userEvent.setup();
    abrir();
    const t = await screen.findByRole('article', { name: 'Kit Entrevista' });
    await usuario.click(within(t).getByRole('button', { name: 'Archivar Kit Entrevista' }));
    expect(await screen.findByText('Kit «Kit Entrevista» archivado. Ya no aparece en el catálogo.')).toBeInTheDocument();
    expect(kitsAdmin.archivarKit).toHaveBeenCalledWith(1, true);
    await waitFor(() => expect(screen.queryByRole('article', { name: 'Kit Entrevista' })).not.toBeInTheDocument());
    await usuario.click(screen.getByRole('button', { name: 'Archivados (2)' }));
    const a = screen.getByRole('article', { name: 'Kit Entrevista' });
    expect(within(a).queryByRole('button', { name: 'Editar Kit Entrevista' })).not.toBeInTheDocument();
    await usuario.click(within(a).getByRole('button', { name: 'Restaurar Kit Entrevista' }));
    expect(kitsAdmin.archivarKit).toHaveBeenLastCalledWith(1, false);
    expect(await screen.findByText('Kit «Kit Entrevista» restaurado. Vuelve a aparecer en el catálogo.')).toBeInTheDocument();
  });

  it('si archivar falla, el error se ve y el kit sigue en la lista', async () => {
    const usuario = userEvent.setup();
    vi.mocked(kitsAdmin.archivarKit).mockRejectedValueOnce(new kitsAdmin.ErrorKitsAdmin('No tienes permiso para esta acción.'));
    abrir();
    const t = await screen.findByRole('article', { name: 'Kit Entrevista' });
    await usuario.click(within(t).getByRole('button', { name: 'Archivar Kit Entrevista' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso para esta acción.');
    expect(screen.getByRole('article', { name: 'Kit Entrevista' })).toBeInTheDocument();
  });
});
