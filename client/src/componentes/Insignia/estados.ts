// Rótulos de DESIGN.md §6 y del dominio (AGENTS.md). No inventar estados nuevos.
import { ROTULOS_SOLICITUD as R } from '../../utils/estadosSolicitud';

export type Tono = 'exito' | 'info' | 'advertencia' | 'error' | 'neutro';

export const ESTADOS = {
  // Solicitud
  pendiente: { texto: R.pendiente, tono: 'advertencia' },
  aprobada: { texto: R.aprobada, tono: 'exito' },
  en_prestamo: { texto: R.en_prestamo, tono: 'info' },
  devuelta: { texto: R.devuelta, tono: 'exito' },
  rechazada: { texto: R.rechazada, tono: 'error' },
  cancelada: { texto: R.cancelada, tono: 'neutro' },
  vencida: { texto: R.vencida, tono: 'neutro' },
  devolucion_atrasada: { texto: 'Devolución atrasada', tono: 'error' },
  // Disponibilidad e inventario
  disponible: { texto: 'Disponible', tono: 'exito' },
  no_disponible: { texto: 'No disponible', tono: 'neutro' },
  reservado: { texto: 'Reservado', tono: 'advertencia' },
  mantenimiento: { texto: 'En mantenimiento', tono: 'neutro' },
  // Cuenta (AGENTS.md, dominio): solo los estados que revisa el administrador
  cuenta_pendiente: { texto: 'Pendiente', tono: 'advertencia' },
  cuenta_habilitada: { texto: 'Habilitada', tono: 'exito' },
  cuenta_rechazada: { texto: 'Rechazada', tono: 'error' },
  cuenta_bloqueada: { texto: 'Bloqueada', tono: 'neutro' }, // deshabilitado (CA-8.4)
} as const satisfies Record<string, { texto: string; tono: Tono }>;

export type EstadoInsignia = keyof typeof ESTADOS;
