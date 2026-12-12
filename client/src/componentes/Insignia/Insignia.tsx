import estilos from './Insignia.module.css';
import { ESTADOS, type EstadoInsignia, type Tono } from './estados';

// Cada tono lleva una forma distinta: el estado nunca depende solo del color.
const ICONOS: Record<Tono, string> = {
  exito: 'M5 12.5l4.5 4.5L19 7.5',
  info: 'M12 11v6M12 7.5v.5',
  advertencia: 'M12 7v5.5l3 2',
  error: 'M8 8l8 8M16 8l-8 8',
  neutro: 'M7.5 12h9',
};

/** `texto` reemplaza el rótulo (p. ej. «Disponible (3)») sin cambiar el tono ni la forma. */
export function Insignia({ estado, texto: textoPropio }: { estado: EstadoInsignia; texto?: string }) {
  const { texto: rotulo, tono } = ESTADOS[estado];
  const texto = textoPropio ?? rotulo;
  return (
    <span className={`${estilos.insignia} ${estilos[tono]}`}>
      <svg className={estilos.icono} viewBox="0 0 24 24" aria-hidden="true" focusable="false"
        fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <path d={ICONOS[tono]} />
      </svg>
      {texto}
    </span>
  );
}
