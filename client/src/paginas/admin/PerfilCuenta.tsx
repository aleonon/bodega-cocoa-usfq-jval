// Perfil de una cuenta en la pestaña «Cuentas» (CA-8.2, CA-8.3, CA-8.4, CA-8.6): historial,
// calificación con estrellas, multas y sanciones, y el interruptor «Bloquear usuario».
// Se despliega dentro de la tarjeta (sin modal). Toda regla la vuelve a validar la base.
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  calificarCuenta, cumplirSancion, ErrorCuentasAdmin, historialCuenta, MOTIVOS_RAPIDOS, registrarSancion,
  type CuentaAdmin, type Historial, type MotivoRapido, type TipoSancion,
} from '../../api/cuentasAdmin';
import { Boton } from '../../componentes/Boton/Boton';
import formulario from '../../componentes/carrito/Carrito.module.css';
import catalogo from '../../componentes/catalogo/Catalogo.module.css';
import avisos from '../../componentes/cuenta/Cuenta.module.css';
import { Esqueleto } from '../../componentes/Esqueleto/Esqueleto';
import { MensajeError } from '../../componentes/MensajeError/MensajeError';
import { fechaHora } from '../../utils/fechas';
import { caracteresVisibles } from '../../utils/texto';
import estilos from './PerfilCuenta.module.css';

const TEXTO_MIN = 5;
const TEXTO_MAX = 500;
const MENSAJE_GENERICO = 'No pudimos completar esta acción. Revisa tu conexión e inténtalo de nuevo.';
const TEXTO_MOTIVO = Object.fromEntries(MOTIVOS_RAPIDOS.map((m) => [m.valor, m.texto])) as Record<MotivoRapido, string>;
const USD = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });

const mensajeDe = (e: unknown) => (e instanceof ErrorCuentasAdmin ? e.message : MENSAJE_GENERICO);
/** Largo como lo cuenta la base para el máximo (char_length sin espacios de los extremos). */
const largo = (texto: string) => [...texto.trim()].length;
const estrellasTexto = (n: number) => `${n} ${n === 1 ? 'estrella' : 'estrellas'}`;

type Carga = { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'listo'; historial: Historial };
type Aviso = { tono: 'exito' | 'error'; texto: string } | null;

type Props = {
  cuenta: CuentaAdmin;
  /** Otra acción de la pestaña está en curso: no se permite otra. */
  bloqueada: boolean;
  /** true mientras se bloquea o desbloquea ESTA cuenta (lo maneja la pestaña). */
  cambiandoEstado: boolean;
  /** null = salió bien; si no, el error, que se muestra junto al interruptor (CA-8.4). */
  alBloquear: (motivo: string) => Promise<string | null>;
  alDesbloquear: () => Promise<string | null>;
  /** Avisa que cambió una calificación (la lista recalcula el promedio). */
  alCalificar: () => void;
};

