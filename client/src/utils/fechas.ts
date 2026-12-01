// Fechas y horas en la zona de Ecuador, formato de 24 horas (DESIGN.md §7).
// En la base todo se guarda en UTC; aquí solo se presenta.
export const ZONA_HORARIA = 'America/Guayaquil';
const IDIOMA = 'es-EC';

type Entrada = Date | string | number;
const aFecha = (valor: Entrada) => (valor instanceof Date ? valor : new Date(valor));

function partes(valor: Entrada, opciones: Intl.DateTimeFormatOptions) {
  const lista = new Intl.DateTimeFormat(IDIOMA, { timeZone: ZONA_HORARIA, ...opciones })
    .formatToParts(aFecha(valor));
  return (tipo: Intl.DateTimeFormatPartTypes) =>
    (lista.find((p) => p.type === tipo)?.value ?? '').replace('.', '');
}

/** «mar 24 nov» */
export function fechaCorta(valor: Entrada): string {
  const p = partes(valor, { weekday: 'short', day: 'numeric', month: 'short' });
  return `${p('weekday')} ${p('day')} ${p('month')}`.toLowerCase();
}

/** «24 de noviembre de 2026» */
export function fechaCompleta(valor: Entrada): string {
  const p = partes(valor, { day: 'numeric', month: 'long', year: 'numeric' });
  return `${p('day')} de ${p('month')} de ${p('year')}`;
}

/** «08:30» (24 h) */
export function hora(valor: Entrada): string {
  const p = partes(valor, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return `${p('hour')}:${p('minute')}`;
}

/** «08:30–10:00» */
export function rangoHoras(inicio: Entrada, fin: Entrada): string {
  return `${hora(inicio)}–${hora(fin)}`;
}
