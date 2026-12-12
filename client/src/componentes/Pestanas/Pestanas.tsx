import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import estilos from './Pestanas.module.css';

type Props<T extends string> = {
  /** Nombre accesible del grupo, p. ej. «Secciones del catálogo». */
  etiqueta: string;
  /** Prefijo de los id de pestaña y panel (único en la página). */
  prefijo: string;
  pestanas: { id: T; texto: string }[];
  activa: T;
  alElegir: (id: T) => void;
  /** Contenido antes del panel (p. ej. el buscador), dentro de la misma zona. */
  children: ReactNode;
};

/**
 * Pestañas accesibles (patrón WAI-ARIA «Tabs», activación automática): flechas,
 * Inicio y Fin; foco itinerante; aria-controls solo en la activa, porque solo se
 * renderiza su panel.
 */
export function Pestanas<T extends string>({ etiqueta, prefijo, pestanas, activa, alElegir, children }: Props<T>) {
  const botones = useRef(new Map<T, HTMLButtonElement | null>());

  function alPulsarTecla(evento: KeyboardEvent<HTMLButtonElement>) {
    const ids = pestanas.map((p) => p.id);
    const i = ids.indexOf(activa);
    const destino =
      evento.key === 'ArrowRight' ? ids[(i + 1) % ids.length]
      : evento.key === 'ArrowLeft' ? ids[(i - 1 + ids.length) % ids.length]
      : evento.key === 'Home' ? ids[0]
      : evento.key === 'End' ? ids[ids.length - 1]
      : undefined;
    if (destino === undefined) return;
    evento.preventDefault();
    alElegir(destino);
    botones.current.get(destino)?.focus();
  }

  return (
    <>
      <div role="tablist" aria-label={etiqueta} className={estilos.lista}>
        {pestanas.map((p) => (
          <button
            key={p.id}
            ref={(b) => { botones.current.set(p.id, b); }}
            type="button"
            role="tab"
            id={`${prefijo}-pestana-${p.id}`}
            aria-selected={activa === p.id}
            aria-controls={activa === p.id ? `${prefijo}-panel-${p.id}` : undefined}
            tabIndex={activa === p.id ? 0 : -1}
            className={estilos.pestana}
            onClick={() => alElegir(p.id)}
            onKeyDown={alPulsarTecla}
          >
            {p.texto}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${prefijo}-panel-${activa}`} aria-labelledby={`${prefijo}-pestana-${activa}`}>
        {children}
      </div>
    </>
  );
}
