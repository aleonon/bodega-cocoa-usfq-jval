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

/** «12 dic 2026, 14:35»: cuándo se envió una solicitud (CA-7.2). */
export function fechaHoraEnvio(valor: Entrada): string {
  const p = partes(valor, { day: 'numeric', month: 'short', year: 'numeric' });
  return `${p('day')} ${p('month').toLowerCase()} ${p('year')}, ${hora(valor)}`;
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

/** «Retiro: mar 24 nov · 10:00» → la parte «mar 24 nov · 10:00». */
export function fechaHora(valor: Entrada): string {
  return `${fechaCorta(valor)} · ${hora(valor)}`;
}

// Ecuador continental está en UTC−5 todo el año (sin horario de verano desde 1993),
// así que una fecha y hora locales se convierten a ISO con un desfase fijo.
const DESFASE_ECUADOR = '-05:00';

/** «2026-12-10» + «10:00» (hora de Ecuador) → «2026-12-10T10:00:00-05:00». */
export function isoEcuador(fecha: string, horaLocal: string): string {
  return `${fecha}T${horaLocal}:00${DESFASE_ECUADOR}`;
}

/** Fecha «AAAA-MM-DD» y hora «HH:MM» de un instante, en hora de Ecuador. */
export function partesEcuador(valor: Entrada): { fecha: string; hora: string } {
  const p = partes(valor, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return { fecha: `${p('year')}-${p('month')}-${p('day')}`, hora: `${p('hour')}:${p('minute')}` };
}

/** Horas «HH:MM» cada `intervalo` minutos, entre `desde` y `hasta` incluidos (todo el día si faltan). */
export function horasDelDia(intervalo: number, desde: string | null = null, hasta: string | null = null): string[] {
  const aMinutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  const inicio = desde ? aMinutos(desde) : 0;
  const fin = hasta ? aMinutos(hasta) : 24 * 60 - 1;
  const lista: string[] = [];
  for (let m = Math.ceil(inicio / intervalo) * intervalo; m <= fin; m += intervalo) {
    lista.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  }
  return lista;
}

/** Minutos que faltan hasta `vence`, redondeados hacia arriba; 0 si ya pasó. */
export function minutosRestantes(vence: Entrada, ahora: number = Date.now()): number {
  return Math.max(0, Math.ceil((aFecha(vence).getTime() - ahora) / 60_000));
}

/** true si el instante ya llegó o pasó (para validar «inicio en el futuro» en un evento). */
export function yaPaso(valor: Entrada): boolean {
  return aFecha(valor).getTime() <= Date.now();
}
