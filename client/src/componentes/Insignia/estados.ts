// Rótulos de DESIGN.md §6 y del dominio (AGENTS.md). No inventar estados nuevos.
export type Tono = 'exito' | 'info' | 'advertencia' | 'error' | 'neutro';

export const ESTADOS = {
  // Solicitud
  pendiente: { texto: 'Pendiente de aprobación', tono: 'advertencia' },
  aprobada: { texto: 'Aprobada', tono: 'exito' },
  en_prestamo: { texto: 'En préstamo', tono: 'info' },
  devuelta: { texto: 'Devuelta', tono: 'exito' },
  rechazada: { texto: 'Rechazada', tono: 'error' },
  cancelada: { texto: 'Cancelada', tono: 'neutro' },
  vencida: { texto: 'Vencida', tono: 'neutro' },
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
} as const satisfies Record<string, { texto: string; tono: Tono }>;

export type EstadoInsignia = keyof typeof ESTADOS;
