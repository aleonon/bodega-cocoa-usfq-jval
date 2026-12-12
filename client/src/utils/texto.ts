/** Minúsculas y sin tildes, para buscar: «Trípode» → «tripode». */
export function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

/** «1 unidad», «3 unidades». */
export function unidades(n: number): string {
  return `${n} ${n === 1 ? 'unidad' : 'unidades'}`;
}

/** «1 componente», «4 componentes». */
export function componentes(n: number): string {
  return `${n} ${n === 1 ? 'componente' : 'componentes'}`;
}

// Misma lista que la base (reject_request y reject_account, CA-8.6): controles, espacios
// Unicode y caracteres de ancho cero, de formato o de relleno no cuentan como visibles.
// Se arma con puntos de código para no esconder caracteres invisibles en el código fuente.
const INVISIBLES: [number, number][] = [
  [0x01, 0x1f], [0x7f, 0xa0], [0xad, 0xad], [0x34f, 0x34f], [0x115f, 0x1160], [0x1680, 0x1680],
  [0x17b4, 0x17b5], [0x180e, 0x180e], [0x2000, 0x200f], [0x2028, 0x202f], [0x205f, 0x206f],
  [0x2800, 0x2800], [0x3000, 0x3000], [0x3164, 0x3164], [0xfe00, 0xfe0f], [0xfeff, 0xfeff],
  [0xffa0, 0xffa0], [0xe0000, 0xe007f],
];
const SIN_VISIBLE = new RegExp(
  `[\\s${INVISIBLES.map(([a, b]) => `${String.fromCodePoint(a)}-${String.fromCodePoint(b)}`).join('')}]`, 'gu');

/** Caracteres visibles, como los cuenta la base (por punto de código, sin espacios ni invisibles). */
export function caracteresVisibles(texto: string): number {
  return [...texto.replace(SIN_VISIBLE, '')].length;
}
