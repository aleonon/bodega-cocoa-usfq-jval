import type { Kit } from '../api/catalogo';

/**
 * Cuántos kits completos se pueden pedir en la ventana (CA-6.3).
 *
 * Un kit lleva componentes «producto × cantidad». Para armar UN kit hacen falta
 * `cantidad` unidades libres de cada producto; con `libres` unidades de ese producto
 * alcanzan para floor(libres / cantidad) kits. El kit entero queda limitado por su
 * componente más escaso, así que el resultado es el mínimo de esas divisiones.
 * Ejemplo: cámara × 1 con 3 libres y trípode × 2 con 3 libres → min(3, 1) = 1 kit.
 * Si un mismo producto aparece dos veces en el kit, sus cantidades se suman.
 * Devuelve null si falta el dato de algún componente (no se afirma nada).
 */
export function kitsDisponibles(kit: Kit, libres: Map<number, number>): number | null {
  if (kit.componentes.length === 0) return null;
  const porProducto = new Map<number, number>();
  for (const c of kit.componentes) porProducto.set(c.productoId, (porProducto.get(c.productoId) ?? 0) + c.cantidad);
  let minimo = Infinity;
  for (const [productoId, cantidad] of porProducto) {
    const libresProducto = libres.get(productoId);
    if (libresProducto === undefined) return null;
    minimo = Math.min(minimo, Math.floor(libresProducto / cantidad));
  }
  return minimo;
}

/** Valida un rango: fin después del inicio e inicio en el futuro. null si es válido. */
export function errorDeRango(desde: string, hasta: string, ahora: number): string | null {
  const inicio = Date.parse(desde);
  const fin = Date.parse(hasta);
  if (Number.isNaN(inicio) || Number.isNaN(fin)) return 'Elige la fecha y hora de inicio y de fin.';
  if (fin <= inicio) return 'La fecha de fin debe ser posterior a la de inicio.';
  if (inicio <= ahora) return 'El inicio debe ser en el futuro.';
  return null;
}
