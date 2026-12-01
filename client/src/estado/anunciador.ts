import { createContext, useContext } from 'react';

/**
 * Anuncia un texto a lectores de pantalla desde UNA sola región viva compartida
 * (en Disposicion), en vez de una región por tarjeta.
 */
export const ContextoAnunciador = createContext<(mensaje: string) => void>(() => {});

export function useAnunciar() {
  return useContext(ContextoAnunciador);
}
