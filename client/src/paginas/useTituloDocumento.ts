import { useEffect } from 'react';

// Los hooks de React deben empezar con «use» (regla de react-hooks).
/** Pone el título de la pestaña: «Catálogo · Bodega COCOA». */
export function useTituloDocumento(titulo: string) {
  useEffect(() => {
    document.title = titulo === 'Bodega COCOA' ? titulo : `${titulo} · Bodega COCOA`;
  }, [titulo]);
}