export function PerfilCuenta({ cuenta, bloqueada, cambiandoEstado, alBloquear, alDesbloquear, alCalificar }: Props) {
  const id = useId();
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' });
  const [ocupado, setOcupado] = useState<'calificar' | 'sancionar' | `cumplir-${number}` | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  const enCurso = useRef(false); // doble clic: corta antes de que React repinte
  const zonaAviso = useRef<HTMLDivElement>(null);
  const nombre = cuenta.nombre?.trim() || cuenta.correo;
  const inactivo = bloqueada || cambiandoEstado || ocupado !== null;

  const cargar = useCallback(async () => {
    setCarga({ tipo: 'cargando' });
    try {
      setCarga({ tipo: 'listo', historial: await historialCuenta(cuenta.id) });
    } catch (e) {
      setCarga({ tipo: 'error', mensaje: mensajeDe(e) });
    }
  }, [cuenta.id]);

  useEffect(() => {
    let vigente = true;
    historialCuenta(cuenta.id).then(
      (historial) => { if (vigente) setCarga({ tipo: 'listo', historial }); },
      (e: unknown) => { if (vigente) setCarga({ tipo: 'error', mensaje: mensajeDe(e) }); },
    );
    return () => { vigente = false; };
  }, [cuenta.id]);

  useEffect(() => { if (aviso) zonaAviso.current?.focus(); }, [aviso]);

  /** Ejecuta una acción del perfil. Si sale bien, recarga el historial sin esqueleto. */
  async function actuar(clave: NonNullable<typeof ocupado>, accion: () => Promise<void>, exito: string): Promise<boolean> {
    if (enCurso.current) return false;
    enCurso.current = true;
    setOcupado(clave);
    setAviso(null);
    try {
      await accion();
      try {
        setCarga({ tipo: 'listo', historial: await historialCuenta(cuenta.id) });
      } catch {
        /* lo guardado está guardado; el historial anterior sigue a la vista */
      }
      setAviso({ tono: 'exito', texto: exito });
      return true;
    } catch (e) {
      setAviso({ tono: 'error', texto: mensajeDe(e) });
      return false;
    } finally {
      enCurso.current = false;
      setOcupado(null);
    }
  }

  return (
    <div id={`perfil-${cuenta.id}`} className={estilos.perfil} aria-label={`Perfil de ${nombre}`} role="region">
      {aviso && (
        <div ref={zonaAviso} tabIndex={-1} role={aviso.tono === 'error' ? 'alert' : 'status'}
          className={`${avisos.panel} ${avisos[aviso.tono]}`}>
          <p>{aviso.texto}</p>
        </div>
      )}

      <section className={estilos.bloque} aria-labelledby={`${id}-historial`}>
        <h4 id={`${id}-historial`} className={estilos.subtitulo}>Historial</h4>
        {carga.tipo === 'cargando' && <Esqueleto etiqueta="Cargando historial…" lineas={3} />}
        {carga.tipo === 'error' && <MensajeError mensaje={carga.mensaje} onReintentar={() => void cargar()} />}
        {carga.tipo === 'listo' && (
          <HistorialCuenta historial={carga.historial} inactivo={inactivo} ocupado={ocupado}
            alCumplir={(s) => actuar(`cumplir-${s}`, () => cumplirSancion(s), 'Sanción marcada como cumplida.')} />
        )}
      </section>

      <FormularioCalificar inactivo={inactivo} guardando={ocupado === 'calificar'}
        alGuardar={async (estrellas, observacion, motivos) => {
          const ok = await actuar('calificar', () => calificarCuenta(cuenta.id, estrellas, observacion, motivos), 'Calificación guardada.');
          if (ok) alCalificar();
          return ok;
        }} />

      <FormularioSancion inactivo={inactivo} guardando={ocupado === 'sancionar'}
        alRegistrar={(tipo, descripcion, monto) => actuar('sancionar', () => registrarSancion(cuenta.id, tipo, descripcion, monto),
          tipo === 'multa' ? 'Multa registrada.' : 'Sanción registrada.')} />

      <BloquearUsuario cuenta={cuenta} inactivo={bloqueada || ocupado !== null} cambiando={cambiandoEstado}
        alBloquear={alBloquear} alDesbloquear={alDesbloquear} />
    </div>
  );
}

// ------------------------------------------------------------ historial
type PropsHistorial = {
  historial: Historial;
  inactivo: boolean;
  ocupado: string | null;
  alCumplir: (idSancion: number) => Promise<boolean>;
};

