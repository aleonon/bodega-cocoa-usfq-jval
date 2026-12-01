import { Boton } from '../Boton/Boton';
import estilos from './MensajeError.module.css';

type Props = {
  /** Mensaje para la persona, sin detalles técnicos. */
  mensaje?: string;
  onReintentar: () => void;
  reintentando?: boolean;
};

export function MensajeError({
  mensaje = 'No pudimos cargar esta información. Inténtalo de nuevo.',
  onReintentar,
  reintentando = false,
}: Props) {
  return (
    <div className={estilos.mensaje} role="alert">
      <p className={estilos.texto}>
        <svg className={estilos.icono} viewBox="0 0 24 24" aria-hidden="true" focusable="false"
          fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="12" cy="12" r="10" />
          <path d="M12 7v6M12 16.5v.5" />
        </svg>
        {mensaje}
      </p>
      <Boton variante="secundario" onClick={onReintentar} cargando={reintentando} textoCargando="Reintentando…">
        Reintentar
      </Boton>
    </div>
  );
}
