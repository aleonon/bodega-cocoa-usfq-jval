// Formulario «Editar solicitud» (CA-9.1, CA-9.2) que la pestaña Solicitudes abre dentro
// de la misma tarjeta (sin modal). Cambia la ventana y los equipos; la base revalida
// todo (horario, disponibilidad, estado y rol) en una transacción.
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { leerHorario, type Horario } from '../../api/carrito';
import { listarProductos, type Producto } from '../../api/catalogo';
import { ErrorSolicitudes, type CambiosSolicitud, type SolicitudAdmin } from '../../api/solicitudes';
import { Boton } from '../../componentes/Boton/Boton';
import formulario from '../../componentes/carrito/Carrito.module.css';
import { Esqueleto } from '../../componentes/Esqueleto/Esqueleto';
import { MensajeError } from '../../componentes/MensajeError/MensajeError';
import { horasDelDia, isoEcuador, partesEcuador } from '../../utils/fechas';
import { normalizar } from '../../utils/texto';

const MENSAJE_GENERICO = 'No pudimos completar esta acción. Revisa tu conexión e inténtalo de nuevo.';
const MENSAJE_CARGA = 'No pudimos cargar los horarios o el catálogo. Inténtalo de nuevo.';
const MOTIVO_MAX = 500;
const MAX_RESULTADOS = 8;

type Linea = { productoId: number; nombre: string; cantidad: number };
type Ventana = { fechaInicio: string; horaInicio: string; fechaFin: string; horaFin: string };
type Carga = { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'listo'; horario: Horario; productos: Producto[] };
type ErrorEdicion = { donde: 'ventana' | 'items' | 'general'; mensaje: string } | { donde: 'item'; productoId: number; mensaje: string };

const mensajeDe = (e: unknown, otro = MENSAJE_GENERICO) => (e instanceof Error && 'paraLaPersona' in e ? e.message : otro);
// Mensajes de edit_request que tratan de la ventana (CA-3.3): se muestran junto a las fechas.
const ES_DE_VENTANA = /fecha|inicio|hora|retiro|devoluci|intervalos|feriado|atiende|préstamo no puede/i;

type Props = {
  solicitud: SolicitudAdmin;
  /** Esta tarjeta está guardando. */
  ocupada: boolean;
  /** Hay una acción en curso en alguna tarjeta. */
  bloqueada: boolean;
  /** Guarda; si la base rechaza, lanza ErrorSolicitudes (con productoId si un equipo no cupo). */
  onGuardar: (cambios: CambiosSolicitud) => Promise<void>;
  onCancelar: () => void;
};

