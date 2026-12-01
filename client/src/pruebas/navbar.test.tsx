import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { rutas } from '../rutas';

describe('Navbar en móvil, solo con teclado', () => {
  it('abre el menú con Enter, recorre los enlaces con Tab y cierra con Escape devolviendo el foco', async () => {
    const usuario = userEvent.setup();
    render(<RouterProvider router={createMemoryRouter(rutas, { initialEntries: ['/'] })} />);
    await screen.findByRole('heading', { level: 1 });

    await usuario.tab(); // «Saltar al contenido»
    expect(screen.getByRole('link', { name: 'Saltar al contenido' })).toHaveFocus();
    await usuario.tab(); // marca
    await usuario.tab(); // botón Menú
    const boton = screen.getByRole('button', { name: 'Menú' });
    expect(boton).toHaveFocus();
    expect(boton).toHaveAttribute('aria-expanded', 'false');

    await usuario.keyboard('{Enter}');
    expect(boton).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(boton.getAttribute('aria-controls')!)).toHaveAttribute('data-abierto', 'true');

    await usuario.tab();
    expect(screen.getByRole('link', { name: 'Catálogo' })).toHaveFocus();

    await usuario.keyboard('{Escape}');
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    expect(boton).toHaveFocus();
  });
});
