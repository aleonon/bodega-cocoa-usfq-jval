// Prueba de humo: cada ruta muestra su título dentro del diseño común, y la 404 funciona.
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { PANTALLAS, rutas } from '../rutas';

function renderizar(ruta: string) {
  const router = createMemoryRouter(rutas, { initialEntries: [ruta] });
  render(<RouterProvider router={router} />);
}

const ejemplo = (ruta: string) => ruta.replace(':slug', 'sony-fx3');

describe('rutas', () => {
  for (const p of PANTALLAS) {
    it(`${ejemplo(p.ruta)} muestra «${p.titulo}» y «Próximamente»`, async () => {
      renderizar(ejemplo(p.ruta));
      expect(await screen.findByRole('heading', { level: 1, name: p.titulo })).toBeInTheDocument();
      expect(screen.getByText('Próximamente')).toBeInTheDocument();
      expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();
      expect(screen.getByRole('contentinfo')).toBeInTheDocument();
      expect(document.title).toContain(p.titulo);
    });
  }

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
    renderizar('/catalogo');
    const enlace = await screen.findByRole('link', { name: 'Catálogo' });
    expect(enlace).toHaveAttribute('aria-current', 'page');
  });
});
