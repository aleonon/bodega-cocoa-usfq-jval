import { createContext, useContext } from 'react';

export type Aviso = {
  texto: string;
  /**
   * Acción opcional: un enlace (`a`, p. ej. «Iniciar sesión» → /entrar?volver=…)
   * o un botón (`alPulsar`, p. ej. «Actualizar estado»). Al usarla, el aviso se cierra.
   */
  accion?: { texto: string; a: string } | { texto: string; alPulsar: () => void };
};

/** Muestra un aviso global (role="status") que se cierra solo a los 8 segundos. */
export const ContextoAvisos = createContext<(aviso: Aviso) => void>(() => {});

export function useAviso() {
  return useContext(ContextoAvisos);
}

export const DURACION_AVISO_MS = 8000;
