import { createContext, useContext } from 'react';

export type Aviso = {
  texto: string;
  /** Acción opcional, por ejemplo «Iniciar sesión» → /entrar?volver=… */
  accion?: { texto: string; a: string };
};

/** Muestra un aviso global (role="status") que se cierra solo a los 8 segundos. */
export const ContextoAvisos = createContext<(aviso: Aviso) => void>(() => {});

export function useAviso() {
  return useContext(ContextoAvisos);
}

export const DURACION_AVISO_MS = 8000;
