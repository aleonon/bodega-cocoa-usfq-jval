import estilos from './Boton.module.css';

export type VarianteBoton = 'principal' | 'secundario' | 'acento';

// Clases de botón para reutilizar en enlaces (<Link>) que lucen como botón.
export function clasesBoton(variante: VarianteBoton = 'principal'): string {
  return `${estilos.boton} ${estilos[variante]}`;
}
