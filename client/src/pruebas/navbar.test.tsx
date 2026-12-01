import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { rutas } from '../rutas';
import { fijarEscritorio } from './configuracion';

async function renderizar() {
  render(<RouterProvider router={createMemoryRouter(rutas, { initialEntries: ['/'] })} />);
  await screen.findByRole('heading', { level: 1 });
}

describe('Navbar en móvil, solo con teclado', () => {
  it('con el menú cerrado los enlaces no se pueden tabular; Enter abre, Tab recorre y Escape cierra devolviendo el foco', async () => {
    fijarEscritorio(false);
    const usuario = userEvent.setup();
    await renderizar();

    const boton = screen.getByRole('button', { name: 'Menú' });
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Catálogo' })).toBeNull(); // oculto con hidden

    await usuario.tab(); // «Saltar al contenido»
    await usuario.tab(); // marca
    await usuario.tab(); // botón Menú
    expect(boton).toHaveFocus();
    await usuario.tab(); // con el menú cerrado, salta los enlaces
    expect(screen.getByRole('main')).not.toContainElement(document.activeElement as HTMLElement | null);
    expect(document.activeElement?.closest('nav')).toBeNull();

    await usuario.tab({ shift: true });
    expect(boton).toHaveFocus();
    await usuario.keyboard('{Enter}');
    expect(boton).toHaveAttribute('aria-expanded', 'true');

    await usuario.tab();
    expect(screen.getByRole('link', { name: 'Catálogo' })).toHaveFocus();

    await usuario.keyboard('{Escape}');
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    expect(boton).toHaveFocus();
    expect(screen.queryByRole('link', { name: 'Catálogo' })).toBeNull();
  });

  it('el menú se cierra cuando el foco sale de la navegación', async () => {
    fijarEscritorio(false);
    const usuario = userEvent.setup();
    await renderizar();
    const boton = screen.getByRole('button', { name: 'Menú' });
    await usuario.click(boton);
    expect(boton).toHaveAttribute('aria-expanded', 'true');
    for (let i = 0; i < 6; i++) await usuario.tab(); // 5 enlaces y fuera
    expect(boton).toHaveAttribute('aria-expanded', 'false');
  });

  it('en escritorio los enlaces se ven siempre', async () => {
    fijarEscritorio(true);
    await renderizar();
    expect(screen.getByRole('link', { name: 'Catálogo' })).toBeVisible();
  });
});
