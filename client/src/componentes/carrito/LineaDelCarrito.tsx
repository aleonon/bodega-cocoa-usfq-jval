import type { LineaCarrito } from '../../api/carrito';
import { Insignia } from '../Insignia/Insignia';
import estilos from './Carrito.module.css';

type Props = {
  linea: LineaCarrito;
  /** undefined = sin fechas elegidas; 'consultando' mientras se pide; true/false = resultado. */
  disponible: boolean | 'consultando' | undefined;
  /**
   * Hay una operación en curso (cualquiera): los botones no responden. Se usa
   * aria-disabled y no disabled para que quien usa teclado no pierda el foco.
   */
  ocupado: boolean;
  error: string | null;
  onCambiarCantidad: (nueva: number) => void;
  onQuitar: () => void;
};

/** Un equipo o kit del carrito con su cantidad, «Quitar» y su disponibilidad (CA-3.4). */
export function LineaDelCarrito({ linea, disponible, ocupado, error, onCambiarCantidad, onQuitar }: Props) {
  const esKit = linea.kitId != null;
  const idError = `error-linea-${esKit ? 'k' : 'p'}-${esKit ? linea.kitId : linea.productoId}`;
  const sinBajar = ocupado || linea.cantidad <= 1;
  const si = (bloqueado: boolean, accion: () => void) => () => { if (!bloqueado) accion(); };
  return (
    <li className={estilos.linea}>
      <div className={estilos.cabeceraLinea}>
        <div>
          <h3 className={estilos.nombre}>{linea.nombre}</h3>
          <p className={estilos.tipo}>{esKit ? 'Kit' : 'Equipo'}</p>
        </div>
        {disponible === 'consultando' && <span className={estilos.consultando}>Consultando disponibilidad…</span>}
        {disponible === true && <Insignia estado="disponible" />}
        {disponible === false && <Insignia estado="no_disponible" />}
      </div>
      <div className={estilos.controles}>
        <div className={estilos.cantidad} role="group" aria-label={`Cantidad de ${linea.nombre}`}>
          <button type="button" className={estilos.botonCantidad} aria-label={`Quitar una unidad de ${linea.nombre}`}
            aria-disabled={sinBajar || undefined} onClick={si(sinBajar, () => onCambiarCantidad(linea.cantidad - 1))}
            aria-describedby={error ? idError : undefined}>
            −
          </button>
          <span className={estilos.numero} aria-live="polite">
            {linea.cantidad}
            <span className="solo-lector"> {linea.cantidad === 1 ? 'unidad' : 'unidades'}</span>
          </span>
          <button type="button" className={estilos.botonCantidad} aria-label={`Agregar una unidad de ${linea.nombre}`}
            aria-disabled={ocupado || undefined} onClick={si(ocupado, () => onCambiarCantidad(linea.cantidad + 1))}
            aria-describedby={error ? idError : undefined}>
            +
          </button>
        </div>
        <button type="button" className={estilos.quitar} aria-disabled={ocupado || undefined} onClick={si(ocupado, onQuitar)}
          aria-label={`Quitar ${linea.nombre} del carrito`}>
          Quitar
        </button>
      </div>
      {error && <p id={idError} className={estilos.errorCampo} role="alert">{error}</p>}
    </li>
  );
}
