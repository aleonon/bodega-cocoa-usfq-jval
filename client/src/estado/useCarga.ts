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
  // Cada resultado guarda la clave con la que se pidió: si la clave cambió (otro
  // slug), el resultado viejo no se muestra y la pantalla vuelve a «cargando».
  const [resultado, setResultado] = useState<{ clave: string; estado: EstadoCarga<T> } | null>(null);
  const [intento, setIntento] = useState(0);
  const cargarRef = useRef(cargar);

  useEffect(() => {
    cargarRef.current = cargar;
  });

  useEffect(() => {
    let vigente = true;
    cargarRef.current().then(
      (datos) => { if (vigente) setResultado({ clave, estado: { tipo: 'listo', datos } }); },
      (error: unknown) => { if (vigente) setResultado({ clave, estado: { tipo: 'error', mensaje: mensajeDe(error) } }); },
    );
    return () => { vigente = false; };
  }, [clave, intento]);

  const reintentar = useCallback(() => {
    setResultado(null);
    setIntento((n) => n + 1);
  }, []);

  const estado: EstadoCarga<T> =
    resultado && resultado.clave === clave ? resultado.estado : { tipo: 'cargando' };
  return { estado, reintentar };
}

// Solo los errores pensados para la persona (marcados con `paraLaPersona`, como
// ErrorCatalogo) muestran su texto; cualquier otro usa un mensaje genérico.
function mensajeDe(error: unknown): string {
  return error instanceof Error && 'paraLaPersona' in error ? error.message : MENSAJE_GENERICO;
}
