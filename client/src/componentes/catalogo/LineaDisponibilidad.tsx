import { Insignia } from '../Insignia/Insignia';
import estilos from './Catalogo.module.css';

/** Disponibilidad en el rango elegido (CA-6.3). Sin la prop, la tarjeta no dice nada de fechas. */
export type DisponibilidadTarjeta = { estado: 'consultando' } | { estado: 'listo'; libres: number | null };

export function LineaDisponibilidad({ disponibilidad }: { disponibilidad?: DisponibilidadTarjeta }) {
  if (!disponibilidad) return null;
  if (disponibilidad.estado === 'consultando') {
    return <span className={estilos.consultando} aria-hidden="true" />;
  }
  const { libres } = disponibilidad;
  if (libres === null) return null; // sin dato: no se afirma nada
  return libres > 0
    ? <Insignia estado="disponible" texto={`Disponible (${libres})`} />
    : <Insignia estado="no_disponible" />;
}