function HistorialCuenta({ historial, inactivo, ocupado, alCumplir }: PropsHistorial) {
  const { calificaciones, sanciones } = historial;
  if (calificaciones.length === 0 && sanciones.length === 0) {
    return <p className={estilos.meta}>Todavía no tiene calificaciones, multas ni sanciones.</p>;
  }
  return (
    <>
      {sanciones.length > 0 && (
        <ul className={estilos.historial} aria-label="Multas y sanciones">
          {sanciones.map((s) => {
            const titulo = s.tipo === 'multa' ? 'Multa' : 'Sanción';
            return (
              <li key={`s${s.id}`} className={estilos.entrada}>
                <p className={estilos.cabeceraEntrada}>
                  <span>{titulo}{s.montoUsd !== null ? ` · ${USD.format(s.montoUsd)}` : ''}</span>
                  <span>{s.estado === 'vigente' ? '● Vigente' : '✓ Cumplida'}</span>
                </p>
                <p>{s.descripcion}</p>
                <p className={estilos.meta}>
                  {fechaHora(s.fecha)}{s.autor ? ` · ${s.autor}` : ''}
                  {s.estado === 'cumplida' && s.cumplidaEl ? ` · Cumplida: ${fechaHora(s.cumplidaEl)}` : ''}
                </p>
                {s.estado === 'vigente' && (
                  <div>
                    <Boton variante="secundario" disabled={inactivo} cargando={ocupado === `cumplir-${s.id}`}
                      textoCargando="Guardando…" onClick={() => void alCumplir(s.id)}
                      aria-label={`Marcar cumplida: ${titulo.toLowerCase()} «${s.descripcion}»`}>
                      Marcar cumplida
                    </Boton>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {calificaciones.length > 0 && (
        <ul className={estilos.historial} aria-label="Calificaciones">
          {calificaciones.map((c) => (
            <li key={`c${c.id}`} className={estilos.entrada}>
              <p className={estilos.cabeceraEntrada}>
                <span aria-hidden="true">{'★'.repeat(c.estrellas)}{'☆'.repeat(5 - c.estrellas)}</span>
                <span>{estrellasTexto(c.estrellas)}</span>
              </p>
              {c.motivos.length > 0 && <p className={estilos.meta}>Motivos: {c.motivos.map((m) => TEXTO_MOTIVO[m] ?? m).join(', ')}</p>}
              {c.observacion && <p>{c.observacion}</p>}
              <p className={estilos.meta}>{fechaHora(c.fecha)}{c.autor ? ` · ${c.autor}` : ''}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ------------------------------------------------------------ calificar (CA-8.2)
type PropsCalificar = {
  inactivo: boolean;
  guardando: boolean;
  alGuardar: (estrellas: number, observacion: string, motivos: MotivoRapido[]) => Promise<boolean>;
};

function FormularioCalificar({ inactivo, guardando, alGuardar }: PropsCalificar) {
  const id = useId();
  const [estrellas, setEstrellas] = useState(0);
  const [observacion, setObservacion] = useState('');
  const [motivos, setMotivos] = useState<MotivoRapido[]>([]);
  const [errores, setErrores] = useState<{ estrellas?: string; observacion?: string }>({});
  const primeraEstrella = useRef<HTMLInputElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);

  // Los motivos rápidos se guardan aparte (quick_reasons): el chip solo se alterna y no
  // escribe en la observación, así el texto no sale duplicado en el historial.
  function alternarMotivo(valor: MotivoRapido) {
    setMotivos(motivos.includes(valor) ? motivos.filter((m) => m !== valor) : [...motivos, valor]);
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    const nuevos: typeof errores = {};
    if (estrellas < 1) nuevos.estrellas = 'Elige de 1 a 5 estrellas.';
    // CA-8.6: vacía es válida (solo estrellas); si se escribe algo, 5 caracteres visibles.
    if (observacion !== '' && caracteresVisibles(observacion) < TEXTO_MIN) {
      nuevos.observacion = `Escribe una observación de al menos ${TEXTO_MIN} caracteres o déjala vacía.`;
    } else if (largo(observacion) > TEXTO_MAX) {
      nuevos.observacion = `La observación no puede pasar de ${TEXTO_MAX} caracteres.`;
    }
    setErrores(nuevos);
    if (nuevos.estrellas) { primeraEstrella.current?.focus(); return; }
    if (nuevos.observacion) { campo.current?.focus(); return; }
    if (await alGuardar(estrellas, observacion, motivos)) {
      setEstrellas(0);
      setObservacion('');
      setMotivos([]);
    }
  }

  return (
    <form className={estilos.bloque} onSubmit={enviar} noValidate aria-labelledby={`${id}-titulo`}>
      <h4 id={`${id}-titulo`} className={estilos.subtitulo}>Calificar</h4>
      <div className={formulario.campo}>
        <span id={`${id}-estrellas`} className={formulario.etiqueta}>Calificación</span>
        <div role="radiogroup" aria-labelledby={`${id}-estrellas`} aria-required="true"
          aria-invalid={errores.estrellas ? true : undefined}
          aria-describedby={errores.estrellas ? `${id}-estrellas-error` : undefined}
          className={`${estilos.estrellas} ${errores.estrellas ? estilos.grupoInvalido : ''}`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className={estilos.estrella}>
              <input ref={n === 1 ? primeraEstrella : undefined} type="radio" name={`${id}-estrellas`} value={n}
                checked={estrellas === n} disabled={inactivo} aria-label={estrellasTexto(n)}
                onChange={() => { setEstrellas(n); if (errores.estrellas) setErrores({ ...errores, estrellas: undefined }); }} />
              <span aria-hidden="true">{n <= estrellas ? '★' : '☆'}</span>
            </label>
          ))}
          <span className={estilos.textoEstrellas} aria-hidden="true">{estrellas ? estrellasTexto(estrellas) : 'Sin elegir'}</span>
        </div>
        {errores.estrellas && <p id={`${id}-estrellas-error`} className={formulario.errorCampo} role="alert">{errores.estrellas}</p>}
      </div>

      <div className={formulario.campo}>
        <span id={`${id}-motivos`} className={formulario.etiqueta}>Motivos rápidos (opcional)</span>
        <ul className={catalogo.chips} aria-labelledby={`${id}-motivos`}>
          {MOTIVOS_RAPIDOS.map((m) => (
            <li key={m.valor}>
              <button type="button" className={catalogo.chip} aria-pressed={motivos.includes(m.valor)}
                disabled={inactivo} onClick={() => alternarMotivo(m.valor)}>
                {m.texto}
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className={formulario.campo}>
        <label className={formulario.etiqueta} htmlFor={`${id}-obs`}>Observación (opcional)</label>
        <textarea id={`${id}-obs`} ref={campo} className={formulario.entrada} rows={3} value={observacion}
          aria-invalid={errores.observacion ? true : undefined}
          aria-describedby={`${id}-obs-ayuda${errores.observacion ? ` ${id}-obs-error` : ''}`}
          onChange={(e) => { setObservacion(e.target.value); if (errores.observacion) setErrores({ ...errores, observacion: undefined }); }} />
        <p id={`${id}-obs-ayuda`} className={formulario.ayuda}>
          {largo(observacion)}/{TEXTO_MAX} · Si escribes algo, mínimo {TEXTO_MIN} caracteres. La persona no ve su calificación.
        </p>
        {errores.observacion && <p id={`${id}-obs-error`} className={formulario.errorCampo} role="alert">{errores.observacion}</p>}
      </div>
      <div className={formulario.acciones}>
        <Boton type="submit" cargando={guardando} textoCargando="Guardando…" disabled={inactivo}>Guardar calificación</Boton>
      </div>
    </form>
  );
}

// ------------------------------------------------------------ multas y sanciones (CA-8.3)
type PropsSancion = {
  inactivo: boolean;
  guardando: boolean;
  alRegistrar: (tipo: TipoSancion, descripcion: string, monto: number | null) => Promise<boolean>;
};

const MONTO_MAX = 99999.99;

/**
 * «12», «12.5», «12,50» → { valor: 12.5 }; vacío → { valor: null }. Mismas reglas que
 * 07b (CA-8.3): no negativo, hasta 2 decimales y hasta 99999.99, sin redondear.
 */
function leerMonto(texto: string): { valor: number | null } | { error: string } {
  const t = texto.trim();
  if (t === '') return { valor: null };
  if (t.startsWith('-')) return { error: 'El monto no puede ser negativo.' };
  const partes = /^(\d+)(?:[.,](\d+))?$/.exec(t);
  if (!partes) return { error: 'Escribe un monto en dólares, por ejemplo 12.50, o déjalo vacío.' };
  if ((partes[2] ?? '').length > 2) return { error: 'El monto puede tener como máximo 2 decimales.' };
  const valor = Number(t.replace(',', '.'));
  if (valor > MONTO_MAX) return { error: 'El monto no puede pasar de 99999.99 dólares.' };
  return { valor };
}

function FormularioSancion({ inactivo, guardando, alRegistrar }: PropsSancion) {
  const id = useId();
  const [tipo, setTipo] = useState<TipoSancion>('multa');
  const [descripcion, setDescripcion] = useState('');
  const [monto, setMonto] = useState('');
  const [errores, setErrores] = useState<{ descripcion?: string; monto?: string }>({});
  const campoDescripcion = useRef<HTMLTextAreaElement>(null);
  const campoMonto = useRef<HTMLInputElement>(null);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    const nuevos: typeof errores = {};
    if (caracteresVisibles(descripcion) < TEXTO_MIN) nuevos.descripcion = `Escribe una descripción de al menos ${TEXTO_MIN} caracteres.`;
    else if (largo(descripcion) > TEXTO_MAX) nuevos.descripcion = `La descripción no puede pasar de ${TEXTO_MAX} caracteres.`;
    const leido = leerMonto(monto);
    if ('error' in leido) nuevos.monto = leido.error;
    setErrores(nuevos);
    if (nuevos.descripcion) { campoDescripcion.current?.focus(); return; }
    if (nuevos.monto) { campoMonto.current?.focus(); return; }
    if ('valor' in leido && await alRegistrar(tipo, descripcion, leido.valor)) {
      setDescripcion('');
      setMonto('');
    }
  }

  return (
    <form className={estilos.bloque} onSubmit={enviar} noValidate aria-labelledby={`${id}-titulo`}>
      <h4 id={`${id}-titulo`} className={estilos.subtitulo}>Registrar multa o sanción</h4>
      <div className={formulario.campo}>
        <label className={formulario.etiqueta} htmlFor={`${id}-tipo`}>Tipo</label>
        <select id={`${id}-tipo`} className={formulario.entrada} value={tipo} disabled={inactivo}
          onChange={(e) => setTipo(e.target.value as TipoSancion)}>
          <option value="multa">Multa</option>
          <option value="sancion">Sanción</option>
        </select>
      </div>
      <div className={formulario.campo}>
        <label className={formulario.etiqueta} htmlFor={`${id}-desc`}>Descripción</label>
        <textarea id={`${id}-desc`} ref={campoDescripcion} className={formulario.entrada} rows={3} value={descripcion}
          aria-required="true" aria-invalid={errores.descripcion ? true : undefined}
          aria-describedby={`${id}-desc-ayuda${errores.descripcion ? ` ${id}-desc-error` : ''}`}
          onChange={(e) => { setDescripcion(e.target.value); if (errores.descripcion) setErrores({ ...errores, descripcion: undefined }); }} />
        <p id={`${id}-desc-ayuda`} className={formulario.ayuda}>{largo(descripcion)}/{TEXTO_MAX} · Mínimo {TEXTO_MIN} caracteres.</p>
        {errores.descripcion && <p id={`${id}-desc-error`} className={formulario.errorCampo} role="alert">{errores.descripcion}</p>}
      </div>
      <div className={formulario.campo}>
        <label className={formulario.etiqueta} htmlFor={`${id}-monto`}>Monto en USD (opcional)</label>
        <input id={`${id}-monto`} ref={campoMonto} className={formulario.entrada} type="text" inputMode="decimal"
          autoComplete="off" value={monto}
          aria-invalid={errores.monto ? true : undefined}
          aria-describedby={`${id}-monto-ayuda${errores.monto ? ` ${id}-monto-error` : ''}`}
          onChange={(e) => { setMonto(e.target.value); if (errores.monto) setErrores({ ...errores, monto: undefined }); }} />
        <p id={`${id}-monto-ayuda`} className={formulario.ayuda}>Hasta 99999.99, con 2 decimales como máximo.</p>
        {errores.monto && <p id={`${id}-monto-error`} className={formulario.errorCampo} role="alert">{errores.monto}</p>}
      </div>
      <p className={formulario.ayuda}>Registrar una multa o sanción no bloquea a la persona. Para eso, usa «Bloquear usuario».</p>
      <div className={formulario.acciones}>
        <Boton type="submit" cargando={guardando} textoCargando="Registrando…" disabled={inactivo}>Registrar</Boton>
      </div>
    </form>
  );
}

// ------------------------------------------------------------ bloquear (CA-8.4)
type PropsBloquear = {
  cuenta: CuentaAdmin;
  inactivo: boolean;
  cambiando: boolean;
  alBloquear: (motivo: string) => Promise<string | null>;
  alDesbloquear: () => Promise<string | null>;
};

function BloquearUsuario({ cuenta, inactivo, cambiando, alBloquear, alDesbloquear }: PropsBloquear) {
  const id = useId();
  const bloqueadaAhora = cuenta.estado === 'deshabilitado';
  // Se puede bloquear una cuenta habilitada y desbloquear una bloqueada; las demás, no.
  const disponible = cuenta.estado === 'habilitado' || bloqueadaAhora;
  const [cambiar, setCambiar] = useState(false); // el interruptor se movió y falta confirmar
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  // aria-checked refleja solo lo guardado: mover el interruptor abre la confirmación,
  // y cambia de verdad cuando la base confirma el bloqueo o el desbloqueo (CA-8.4).
  const encendido = bloqueadaAhora;

  useEffect(() => { if (cambiar && !bloqueadaAhora) campo.current?.focus(); }, [cambiar, bloqueadaAhora]);

  async function confirmar(evento: FormEvent) {
    evento.preventDefault();
    if (bloqueadaAhora) {
      setError(null);
      setError(await alDesbloquear());
      return;
    }
    if (caracteresVisibles(motivo) < TEXTO_MIN) {
      setError(`Escribe un motivo de al menos ${TEXTO_MIN} caracteres.`);
      campo.current?.focus();
      return;
    }
    if (largo(motivo) > TEXTO_MAX) {
      setError(`El motivo no puede pasar de ${TEXTO_MAX} caracteres.`);
      campo.current?.focus();
      return;
    }
    setError(null);
    const fallo = await alBloquear(motivo);
    if (fallo) {
      setError(fallo);
      campo.current?.focus();
    }
  }

  return (
    <section className={estilos.bloque} aria-labelledby={`${id}-titulo`}>
      <h4 id={`${id}-titulo`} className={estilos.subtitulo}>Bloqueo</h4>
      {!disponible ? (
        <p className={estilos.meta}>Solo se puede bloquear una cuenta habilitada.</p>
      ) : (
        <>
          <button type="button" role="switch" aria-checked={encendido} aria-busy={cambiando || undefined}
            aria-controls={cambiar ? `${id}-confirmar` : undefined} className={estilos.interruptor}
            disabled={inactivo || cambiando} onClick={() => { setCambiar(!cambiar); setError(null); setMotivo(''); }}>
            <span className={estilos.pista} aria-hidden="true" />
            Bloquear usuario <span aria-hidden="true">· {encendido ? 'Sí' : 'No'}</span>
          </button>
          {bloqueadaAhora && !cambiar && (
            <p className={estilos.meta}>Bloqueada: no puede agregar al carrito ni enviar solicitudes, y sus solicitudes pendientes no se pueden aprobar.</p>
          )}
          {cambiar && (
            <form id={`${id}-confirmar`} className={formulario.campo} onSubmit={confirmar} noValidate
              aria-label={bloqueadaAhora ? 'Confirmar desbloqueo' : 'Confirmar bloqueo'}>
              {!bloqueadaAhora && (
                <>
                  <label className={formulario.etiqueta} htmlFor={`${id}-motivo`}>Motivo del bloqueo</label>
                  <textarea id={`${id}-motivo`} ref={campo} className={formulario.entrada} rows={3} value={motivo}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={`${id}-ayuda${error ? ` ${id}-error` : ''}`}
                    onChange={(e) => { setMotivo(e.target.value); if (error) setError(null); }} />
                  <p id={`${id}-ayuda`} className={formulario.ayuda}>
                    {largo(motivo)}/{TEXTO_MAX} · La persona lo verá al ingresar. Mínimo {TEXTO_MIN} caracteres.
                  </p>
                </>
              )}
              {bloqueadaAhora && <p>Al desbloquearla vuelve a poder agregar al carrito y enviar solicitudes.</p>}
              {/* Errores de validación y de la base, junto al interruptor y su motivo (DESIGN.md §6). */}
              {/* role="alert" ya es una región aria-live asertiva (sin contenedor extra para no leerlo dos veces). */}
              {error && <p id={`${id}-error`} className={formulario.errorCampo} role="alert">{error}</p>}
              <div className={formulario.acciones}>
                <Boton type="submit" cargando={cambiando} textoCargando={bloqueadaAhora ? 'Desbloqueando…' : 'Bloqueando…'}
                  disabled={inactivo}>
                  {bloqueadaAhora ? 'Confirmar desbloqueo' : 'Confirmar bloqueo'}
                </Boton>
                <Boton variante="secundario" disabled={cambiando} onClick={() => { setCambiar(false); setMotivo(''); setError(null); }}>
                  Cancelar
                </Boton>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
