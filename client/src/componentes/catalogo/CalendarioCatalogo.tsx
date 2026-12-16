// Calendario del catálogo (CA-6.3, CA-6.4). Reutiliza el selector de ventana del
// carrito (SelectorVentana, sin editarlo); las horas salen de utils/horario.
import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { Horario } from '../../api/carrito';
import { AVISO_SIN_SESION_DISPONIBILIDAD, type EstadoDisponibilidad } from '../../estado/useDisponibilidad';
import { errorDeRango } from '../../utils/disponibilidad';
import { isoEcuador, partesEcuador } from '../../utils/fechas';
import { horaPermitidaOVacia } from '../../utils/horario';
import { clasesBoton } from '../Boton/clasesBoton';
import { SelectorVentana, type ValoresVentana } from '../carrito/SelectorVentana';
import { MensajeError } from '../MensajeError/MensajeError';
import estilos from './Catalogo.module.css';

const valoresDe = (desde: string | null, hasta: string | null): ValoresVentana => {
  const a = desde && !Number.isNaN(Date.parse(desde)) ? partesEcuador(desde) : null;
  const b = hasta && !Number.isNaN(Date.parse(hasta)) ? partesEcuador(hasta) : null;
  // Una hora fuera del horario (enlace viejo) se muestra como «Elige la hora».
  return { fechaInicio: a?.fecha ?? '', horaInicio: horaPermitidaOVacia(a?.hora ?? ''),
    fechaFin: b?.fecha ?? '', horaFin: horaPermitidaOVacia(b?.hora ?? '') };
};

type Props = {
  /** Horario de app_settings; la página lo carga. Las horas salen de utils/horario. */
  horario: { tipo: 'cargando' } | { tipo: 'error'; reintentar: () => void } | { tipo: 'listo'; datos: Horario };
  desde: string | null;
  hasta: string | null;
  /** Error del rango que vino en la URL (p. ej. un enlace viejo con fecha pasada). */
  errorUrl: string | null;
  ahora: number;
  estado: EstadoDisponibilidad;
  reintentar: () => void;
  alElegir: (desde: string, hasta: string) => void;
};

/**
 * La página le pone `key` con el rango: si la URL cambia (atrás/adelante, «Quitar filtros»),
 * el formulario se rearma con las fechas nuevas.
 */
export function CalendarioCatalogo({ horario, desde, hasta, errorUrl, ahora, estado, reintentar, alElegir }: Props) {
  const ubicacion = useLocation();
  const [valores, setValores] = useState<ValoresVentana>(() => valoresDe(desde, hasta));
  const [error, setError] = useState<string | null>(null);

  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const { fechaInicio, horaInicio, fechaFin, horaFin } = valores;
    if (!fechaInicio || !horaInicio || !fechaFin || !horaFin) {
      setError('Elige la fecha y hora de inicio y de fin.');
      return;
    }
    const nuevoDesde = isoEcuador(fechaInicio, horaInicio);
    const nuevoHasta = isoEcuador(fechaFin, horaFin);
    const problema = errorDeRango(nuevoDesde, nuevoHasta, Date.now());
    setError(problema);
    if (!problema) alElegir(nuevoDesde, nuevoHasta); // la consulta la dispara el cambio de URL
  }

  const volver = encodeURIComponent(`${ubicacion.pathname}${ubicacion.search}`);

  return (
    <section className={estilos.calendario} aria-labelledby="titulo-calendario">
      <h2 id="titulo-calendario" className={estilos.tituloCalendario}>Disponibilidad por fechas</h2>
      {horario.tipo === 'error' && (
        <MensajeError mensaje="No pudimos cargar los horarios. Inténtalo de nuevo." onReintentar={horario.reintentar} />
      )}
      {horario.tipo === 'listo' && (
        <SelectorVentana
          valores={valores}
          horario={horario.datos}
          // Solo el error del formulario va aquí: el selector mueve el foco al campo cuando
          // hay error, y un error que viene en la URL no debe robar el foco al abrir la página.
          error={error}
          ahora={ahora}
          cargando={estado.tipo === 'consultando'}
          deshabilitado={false}
          onCambiar={(v) => { setValores(v); if (error) setError(null); }}
          onEnviar={enviar}
        />
      )}
      {!error && errorUrl && <p className={estilos.errorRango} role="alert">{errorUrl}</p>}
      {/* Región viva: anuncia una sola vez el resultado de la consulta (no 30 tarjetas). */}
      <p className="solo-lector" role="status">
        {estado.tipo === 'consultando' ? 'Consultando disponibilidad…' : estado.tipo === 'listo' ? 'Disponibilidad actualizada.' : ''}
      </p>
      {estado.tipo === 'sin_sesion' && (
        <div className={estilos.avisoCalendario} role="status">
          <p>{AVISO_SIN_SESION_DISPONIBILIDAD}</p>
          <Link className={clasesBoton('principal')} to={`/entrar?volver=${volver}`}>Iniciar sesión</Link>
        </div>
      )}
      {estado.tipo === 'cuenta' && <p className={estilos.avisoCalendario} role="status">{estado.mensaje}</p>}
      {estado.tipo === 'error_perfil' && (
        <MensajeError mensaje="No pudimos comprobar tu cuenta para ver la disponibilidad." onReintentar={reintentar} />
      )}
      {estado.tipo === 'error' && <MensajeError mensaje={estado.mensaje} onReintentar={reintentar} />}
    </section>
  );
}
