import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ContextoAvisos, DURACION_AVISO_MS, type Aviso } from '../../estado/avisos';
import { clasesBoton } from '../Boton/clasesBoton';
import estilos from './Avisos.module.css';

/**
 * Aviso global: una sola región role="status", siempre presente (así los lectores
 * de pantalla anuncian el texto), que no bloquea la página y se cierra a los 8 s.
 * Mientras el puntero o el foco están sobre el aviso, la cuenta se pausa
 * (WCAG 2.2.1: dar tiempo a pulsar «Iniciar sesión»); al salir, vuelve a contar 8 s.
 */
export function Avisos({ children }: { children: ReactNode }) {
  const [aviso, setAviso] = useState<(Aviso & { n: number }) | null>(null);
  const [pausado, setPausado] = useState(false);

  const mostrar = useCallback((nuevo: Aviso) => {
    setAviso((anterior) => ({ ...nuevo, n: (anterior?.n ?? 0) + 1 }));
  }, []);

  useEffect(() => {
    if (!aviso || pausado) return;
    const temporizador = window.setTimeout(() => setAviso(null), DURACION_AVISO_MS);
    return () => window.clearTimeout(temporizador);
  }, [aviso, pausado]);

  return (
    <ContextoAvisos.Provider value={mostrar}>
      {children}
      <div className={estilos.region} role="status" aria-live="polite" data-avisos="">
        {aviso && (
          <div key={aviso.n} className={`glass-surface ${estilos.aviso}`}
            onMouseEnter={() => setPausado(true)} onMouseLeave={() => setPausado(false)}
            onFocus={() => setPausado(true)}
            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPausado(false); }}>
            <p className={estilos.texto}>{aviso.texto}</p>
            <div className={estilos.acciones}>
              {aviso.accion && 'a' in aviso.accion && (
                <Link className={clasesBoton('principal')} to={aviso.accion.a} onClick={() => { setAviso(null); setPausado(false); }}>
                  {aviso.accion.texto}
                </Link>
              )}
              {aviso.accion && 'alPulsar' in aviso.accion && (
                <button type="button" className={clasesBoton('principal')}
                  onClick={() => { const accion = aviso.accion; setAviso(null); setPausado(false); if (accion && 'alPulsar' in accion) accion.alPulsar(); }}>
                  {aviso.accion.texto}
                </button>
              )}
              <button type="button" className={estilos.cerrar} onClick={() => { setAviso(null); setPausado(false); }} aria-label="Cerrar aviso">
                ✕
              </button>
            </div>
          </div>
        )}
      </div>
    </ContextoAvisos.Provider>
  );
}
