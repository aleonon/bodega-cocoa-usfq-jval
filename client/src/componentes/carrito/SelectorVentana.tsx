import { useEffect, useId, useRef, type FormEvent } from 'react';
import type { Horario } from '../../api/carrito';
import { partesEcuador } from '../../utils/fechas';
import { HORARIO_EN_TEXTO, HORAS_PERMITIDAS } from '../../utils/horario';
import { Boton } from '../Boton/Boton';
import estilos from './Carrito.module.css';

export type ValoresVentana = { fechaInicio: string; horaInicio: string; fechaFin: string; horaFin: string };

type Props = {
  valores: ValoresVentana;
  /** Reglas de app_settings. Las horas ofrecidas ya no salen de aquí sino de HORAS_PERMITIDAS. */
  horario: Horario;
  error: string | null;
  /** Instante actual (ms), para el mínimo del calendario. */
  ahora: number;
  cargando: boolean;
  deshabilitado: boolean;
  onCambiar: (valores: ValoresVentana) => void;
  onEnviar: (evento: FormEvent<HTMLFormElement>) => void;
  /** Leyenda del grupo de fechas. Por defecto, «Fechas de retiro y devolución». */
  titulo?: string;
  /** Texto de ayuda bajo la leyenda. Por defecto, el del carrito (ventana única, 24 h y horario de atención). */
  ayuda?: string;
};

/**
 * Una sola ventana de retiro y devolución para todo el carrito (CA-3.3), en hora de
 * Ecuador y 24 h. Las horas salen de HORAS_PERMITIDAS (utils/horario); la base vuelve a validar todo.
 */
export function SelectorVentana({
  valores, error, ahora, cargando, deshabilitado, onCambiar, onEnviar,
  titulo = 'Fechas de retiro y devolución', ayuda,
}: Props) {
  const id = useId();
  const primerCampo = useRef<HTMLInputElement>(null);
  // Error de validación «con foco accesible» (DESIGN.md §6): se vuelve al primer campo.
  useEffect(() => { if (error) primerCampo.current?.focus(); }, [error]);
  const idAyuda = `${id}-ayuda`;
  const idError = `${id}-error`;
  const hoy = partesEcuador(ahora).fecha;
  const describe = error ? `${idAyuda} ${idError}` : idAyuda;
  const cambiar = (campo: keyof ValoresVentana) =>
    (e: { target: { value: string } }) => onCambiar({ ...valores, [campo]: e.target.value });

  const campoFecha = (campo: 'fechaInicio' | 'fechaFin', etiqueta: string, minimo: string) => (
    <div className={estilos.campo}>
      <label className={estilos.etiqueta} htmlFor={`${id}-${campo}`}>{etiqueta}</label>
      <input id={`${id}-${campo}`} ref={campo === 'fechaInicio' ? primerCampo : undefined}
        className={estilos.entrada} type="date" min={minimo} required
        value={valores[campo]} onChange={cambiar(campo)} aria-invalid={error ? true : undefined} aria-describedby={describe} />
    </div>
  );
  const campoHora = (campo: 'horaInicio' | 'horaFin', etiqueta: string, horas: readonly string[]) => (
    <div className={estilos.campo}>
      <label className={estilos.etiqueta} htmlFor={`${id}-${campo}`}>{etiqueta}</label>
      <select id={`${id}-${campo}`} className={estilos.entrada} required value={valores[campo]} onChange={cambiar(campo)}
        aria-invalid={error ? true : undefined} aria-describedby={describe}>
        <option value="">Elige la hora</option>
        {horas.map((h) => <option key={h} value={h}>{h}</option>)}
      </select>
    </div>
  );

  return (
    <form className={estilos.panel} onSubmit={onEnviar} noValidate>
      <fieldset className={estilos.grupo}>
        <legend className={estilos.leyenda}>{titulo}</legend>
        <p id={idAyuda} className={estilos.ayuda}>
          {ayuda ?? `Una sola ventana para todo el carrito. Hora de Ecuador, formato 24 h. Retiros y devoluciones ${HORARIO_EN_TEXTO}.`}
        </p>
        <div className={estilos.rejilla}>
          {campoFecha('fechaInicio', 'Retiro: fecha', hoy)}
          {campoHora('horaInicio', 'Retiro: hora', HORAS_PERMITIDAS)}
          {campoFecha('fechaFin', 'Devolución: fecha', valores.fechaInicio > hoy ? valores.fechaInicio : hoy)}
          {campoHora('horaFin', 'Devolución: hora', HORAS_PERMITIDAS)}
        </div>
        {error && <p id={idError} className={estilos.errorCampo} role="alert">{error}</p>}
      </fieldset>
      <div>
        <Boton type="submit" variante="secundario" cargando={cargando} disabled={deshabilitado}
          textoCargando="Consultando disponibilidad…">
          Consultar disponibilidad
        </Boton>
      </div>
    </form>
  );
}
