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
