import type { ComponentPropsWithRef } from 'react';
import estilos from './Boton.module.css';
import { clasesBoton, type VarianteBoton } from './clasesBoton';

// React 19: `ref` es una prop normal y llega al <button> con el resto.
type Props = ComponentPropsWithRef<'button'> & {
  variante?: VarianteBoton;
  /** Mientras es true, el botón no se puede volver a pulsar (DESIGN.md §6). */
  cargando?: boolean;
  /** Texto mientras carga, por ejemplo «Enviando…». */
  textoCargando?: string;
};

export function Boton({
  variante = 'principal',
  cargando = false,
  textoCargando,
  disabled,
  children,
  className,
  type = 'button',
  ...resto
}: Props) {
  return (
    <button
      {...resto}
      type={type}
      className={[clasesBoton(variante), className].filter(Boolean).join(' ')}
      disabled={disabled || cargando}
      aria-busy={cargando || undefined}
    >
      {cargando && <span className={estilos.indicador} aria-hidden="true" />}
      {cargando && textoCargando ? textoCargando : children}
    </button>
  );
}
