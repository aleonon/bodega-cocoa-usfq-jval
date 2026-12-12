import type { Producto } from '../api/catalogo';

export const TAMANO_MUESTRA = 6;

/**
 * Muestra de la portada (CA-6.1), con un criterio ESTABLE (sin azar): primero los
 * productos con foto, en orden alfabético; si no llegan a `n`, se completa con los
 * siguientes por nombre. Así la portada es la misma en cada visita y en las pruebas.
 */
export function elegirMuestra(productos: Producto[], n = TAMANO_MUESTRA): Producto[] {
  const porNombre = [...productos].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || a.id - b.id);
  const conFoto = porNombre.filter((p) => p.imagenUrl);
  const sinFoto = porNombre.filter((p) => !p.imagenUrl);
  return [...conFoto, ...sinFoto].slice(0, n);
}
