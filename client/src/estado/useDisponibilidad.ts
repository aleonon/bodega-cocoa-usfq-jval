// Disponibilidad del catálogo para un rango (CA-6.3, CA-6.4).
// - UNA consulta por cambio de rango (no una por tarjeta).
// - Cada resultado guarda la clave (rango + ids) con la que se pidió: si el rango cambia
//   mientras carga, la respuesta vieja no se muestra.
// - Sin sesión o sin cuenta habilitada NO se llama a la base (get_availability no se
//   concede a anon y exige cuenta habilitada): se explica en su lugar.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { consultarDisponibilidad, ErrorDisponibilidad } from '../api/catalogo';
import { useSesion } from './Sesion';

export const AVISO_SIN_SESION_DISPONIBILIDAD = 'Inicia sesión para ver la disponibilidad por fechas.';

export type EstadoDisponibilidad =
  | { tipo: 'sin_rango' }
  | { tipo: 'sin_sesion' }
  | { tipo: 'cuenta'; mensaje: string }
  | { tipo: 'error_perfil' }
  | { tipo: 'consultando' }
  | { tipo: 'error'; mensaje: string }
  | { tipo: 'listo'; libres: Map<number, number> };

type Resultado = { clave: string; estado: EstadoDisponibilidad };

/**
 * `rango` es null si no hay rango elegido (o si no es válido). `ids` son los productos
 * a consultar (equipos y componentes de kits); null mientras el catálogo no termina de cargar.
 */
export function useDisponibilidad(rango: { desde: string; hasta: string } | null, ids: number[] | null) {
  const { usuario, perfil, puedeSolicitar, cargando: cargandoSesion, errorPerfil, recargarPerfil } = useSesion();
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [intento, setIntento] = useState(0);
  // Último resultado bueno: si la clave vuelve a ser la misma (p. ej. los kits pasaron
  // por «cargando» al reintentar), se reutiliza en vez de repetir la consulta.
  const ultimoListo = useRef<Resultado | null>(null);

  const idsOrdenados = useMemo(() => (ids ? [...new Set(ids)].sort((a, b) => a - b) : null), [ids]);
  const clave = rango && idsOrdenados ? `${rango.desde}|${rango.hasta}|${idsOrdenados.join(',')}|${intento}` : '';
  const debeConsultar = Boolean(clave) && !cargandoSesion && puedeSolicitar;

  useEffect(() => {
    if (!debeConsultar || !rango || !idsOrdenados) return;
    // El resultado guardado para esta misma clave sigue valiendo: no se repite la consulta.
    if (ultimoListo.current?.clave === clave) return;
    let vigente = true;
    consultarDisponibilidad(idsOrdenados, rango.desde, rango.hasta).then(
      (libres) => {
        if (!vigente) return;
        const r: Resultado = { clave, estado: { tipo: 'listo', libres } };
        ultimoListo.current = r;
        setResultado(r);
      },
      (e: unknown) => {
        if (!vigente) return;
        const estado: EstadoDisponibilidad = e instanceof ErrorDisponibilidad && e.motivo === 'sesion'
          ? { tipo: 'sin_sesion' }
          : e instanceof ErrorDisponibilidad && e.motivo === 'cuenta'
            ? { tipo: 'cuenta', mensaje: e.message }
            : { tipo: 'error', mensaje: e instanceof Error && 'paraLaPersona' in e ? e.message : 'No pudimos consultar la disponibilidad.' };
        setResultado({ clave, estado });
      },
    );
    return () => { vigente = false; };
    // clave ya resume rango, ids e intento
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debeConsultar, clave]);

  const reintentar = useCallback(() => {
    if (errorPerfil) void recargarPerfil();
    else setIntento((n) => n + 1);
  }, [errorPerfil, recargarPerfil]);

  // Sesión y cuenta se avisan desde el principio, aunque todavía no haya rango:
  // así nadie llena el formulario para enterarse después de que no puede consultar.
  let estado: EstadoDisponibilidad;
  if (cargandoSesion) estado = rango ? { tipo: 'consultando' } : { tipo: 'sin_rango' };
  else if (!usuario) estado = { tipo: 'sin_sesion' };
  else if (errorPerfil) estado = { tipo: 'error_perfil' };
  else if (!puedeSolicitar) {
    estado = {
      tipo: 'cuenta',
      mensaje: perfil?.estado === 'pendiente'
        ? 'Tu cuenta está en revisión; podrás ver la disponibilidad cuando COCOA la habilite.'
        : 'Tu cuenta no está habilitada para ver la disponibilidad por fechas.',
    };
  } else if (!rango) estado = { tipo: 'sin_rango' };
  else if (resultado && resultado.clave === clave) estado = resultado.estado;
  else estado = { tipo: 'consultando' };

  return { estado, reintentar };
}
