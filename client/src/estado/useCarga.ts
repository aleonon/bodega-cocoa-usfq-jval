import { useCallback, useEffect, useRef, useState } from 'react';

export type EstadoCarga<T> =
  | { tipo: 'cargando' }
  | { tipo: 'error'; mensaje: string }
  | { tipo: 'listo'; datos: T };

const MENSAJE_GENERICO = 'No pudimos cargar esta información. Inténtalo de nuevo.';

/**
 * Ejecuta `cargar` al montar y cada vez que cambia `clave` (por ejemplo, el slug),
 * y expone los tres estados de pantalla. `reintentar` vuelve a pedir los datos.
 */
export function useCarga<T>(cargar: () => Promise<T>, clave = '') {
  const [estado, setEstado] = useState<EstadoCarga<T>>({ tipo: 'cargando' });
  const [intento, setIntento] = useState(0);
  const cargarRef = useRef(cargar);

  useEffect(() => {
    cargarRef.current = cargar;
  });

  useEffect(() => {
    let vigente = true;
    cargarRef.current().then(
      (datos) => { if (vigente) setEstado({ tipo: 'listo', datos }); },
      (error: unknown) => { if (vigente) setEstado({ tipo: 'error', mensaje: mensajeDe(error) }); },
    );
    return () => { vigente = false; };
  }, [clave, intento]);

  const reintentar = useCallback(() => {
    setEstado({ tipo: 'cargando' });
    setIntento((n) => n + 1);
  }, []);

  return { estado, reintentar };
}

// Solo los errores pensados para la persona (marcados con `paraLaPersona`, como
// ErrorCatalogo) muestran su texto; cualquier otro usa un mensaje genérico.
function mensajeDe(error: unknown): string {
  return error instanceof Error && 'paraLaPersona' in error ? error.message : MENSAJE_GENERICO;
}
