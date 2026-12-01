import estilos from './Esqueleto.module.css';

type Props = {
  /** Texto para lectores de pantalla, por ejemplo «Consultando disponibilidad…». */
  etiqueta?: string;
  lineas?: number;
};

export function Esqueleto({ etiqueta = 'Cargando…', lineas = 3 }: Props) {
  return (
    <div className={estilos.esqueleto} role="status" aria-busy="true">
      <span className="solo-lector">{etiqueta}</span>
      {Array.from({ length: lineas }, (_, i) => (
        <span key={i} className={estilos.linea} aria-hidden="true" />
      ))}
    </div>
  );
}
