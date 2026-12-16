// Horario de retiros y devoluciones (decisión del equipo, 15 dic 2026; CA-6.3, CA-9.1).
// Única fuente de verdad del cliente para las horas que se pueden elegir. La base
// valida aparte con app_settings (retiro de 08:30 a 17:00 en pasos de 30 minutos),
// que contiene todas estas horas.
import { horasDelDia } from './fechas';

/** Franjas de atención en hora de Ecuador, con ambos extremos incluidos. */
export const FRANJAS_ATENCION = [
  { desde: '10:00', hasta: '13:00' },
  { desde: '14:30', hasta: '17:00' },
] as const;

/** Minutos entre una hora seleccionable y la siguiente. */
export const MINUTOS_ENTRE_HORAS = 30;

/** Horas «HH:MM» que se pueden elegir, iguales para el retiro y la devolución. */
export const HORAS_PERMITIDAS: readonly string[] = Object.freeze(FRANJAS_ATENCION
  .flatMap((f) => horasDelDia(MINUTOS_ENTRE_HORAS, f.desde, f.hasta)));

/** «de 10:00 a 13:00 y de 14:30 a 17:00, cada 30 minutos» */
export const HORARIO_EN_TEXTO = `${FRANJAS_ATENCION.map((f) => `de ${f.desde} a ${f.hasta}`).join(' y ')}, `
  + `cada ${MINUTOS_ENTRE_HORAS} minutos`;

export const esHoraPermitida = (hora: string): boolean => HORAS_PERMITIDAS.includes(hora);

/** La hora si se puede elegir; si no, '' (el selector muestra «Elige la hora»). */
export const horaPermitidaOVacia = (hora: string): string => (esHoraPermitida(hora) ? hora : '');
