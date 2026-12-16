import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { Boton } from '../componentes/Boton/Boton';
import { Esqueleto } from '../componentes/Esqueleto/Esqueleto';
import { Insignia } from '../componentes/Insignia/Insignia';
import { ESTADOS } from '../componentes/Insignia/estados';
import { MensajeError } from '../componentes/MensajeError/MensajeError';
import { SelectorVentana } from '../componentes/carrito/SelectorVentana';
import { TarjetaVacia } from '../componentes/TarjetaVacia/TarjetaVacia';

describe('Boton', () => {
  it('principal y secundario responden al clic', async () => {
    const alPulsar = vi.fn();
    render(<><Boton onClick={alPulsar}>Enviar solicitud</Boton><Boton variante="secundario">Volver</Boton></>);
    await userEvent.click(screen.getByRole('button', { name: 'Enviar solicitud' }));
    expect(alPulsar).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Volver' })).toBeEnabled();
  });

  it('deshabilitado no dispara la acción', async () => {
    const alPulsar = vi.fn();
    render(<Boton disabled onClick={alPulsar}>Enviar solicitud</Boton>);
    await userEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button')).toBeDisabled();
    expect(alPulsar).not.toHaveBeenCalled();
  });

  it('cargando muestra el texto de progreso, marca aria-busy y no se puede volver a pulsar', async () => {
    const alPulsar = vi.fn();
    render(<Boton cargando textoCargando="Enviando…" onClick={alPulsar}>Enviar solicitud</Boton>);
    const boton = screen.getByRole('button', { name: 'Enviando…' });
    expect(boton).toHaveAttribute('aria-busy', 'true');
    expect(boton).toBeDisabled();
    await userEvent.click(boton);
    expect(alPulsar).not.toHaveBeenCalled();
  });
});

describe('Insignia', () => {
  it('cada estado muestra su texto (nunca solo color) y un icono decorativo', () => {
    for (const [clave, { texto }] of Object.entries(ESTADOS)) {
      const { unmount } = render(<Insignia estado={clave as keyof typeof ESTADOS} />);
      expect(screen.getByText(texto)).toBeInTheDocument();
      expect(document.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
      unmount();
    }
  });

  it('una solicitud pendiente nunca dice «Aprobada»', () => {
    render(<Insignia estado="pendiente" />);
    expect(screen.getByText('Pendiente de aprobación')).toBeInTheDocument();
    expect(screen.queryByText(/aprobada/i)).toBeNull();
  });
});

describe('estados de pantalla', () => {
  it('TarjetaVacia ofrece la siguiente acción', () => {
    render(<MemoryRouter><TarjetaVacia titulo="Todavía no tienes reservas próximas." accion={{ texto: 'Explorar catálogo', a: '/catalogo' }} /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Todavía no tienes reservas próximas.' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Explorar catálogo' })).toHaveAttribute('href', '/catalogo');
  });

  it('MensajeError se anuncia y «Reintentar» vuelve a intentar', async () => {
    const reintentar = vi.fn();
    render(<MensajeError mensaje="No pudimos cargar los horarios. Inténtalo de nuevo." onReintentar={reintentar} />);
    expect(screen.getByRole('alert')).toHaveTextContent('No pudimos cargar los horarios.');
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(reintentar).toHaveBeenCalledTimes(1);
  });

  it('Esqueleto se anuncia como cargando', () => {
    render(<Esqueleto etiqueta="Consultando disponibilidad…" />);
    const estado = screen.getByRole('status');
    // Sin aria-busy en la región viva: si no, el lector no anuncia «Cargando…».
    expect(estado).not.toHaveAttribute('aria-busy');
    expect(estado).toHaveTextContent('Consultando disponibilidad…');
  });
});

describe('SelectorVentana: titulo y ayuda opcionales', () => {
  const HORARIO = { intervalo: 30, retiroDesde: '08:30', retiroHasta: '17:00', devolucionDesde: null, devolucionHasta: null };
  const VALORES = { fechaInicio: '', horaInicio: '', fechaFin: '', horaFin: '' };
  const base = { valores: VALORES, horario: HORARIO, error: null, ahora: Date.UTC(2026, 11, 12, 15), cargando: false, deshabilitado: false };

  it('sin props nuevos muestra los textos de siempre y envía igual', async () => {
    const onEnviar = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(<SelectorVentana {...base} onCambiar={() => {}} onEnviar={onEnviar} />);
    expect(screen.getByRole('group', { name: 'Fechas de retiro y devolución' })).toBeInTheDocument();
    expect(screen.getByText('Una sola ventana para todo el carrito. Hora de Ecuador, formato 24 h. '
      + 'Retiros y devoluciones de 10:00 a 13:00 y de 14:30 a 17:00, cada 30 minutos.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Consultar disponibilidad' }));
    expect(onEnviar).toHaveBeenCalledTimes(1);
  });

  it('con titulo y ayuda los usa, y la ayuda sigue describiendo los campos', () => {
    render(<SelectorVentana {...base} onCambiar={() => {}} onEnviar={() => {}}
      titulo="¿Cuándo lo necesitas?" ayuda="Elige un rango para ver qué está libre." />);
    expect(screen.getByRole('group', { name: '¿Cuándo lo necesitas?' })).toBeInTheDocument();
    expect(screen.getByLabelText('Retiro: fecha')).toHaveAccessibleDescription('Elige un rango para ver qué está libre.');
    expect(screen.queryByText(/Una sola ventana/)).toBeNull();
  });
});