export function EditorSolicitud({ solicitud: s, ocupada, bloqueada, onGuardar, onCancelar }: Props) {
  const id = useId();
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' });
  const [ventana, setVentana] = useState<Ventana>(() => {
    const ini = partesEcuador(s.inicio);
    const fin = partesEcuador(s.fin);
    return { fechaInicio: ini.fecha, horaInicio: ini.hora, fechaFin: fin.fecha, horaFin: fin.hora };
  });
  const [lineas, setLineas] = useState<Linea[]>(() => s.items.map((i) => ({ ...i })));
  const [motivo, setMotivo] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [error, setError] = useState<ErrorEdicion | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const campoInicio = useRef<HTMLInputElement>(null);
  const campoBusqueda = useRef<HTMLInputElement>(null);
  const zonaError = useRef<HTMLParagraphElement>(null);

  const cargar = useCallback(async () => {
    setCarga({ tipo: 'cargando' });
    try {
      const [horario, productos] = await Promise.all([leerHorario(), listarProductos()]);
      setCarga({ tipo: 'listo', horario, productos });
    } catch (e) {
      setCarga({ tipo: 'error', mensaje: mensajeDe(e, MENSAJE_CARGA) });
    }
  }, []);

  useEffect(() => {
    let vigente = true;
    Promise.all([leerHorario(), listarProductos()]).then(
      ([horario, productos]) => { if (vigente) setCarga({ tipo: 'listo', horario, productos }); },
      (e: unknown) => { if (vigente) setCarga({ tipo: 'error', mensaje: mensajeDe(e, MENSAJE_CARGA) }); },
    );
    return () => { vigente = false; };
  }, []);

  // Al abrir, y cada vez que cambia lo que se muestra (cargando → formulario o error),
  // el foco va al título: así no se pierde al reemplazarse el contenido y Esc funciona.
  useEffect(() => { titulo.current?.focus(); }, [carga.tipo]);
  // Un error de la ventana lleva el foco a la primera fecha; uno general, al aviso.
  useEffect(() => {
    if (error?.donde === 'ventana') campoInicio.current?.focus();
    else if (error?.donde === 'general' || error?.donde === 'items') zonaError.current?.focus();
    // Error de un equipo (CA-9.2): el foco va al mensaje, junto a su línea.
    else if (error?.donde === 'item') document.getElementById(`${id}-error-${error.productoId}`)?.focus();
  }, [error, id]);

  const cambiarVentana = (campo: keyof Ventana) => (e: { target: { value: string } }) => {
    setVentana((v) => ({ ...v, [campo]: e.target.value }));
    if (error?.donde === 'ventana') setError(null);
  };
  const si = (accion: () => void) => () => { if (!ocupada) accion(); };
  const cambiarCantidad = (productoId: number, nueva: number) => {
    if (nueva < 1) return;
    setLineas((ls) => ls.map((l) => (l.productoId === productoId ? { ...l, cantidad: nueva } : l)));
    if (error?.donde === 'item' && error.productoId === productoId) setError(null);
  };
  const quitar = (productoId: number) => {
    setLineas((ls) => ls.filter((l) => l.productoId !== productoId));
    if (error?.donde === 'item' && error.productoId === productoId) setError(null);
    titulo.current?.focus(); // el botón desaparece: el foco no se pierde
  };
  const agregar = (p: Producto) => {
    setLineas((ls) => [...ls, { productoId: p.id, nombre: p.nombre, cantidad: 1 }]);
    setBusqueda('');
    if (error?.donde === 'items') setError(null);
    campoBusqueda.current?.focus();
  };

  async function guardar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupada || bloqueada) return;
    const { fechaInicio, horaInicio, fechaFin, horaFin } = ventana;
    if (!fechaInicio || !horaInicio || !fechaFin || !horaFin) {
      setError({ donde: 'ventana', mensaje: 'Elige la fecha y hora de retiro y de devolución.' });
      return;
    }
    const inicio = isoEcuador(fechaInicio, horaInicio);
    const fin = isoEcuador(fechaFin, horaFin);
    if (Date.parse(fin) <= Date.parse(inicio)) {
      setError({ donde: 'ventana', mensaje: 'La fecha de fin debe ser posterior a la de inicio.' });
      return;
    }
    if (lineas.length === 0) {
      setError({ donde: 'items', mensaje: 'Agrega al menos un equipo a la solicitud.' });
      return;
    }
    setError(null);
    titulo.current?.focus(); // «Guardar» se desactiva mientras espera: el foco no se pierde
    try {
      await onGuardar({
        inicio, fin, motivo,
        items: lineas.map((l) => ({ productoId: l.productoId, cantidad: l.cantidad })),
      });
    } catch (err) {
      const mensaje = mensajeDe(err);
      if (err instanceof ErrorSolicitudes && err.productoId != null && lineas.some((l) => l.productoId === err.productoId)) {
        setError({ donde: 'item', productoId: err.productoId, mensaje });
      } else if (ES_DE_VENTANA.test(mensaje) && !/equipo/i.test(mensaje)) {
        setError({ donde: 'ventana', mensaje });
      } else {
        setError({ donde: 'general', mensaje });
      }
    }
  }

  const conEscape = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !ocupada) { e.preventDefault(); onCancelar(); }
  };

  const idTitulo = `${id}-titulo`;
  const idAyudaVentana = `${id}-ayuda-ventana`;
  const idErrorVentana = `${id}-error-ventana`;
  const errorVentana = error?.donde === 'ventana' ? error.mensaje : null;
  const describeVentana = errorVentana ? `${idAyudaVentana} ${idErrorVentana}` : idAyudaVentana;

  if (carga.tipo === 'cargando') {
    return (
      <div className={formulario.panel} onKeyDown={conEscape}>
        <h4 ref={titulo} tabIndex={-1} className={formulario.subtitulo}>Editar la solicitud #{s.id}</h4>
        <Esqueleto etiqueta="Cargando horarios y equipos…" lineas={3} />
        <div className={formulario.acciones}>
          <Boton variante="secundario" onClick={onCancelar}>Cancelar</Boton>
        </div>
      </div>
    );
  }
  if (carga.tipo === 'error') {
    return (
      <div className={formulario.panel} onKeyDown={conEscape}>
        <h4 ref={titulo} tabIndex={-1} className={formulario.subtitulo}>Editar la solicitud #{s.id}</h4>
        <MensajeError mensaje={carga.mensaje} onReintentar={() => void cargar()} />
        <div className={formulario.acciones}>
          <Boton variante="secundario" onClick={onCancelar}>Cancelar</Boton>
        </div>
      </div>
    );
  }

  const { horario, productos } = carga;
  const hoy = partesEcuador(Date.now()).fecha;
  // Si la hora guardada no está en la lista (otro horario), se muestra igual para no perderla.
  const horas = (lista: string[], actual: string) => (actual && !lista.includes(actual) ? [actual, ...lista] : lista);
  const horasRetiro = horas(horasDelDia(horario.intervalo, horario.retiroDesde, horario.retiroHasta), ventana.horaInicio);
  const horasDevolucion = horas(horasDelDia(horario.intervalo, horario.devolucionDesde, horario.devolucionHasta), ventana.horaFin);
  const enLista = new Set(lineas.map((l) => l.productoId));
  const termino = normalizar(busqueda);
  const resultados = termino
    ? productos.filter((p) => !enLista.has(p.id) && normalizar(p.nombre).includes(termino)).slice(0, MAX_RESULTADOS)
    : [];
  const ayudaRetiro = horario.retiroDesde && horario.retiroHasta
    ? ` Los retiros empiezan entre ${horario.retiroDesde} y ${horario.retiroHasta}.` : '';

  const campoFecha = (campo: 'fechaInicio' | 'fechaFin', etiqueta: string, minimo: string) => (
    <div className={formulario.campo}>
      <label className={formulario.etiqueta} htmlFor={`${id}-${campo}`}>{etiqueta}</label>
      <input id={`${id}-${campo}`} ref={campo === 'fechaInicio' ? campoInicio : undefined} className={formulario.entrada}
        type="date" min={minimo} required value={ventana[campo]} onChange={cambiarVentana(campo)} readOnly={ocupada}
        aria-invalid={errorVentana ? true : undefined} aria-describedby={describeVentana} />
    </div>
  );
  const campoHora = (campo: 'horaInicio' | 'horaFin', etiqueta: string, lista: string[]) => (
    <div className={formulario.campo}>
      <label className={formulario.etiqueta} htmlFor={`${id}-${campo}`}>{etiqueta}</label>
      <select id={`${id}-${campo}`} className={formulario.entrada} required value={ventana[campo]} disabled={ocupada}
        onChange={cambiarVentana(campo)} aria-invalid={errorVentana ? true : undefined} aria-describedby={describeVentana}>
        <option value="">Elige la hora</option>
        {lista.map((h) => <option key={h} value={h}>{h}</option>)}
      </select>
    </div>
  );

  return (
    <form className={formulario.panel} onSubmit={guardar} onKeyDown={conEscape} noValidate aria-labelledby={idTitulo}>
      <h4 id={idTitulo} ref={titulo} tabIndex={-1} className={formulario.subtitulo}>Editar la solicitud #{s.id}</h4>
      <p className={formulario.ayuda}>
        Se conserva el estado de la solicitud. Si algún equipo no está disponible en las nuevas fechas, no se cambia nada.
      </p>

      <fieldset className={formulario.grupo}>
        <legend className={formulario.leyenda}>Fechas de retiro y devolución</legend>
        <p id={idAyudaVentana} className={formulario.ayuda}>
          Hora de Ecuador, formato 24 h, en intervalos de {horario.intervalo} minutos.{ayudaRetiro}
        </p>
        <div className={formulario.rejilla}>
          {campoFecha('fechaInicio', 'Retiro: fecha', hoy)}
          {campoHora('horaInicio', 'Retiro: hora', horasRetiro)}
          {campoFecha('fechaFin', 'Devolución: fecha', ventana.fechaInicio > hoy ? ventana.fechaInicio : hoy)}
          {campoHora('horaFin', 'Devolución: hora', horasDevolucion)}
        </div>
        {errorVentana && <p id={idErrorVentana} className={formulario.errorCampo} role="alert">{errorVentana}</p>}
      </fieldset>

      <fieldset className={formulario.grupo}>
        <legend className={formulario.leyenda}>Equipos</legend>
        {lineas.length === 0 && <p className={formulario.ayuda}>No hay equipos. Agrega al menos uno con el buscador.</p>}
        <ul className={formulario.lista} aria-label={`Equipos de la solicitud #${s.id} en edición`}>
          {lineas.map((l) => {
            const errorLinea = error?.donde === 'item' && error.productoId === l.productoId ? error.mensaje : null;
            const idErrorLinea = `${id}-error-${l.productoId}`;
            const sinBajar = ocupada || l.cantidad <= 1;
            return (
              <li key={l.productoId} className={formulario.linea}>
                <p className={formulario.nombre}>{l.nombre}</p>
                <div className={formulario.controles}>
                  <div className={formulario.cantidad} role="group" aria-label={`Cantidad de ${l.nombre}`}>
                    <button type="button" className={formulario.botonCantidad} aria-label={`Quitar una unidad de ${l.nombre}`}
                      aria-disabled={sinBajar || undefined} aria-describedby={errorLinea ? idErrorLinea : undefined}
                      onClick={() => { if (!sinBajar) cambiarCantidad(l.productoId, l.cantidad - 1); }}>
                      −
                    </button>
                    <span className={formulario.numero} aria-live="polite">
                      {l.cantidad}
                      <span className="solo-lector"> {l.cantidad === 1 ? 'unidad' : 'unidades'}</span>
                    </span>
                    <button type="button" className={formulario.botonCantidad} aria-label={`Agregar una unidad de ${l.nombre}`}
                      aria-disabled={ocupada || undefined} aria-describedby={errorLinea ? idErrorLinea : undefined}
                      onClick={si(() => cambiarCantidad(l.productoId, l.cantidad + 1))}>
                      +
                    </button>
                  </div>
                  <button type="button" className={formulario.quitar} aria-disabled={ocupada || undefined}
                    aria-label={`Quitar ${l.nombre} de la solicitud`} onClick={si(() => quitar(l.productoId))}>
                    Quitar
                  </button>
                </div>
                {errorLinea && <p id={idErrorLinea} tabIndex={-1} className={formulario.errorCampo} role="alert">{errorLinea}</p>}
              </li>
            );
          })}
        </ul>

        <div className={formulario.campo}>
          <label className={formulario.etiqueta} htmlFor={`${id}-buscar`}>Agregar un equipo</label>
          <input id={`${id}-buscar`} ref={campoBusqueda} className={formulario.entrada} type="search"
            placeholder="Busca por nombre, por ejemplo «Tascam»" value={busqueda} readOnly={ocupada}
            onChange={(e) => setBusqueda(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
        </div>
        {termino && resultados.length === 0 && (
          <p className={formulario.ayuda} role="status">No encontramos equipos con ese nombre que no estén ya en la lista.</p>
        )}
        {resultados.length > 0 && (
          <ul className={formulario.lista} aria-label="Resultados de la búsqueda">
            {resultados.map((p) => (
              <li key={p.id} className={formulario.cabeceraLinea}>
                <span>{p.nombre}{p.categoria ? <span className={formulario.tipo}> · {p.categoria}</span> : null}</span>
                <button type="button" className={formulario.quitar} aria-disabled={ocupada || undefined}
                  aria-label={`Agregar ${p.nombre}`} onClick={si(() => agregar(p))}>
                  Agregar
                </button>
              </li>
            ))}
          </ul>
        )}
      </fieldset>

      <div className={formulario.campo}>
        <label className={formulario.etiqueta} htmlFor={`${id}-motivo`}>Motivo del cambio (opcional)</label>
        <textarea id={`${id}-motivo`} className={formulario.entrada} rows={2} maxLength={MOTIVO_MAX} value={motivo}
          readOnly={ocupada} onChange={(e) => setMotivo(e.target.value)} aria-describedby={`${id}-ayuda-motivo`} />
        <p id={`${id}-ayuda-motivo`} className={formulario.ayuda}>La persona lo verá en el aviso de cambios.</p>
      </div>

      {error && (error.donde === 'general' || error.donde === 'items') && (
        <p ref={zonaError} tabIndex={-1} className={formulario.errorCampo} role="alert">{error.mensaje}</p>
      )}

      <div className={formulario.acciones}>
        <Boton type="submit" cargando={ocupada} textoCargando="Guardando…" disabled={bloqueada && !ocupada}>
          Guardar cambios
        </Boton>
        <Boton variante="secundario" disabled={ocupada} onClick={onCancelar}>Cancelar</Boton>
      </div>
    </form>
  );
}
