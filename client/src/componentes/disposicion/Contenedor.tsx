import type { ReactNode } from 'react';
import estilos from './Disposicion.module.css';

/** Contenedor de página: ancho máximo de la retícula y márgenes laterales. */
export function Contenedor({ children }: { children: ReactNode }) {
  return <div className={estilos.contenedor}>{children}</div>;
}
