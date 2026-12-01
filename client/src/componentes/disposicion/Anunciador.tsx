import { useCallback, useState, type ReactNode } from 'react';
import { ContextoAnunciador } from '../../estado/anunciador';

/** Región viva única, siempre presente (vacía pero no oculta con display:none). */
export function Anunciador({ children }: { children: ReactNode }) {
  const [mensaje, setMensaje] = useState('');
  // Si se repite el mismo texto, se alterna un espacio fino para que se vuelva a anunciar.
  const anunciar = useCallback((texto: string) => {
    setMensaje((anterior) => (anterior === texto ? `${texto}\u2009` : texto));
  }, []);
  return (
    <ContextoAnunciador.Provider value={anunciar}>
      {children}
      <p className="solo-lector" role="status" aria-live="polite" data-anunciador="">{mensaje}</p>
    </ContextoAnunciador.Provider>
  );
}
