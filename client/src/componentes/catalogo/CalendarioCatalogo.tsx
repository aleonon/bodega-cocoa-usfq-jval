// Calendario del catálogo (CA-6.3, CA-6.4). Reutiliza el selector de ventana del
// carrito (SelectorVentana, sin editarlo) y las horas de app_settings (leerHorario).
import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { leerHorario } from '../../api/carrito';
import { AVISO_SIN_SESION_DISPONIBILIDAD, type EstadoDisponibilidad } from '../../estado/useDisponibilidad';
import { useCarga } from '../../estado/useCarga';
import { errorDeRango } from '../../utils/disponibilidad';
import { isoEcuador, partesEcuador } from '../../utils/fechas';
import { clasesBoton } from '../Boton/clasesBoton';
import { SelectorVentana, type ValoresVentana } from '../carrito/SelectorVentana';
import { MensajeError } from '../MensajeError/MensajeError';
import estilos from './Catalogo.module.css';

const valoresDe = (desde: string | null, hasta: string | null): ValoresVentana => {
  const a = desde && !Number.isNaN(Date.parse(desde)) ? partesEcuador(desde) : null;
  const b = hasta && !Number.isNaN(Date.parse(hasta)) ? partesEcuador(hasta) : null;
  return { fechaInicio: a?.fecha ?? '', horaInicio: a?.hora ?? '', fechaFin: b?.fecha ?? '', horaFin: b?.hora ?? '' };
};

type Props = {
  desde: string | null;
  hasta: string | null;
  /** Error del rango que vino en la URL (p. ej. un enlace viejo con fecha pasada). */
  errorUrl: string | null;
  ahora: number;
  estado: EstadoDisponibilidad;
  reintentar: () => void;
  alElegir: (desde: string, hasta: string) => void;
};

export function CalendarioCatalogo({ desde, hasta, errorUrl, ahora, estado, reintentar, alElegir }: Props) {
  const horario = useCarga(leerHorario);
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
      {horario.estado.tipo === 'error' && (
        <MensajeError mensaje="No pudimos cargar los horarios. Inténtalo de nuevo." onReintentar={horario.reintentar} />
      )}
      {horario.estado.tipo === 'listo' && (
        <SelectorVentana
          valores={valores}
          horario={horario.estado.datos}
          error={error ?? errorUrl}
          ahora={ahora}
          cargando={estado.tipo === 'consultando'}
          deshabilitado={false}
          onCambiar={(v) => { setValores(v); if (error) setError(null); }}
          onEnviar={enviar}
        />
      )}
      {estado.tipo === 'sin_sesion' && (
        <div className={estilos.avisoCalendario}>
          <p>{AVISO_SIN_SESION_DISPONIBILIDAD}</p>
          <Link className={clasesBoton('principal')} to={`/entrar?volver=${volver}`}>Iniciar sesión</Link>
        </div>
      )}
      {estado.tipo === 'cuenta' && <p className={estilos.avisoCalendario}>{estado.mensaje}</p>}
      {estado.tipo === 'error' && <MensajeError mensaje={estado.mensaje} onReintentar={reintentar} />}
    </section>
  );
}
