// Prueba de humo: cada ruta muestra su título dentro del diseño común, y la 404 funciona.
import { render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { rutas } from '../rutas';

// «/» ya es la portada real y pide productos: se simula para no salir a la red.
vi.mock('../api/catalogo', async (original) => {
  const real = await original<typeof import('../api/catalogo')>();
  return { ...real, listarProductos: vi.fn(async () => []) };
});

function renderizar(ruta: string) {
  const router = createMemoryRouter(rutas, { initialEntries: [ruta] });
  render(<RouterProvider router={router} />);
}

describe('rutas', () => {
  it('«/» ya no es provisional: muestra la portada dentro del diseño común', async () => {
    renderizar('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Bodega COCOA' })).toBeInTheDocument();
    expect(screen.queryByText('Próximamente')).toBeNull();
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Bodega COCOA')); // el título se fija en un efecto
  });

  it('una ruta desconocida muestra la 404 en español con enlace al catálogo', async () => {
    renderizar('/esto-no-existe');
    expect(await screen.findByRole('heading', { level: 1, name: 'No encontramos esta página' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir al catálogo' })).toHaveAttribute('href', '/catalogo');
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();
  });

  it('un error de render muestra una pantalla en español, sin el detalle técnico', async () => {
    const Rompe = () => { throw new Error('TypeError: x is undefined'); };
    const raiz = rutas[0]!;
    const arbol: RouteObject[] = [{ element: raiz.element, errorElement: raiz.errorElement, children: [{ path: '/rompe', element: <Rompe /> }] }];
    const original = console.error;
    console.error = () => {};
    try {
      render(<RouterProvider router={createMemoryRouter(arbol, { initialEntries: ['/rompe'] })} />);
      expect(await screen.findByRole('heading', { level: 1, name: 'Algo salió mal' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(/TypeError|Unexpected Application Error|Hey developer/);
    } finally {
      console.error = original;
    }
  });

  it('el enlace de la página actual queda marcado con aria-current', async () => {
    renderizar('/carrito');
    const enlace = await screen.findByRole('link', { name: 'Carrito' });
    expect(enlace).toHaveAttribute('aria-current', 'page');
  });
});
