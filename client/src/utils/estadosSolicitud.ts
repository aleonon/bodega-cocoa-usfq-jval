// Rótulos de los estados de una solicitud (DESIGN.md §6, PRD §4.4). Fuente única para
// la interfaz (Insignia) y para los mensajes de la base que traen el estado crudo.
import type { EstadoSolicitud } from '../api/solicitudes';

export const ROTULOS_SOLICITUD: Record<EstadoSolicitud, string> = {
  pendiente: 'Pendiente de aprobación',
  aprobada: 'Aprobada',
  en_prestamo: 'En préstamo',
  devuelta: 'Devuelta',
  rechazada: 'Rechazada',
  cancelada: 'Cancelada',
  vencida: 'Vencida',
};

/**
 * Cambia el estado crudo de los mensajes de la base por su rótulo:
 * «La solicitud está «en_prestamo» y no…» → «La solicitud está «En préstamo» y no…».
 * Solo en ese patrón (approve_request / reject_request): otros «…» llevan nombres de
 * equipos, que no se tocan aunque coincidan con un estado.
 */
export function conRotulos(mensaje: string): string {
  return mensaje.replace(/(La solicitud está )«([a-z_]+)»/g, (entero, inicio: string, estado: string) =>
    Object.hasOwn(ROTULOS_SOLICITUD, estado) ? `${inicio}«${ROTULOS_SOLICITUD[estado as EstadoSolicitud]}»` : entero);
}
