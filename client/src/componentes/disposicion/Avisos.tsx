import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ContextoAvisos, DURACION_AVISO_MS, type Aviso } from '../../estado/avisos';
import { clasesBoton } from '../Boton/clasesBoton';
import estilos from './Avisos.module.css';

/**
 * Aviso global: una sola región role="status", siempre presente (así los lectores
 * de pantalla anuncian el texto), que no bloquea la página y se cierra a los 8 s.
 */
export function Avisos({ children }: { children: ReactNode }) {
  const [aviso, setAviso] = useState<(Aviso & { n: number }) | null>(null);

  const mostrar = useCallback((nuevo: Aviso) => {
    setAviso((anterior) => ({ ...nuevo, n: (anterior?.n ?? 0) + 1 }));
  }, []);

  useEffect(() => {
    if (!aviso) return;
    const temporizador = window.setTimeout(() => setAviso(null), DURACION_AVISO_MS);
    return () => window.clearTimeout(temporizador);
  }, [aviso]);

  return (
    <ContextoAvisos.Provider value={mostrar}>
      {children}
      <div className={estilos.region} role="status" aria-live="polite" data-avisos="">
        {aviso && (
          <div key={aviso.n} className={`glass-surface ${estilos.aviso}`}>
            <p className={estilos.texto}>{aviso.texto}</p>
            <div className={estilos.acciones}>
              {aviso.accion && (
                <Link className={clasesBoton('principal')} to={aviso.accion.a} onClick={() => setAviso(null)}>
                  {aviso.accion.texto}
                </Link>
              )}
              <button type="button" className={estilos.cerrar} onClick={() => setAviso(null)} aria-label="Cerrar aviso">
                ✕
              </button>
            </div>
          </div>
        )}
      </div>
    </ContextoAvisos.Provider>
  );
}
