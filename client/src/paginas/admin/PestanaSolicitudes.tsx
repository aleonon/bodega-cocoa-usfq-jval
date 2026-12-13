// Pestaña «Solicitudes» de /admin (CA-4.1 a CA-4.5, CA-4.7, CA-9.1 a CA-9.4, CA-10.1 a CA-10.4).
// Sin props: la página de administración solo la importa. «Aprobar» y «Rechazar» actúan sobre
// la solicitud completa; «Editar» (RC2-01, reemplaza CA-4.4) cambia fechas e ítems de una
// pendiente o aprobada dentro de la misma tarjeta. «Entregar» y «Registrar devolución»
// (RC2-02) abren un checklist en la tarjeta; al entregar se descarga el comprobante en PDF.
// Toda regla la valida la base.
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  aprobarSolicitud, editarSolicitud, entregarSolicitud, ErrorSolicitudes, listarSolicitudesAdmin,
  rechazarSolicitud, registrarDevolucion, type CambiosSolicitud, type EstadoSolicitud, type ItemMarcado,
  type SolicitudAdmin,
} from '../../api/solicitudes';
import { Boton } from '../../componentes/Boton/Boton';
import formulario from '../../componentes/carrito/Carrito.module.css';
import avisos from '../../componentes/cuenta/Cuenta.module.css';
import { Esqueleto } from '../../componentes/Esqueleto/Esqueleto';
import { Insignia } from '../../componentes/Insignia/Insignia';
import { ESTADOS, type EstadoInsignia } from '../../componentes/Insignia/estados';
import { MensajeError } from '../../componentes/MensajeError/MensajeError';
import estilos from '../../componentes/solicitudes/Solicitudes.module.css';
import { TarjetaVacia } from '../../componentes/TarjetaVacia/TarjetaVacia';
import { useSesion } from '../../estado/Sesion';
import { armarComprobanteEntrega } from '../../utils/comprobanteEntrega';
import { descargarPdfEntrega } from '../../utils/descargarPdfEntrega';
import { fechaCompleta, fechaHora, fechaHoraEnvio } from '../../utils/fechas';
import { caracteresVisibles } from '../../utils/texto';
import { ChecklistEntrega } from './ChecklistEntrega';
import { EditorSolicitud } from './EditorSolicitud';

const MENSAJE_VENCIDA = 'Esta solicitud venció porque su fecha de inicio ya pasó.';
const MOTIVO_MIN = 5;
const MOTIVO_MAX = 500;
const MENSAJE_GENERICO = 'No pudimos completar esta acción. Revisa tu conexión e inténtalo de nuevo.';
const MENSAJE_EDITADA = 'Solicitud actualizada.';
// edit_request responde esto si la solicitud cambió de estado (CA-9.4): se cierra el formulario.
const NO_EDITABLE = 'Esta solicitud ya no se puede editar.';
// deliver_request / return_request: la solicitud cambió (estado, ítems o fechas, por otra persona u
// otra pestaña) o su ventana terminó. El checklist en pantalla ya no sirve: se cierra y se recarga.
const CHECKLIST_VIEJO = /^(La solicitud está «|La lista marcada no coincide|Marca todos los equipos|La ventana de esta solicitud ya terminó)/;
const ERROR_PDF = 'No pudimos generar el comprobante en PDF. Usa «Descargar PDF» para intentarlo de nuevo.';

type Filtro = 'pendientes' | 'todas';
type Carga = { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'listo' };
type Resultado = { tono: 'exito' | 'advertencia' | 'error'; id: number; texto: string };
type Accion = 'aprobar' | 'rechazar' | 'editar' | 'entregar' | 'recibir';
type Abierta = { id: number; accion: Accion } | null;
type Hecho = { resultado: Resultado; estado: EstadoSolicitud; motivo?: string };

const mensajeDe = (e: unknown) => (e instanceof ErrorSolicitudes ? e.message : MENSAJE_GENERICO);
const esEstado = (e: string): e is EstadoInsignia => Object.hasOwn(ESTADOS, e);
/** Caracteres como los cuenta la base (char_length), no unidades UTF-16. */
const largo = (texto: string) => [...texto].length;
const unidades = (n: number) => `${n} ${n === 1 ? 'unidad' : 'unidades'}`;
const esEditable = (e: EstadoSolicitud) => e === 'pendiente' || e === 'aprobada';
/** CA-10.3: el comprobante se puede volver a generar mientras esté en préstamo o devuelta. */
const tienePdf = (e: EstadoSolicitud) => e === 'en_prestamo' || e === 'devuelta';
const tieneAcciones = (e: EstadoSolicitud) => esEditable(e) || tienePdf(e);

/** Dibuja y descarga el comprobante. Lanza si jsPDF no carga o falla. */
const generarPdf = (s: SolicitudAdmin) => descargarPdfEntrega(armarComprobanteEntrega({
  id: s.id, solicitante: s.solicitante, correo: s.correo, inicio: s.inicio, fin: s.fin,
  items: s.items, entregadaPor: s.entregadaPor ?? null, entregadaEn: s.entregadaEn ?? null,
}));

export function PestanaSolicitudes() {
  const { esAdmin, cargando } = useSesion();
  if (cargando) return <Esqueleto etiqueta="Comprobando tu sesión…" />;
  // Comodidad: sin rol no se llama a nada. La base igual lo impide (CA-4.6).
  if (!esAdmin) return <TarjetaVacia titulo="Esta sección es solo para el personal de COCOA." />;
  return <BandejaSolicitudes />;
}

function BandejaSolicitudes() {
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' });
  const [lista, setLista] = useState<SolicitudAdmin[]>([]);
  const [filtro, setFiltro] = useState<Filtro>('pendientes');
  const [abierta, setAbierta] = useState<Abierta>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [ocupado, setOcupado] = useState<number | null>(null);
  const [generando, setGenerando] = useState<number | null>(null);
  const [errorRecarga, setErrorRecarga] = useState<string | null>(null);
  const enCurso = useRef(false); // doble clic: corta antes de que React repinte
  const pdfEnCurso = useRef(false);
  const pedido = useRef(0);
  const zonaResultado = useRef<HTMLDivElement>(null);

  /** Pide la lista. Con `silencioso` no muestra el esqueleto (tras aprobar o rechazar). */
  const cargar = useCallback(async (silencioso: boolean) => {
    const n = ++pedido.current;
    if (!silencioso) setCarga({ tipo: 'cargando' });
    try {
      const datos = await listarSolicitudesAdmin();
      if (n !== pedido.current) return;
      setLista(datos);
      setCarga({ tipo: 'listo' });
      setErrorRecarga(null);
    } catch (e) {
      if (n !== pedido.current) return;
      // Tras una acción la lista vieja sigue a la vista: se avisa aparte, con «Reintentar».
      if (silencioso) setErrorRecarga(mensajeDe(e));
      else setCarga({ tipo: 'error', mensaje: mensajeDe(e) });
    }
  }, []);

  useEffect(() => {
    let vigente = true;
    listarSolicitudesAdmin().then(
      (datos) => { if (vigente) { setLista(datos); setCarga({ tipo: 'listo' }); } },
      (e: unknown) => { if (vigente) setCarga({ tipo: 'error', mensaje: mensajeDe(e) }); },
    );
    return () => { vigente = false; };
  }, []);

  // El resultado de una acción recibe el foco: la tarjeta puede desaparecer del filtro.
  useEffect(() => { if (resultado) zonaResultado.current?.focus(); }, [resultado]);

  async function ejecutar(id: number, accion: 'aprobar' | 'rechazar', hacer: () => Promise<Hecho>) {
    if (enCurso.current) return;
    enCurso.current = true;
    setOcupado(id);
    setResultado(null);
    try {
      const hecho = await hacer();
      // Estado local inmediato: la tarjeta deja de ofrecer acciones aunque la recarga tarde o falle.
      setLista((l) => l.map((s) => (s.id === id
        ? { ...s, estado: hecho.estado, motivoRechazo: hecho.motivo ?? s.motivoRechazo } : s)));
      setResultado(hecho.resultado);
      setAbierta(null);
    } catch (e) {
      // CA-4.7, «La solicitud está «aprobada»…», red…: el texto de la base o uno genérico.
      setResultado({ tono: 'error', id, texto: mensajeDe(e) });
      if (accion === 'aprobar') setAbierta(null); // el rechazo queda abierto, con su motivo
    }
    try {
      // El estado pudo cambiar (aprobada, rechazada, vencida u otra persona). Las acciones
      // siguen bloqueadas hasta que llega la lista actualizada.
      await cargar(true);
    } finally {
      enCurso.current = false;
      setOcupado(null);
    }
  }

  const aprobar = (id: number) => ejecutar(id, 'aprobar', async () => {
    const r = await aprobarSolicitud(id);
    return r.tipo === 'aprobada'
      ? { estado: 'aprobada', resultado: { tono: 'exito', id, texto: `Solicitud #${id} aprobada.` } }
      // CA-4.5: no es un error; la base la dejó «vencida».
      : { estado: 'vencida', resultado: { tono: 'advertencia', id, texto: MENSAJE_VENCIDA } };
  });
  const rechazar = (id: number, motivo: string) => ejecutar(id, 'rechazar', async () => {
    await rechazarSolicitud(id, motivo);
    return {
      estado: 'rechazada', motivo,
      resultado: { tono: 'exito', id, texto: `Solicitud #${id} rechazada. Sus unidades quedan libres.` },
    };
  });

  /**
   * CA-9.1: guarda la edición. Si la base la rechaza, el error vuelve al formulario para
   * mostrarse junto al equipo o a las fechas (CA-9.2); si la solicitud ya no es editable
   * (CA-9.4), se cierra el formulario y se avisa arriba.
   */
  async function editar(id: number, cambios: CambiosSolicitud): Promise<void> {
    if (enCurso.current) return;
    enCurso.current = true;
    setOcupado(id);
    setResultado(null);
    let fallo: unknown = null;
    try {
      const r = await editarSolicitud(id, cambios);
      // La tarjeta refleja los cambios al instante, aunque la recarga tarde o falle.
      setLista((l) => l.map((s) => (s.id === id ? { ...s, ...r } : s)));
      setAbierta(null);
      setResultado({ tono: 'exito', id, texto: MENSAJE_EDITADA });
    } catch (e) {
      fallo = e;
      if (mensajeDe(e) === NO_EDITABLE) {
        setAbierta(null);
        setResultado({ tono: 'error', id, texto: NO_EDITABLE });
      }
    }
    try {
      if (!fallo || mensajeDe(fallo) === NO_EDITABLE) await cargar(true);
    } finally {
      enCurso.current = false;
      setOcupado(null);
    }
    if (fallo && mensajeDe(fallo) !== NO_EDITABLE) throw fallo;
  }

  /**
   * CA-10.2 y CA-10.4: confirma la entrega o la devolución con el checklist completo. Tras
   * entregar, genera el PDF (CA-10.3); si el PDF falla, la entrega ya quedó hecha y se avisa.
   */
  async function confirmarChecklist(s: SolicitudAdmin, modo: 'entregar' | 'recibir', marcados: ItemMarcado[]) {
    if (enCurso.current) return;
    enCurso.current = true;
    const id = s.id;
    setOcupado(id);
    setResultado(null);
    try {
      let actualizada: SolicitudAdmin;
      if (modo === 'entregar') {
        const r = await entregarSolicitud(id, marcados);
        // Ventana e ítems como quedaron registrados en la base (no la copia en pantalla).
        actualizada = {
          ...s, estado: r.estado, entregadaEn: r.entregadaEn, entregadaPor: r.entregadaPor,
          inicio: r.inicio, fin: r.fin, items: r.items,
        };
      } else {
        const r = await registrarDevolucion(id, marcados);
        actualizada = { ...s, estado: r.estado, recibidaEn: r.recibidaEn, recibidaPor: r.recibidaPor };
      }
      // Estado local inmediato: la tarjeta deja de ofrecer la acción aunque la recarga tarde o falle.
      setLista((l) => l.map((x) => (x.id === id ? actualizada : x)));
      setAbierta(null);
      if (modo === 'recibir') {
        setResultado({ tono: 'exito', id, texto: `Solicitud #${id} devuelta. Sus unidades quedan libres.` });
      } else {
        const entregada = `Solicitud #${id} entregada: está «En préstamo».`;
        // El aviso aparece (y recibe el foco) antes de esperar a jsPDF; «Descargar PDF» queda
        // bloqueado mientras tanto para no generar dos comprobantes.
        setResultado({ tono: 'exito', id, texto: `${entregada} Generando el comprobante en PDF…` });
        pdfEnCurso.current = true;
        setGenerando(id);
        try {
          await generarPdf(actualizada);
          setResultado({ tono: 'exito', id, texto: `${entregada} Se descargó el comprobante en PDF.` });
        } catch (e) {
          if (import.meta.env.DEV) console.error(e);
          setResultado({ tono: 'advertencia', id, texto: `${entregada} ${ERROR_PDF}` });
        } finally {
          pdfEnCurso.current = false;
          setGenerando(null);
        }
      }
    } catch (e) {
      // El checklist queda abierto con lo marcado (p. ej. sin red), salvo que ya no sirva.
      setResultado({ tono: 'error', id, texto: mensajeDe(e) });
      if (CHECKLIST_VIEJO.test(mensajeDe(e))) setAbierta(null);
    }
    try {
      await cargar(true);
    } finally {
      enCurso.current = false;
      setOcupado(null);
    }
  }

  /** CA-10.3: vuelve a generar el comprobante (no toca la base). */
  async function descargarPdf(s: SolicitudAdmin) {
    if (pdfEnCurso.current) return;
    pdfEnCurso.current = true;
    setGenerando(s.id);
    try {
      await generarPdf(s);
    } catch (e) {
      if (import.meta.env.DEV) console.error(e);
      setResultado({ tono: 'error', id: s.id, texto: ERROR_PDF });
    } finally {
      pdfEnCurso.current = false;
      setGenerando(null);
    }
  }

  const pendientes = lista.filter((s) => s.estado === 'pendiente');
  const visibles = filtro === 'pendientes' ? pendientes : lista;

  return (
    <section className={estilos.lista} aria-labelledby="titulo-solicitudes-admin">
      <h2 id="titulo-solicitudes-admin" className={formulario.subtitulo}>Solicitudes</h2>

      <div className={formulario.acciones} role="group" aria-label="Filtrar solicitudes">
        <Boton variante={filtro === 'pendientes' ? 'principal' : 'secundario'} aria-pressed={filtro === 'pendientes'}
          onClick={() => setFiltro('pendientes')}>
          Pendientes{carga.tipo === 'listo' ? ` (${pendientes.length})` : ''}
        </Boton>
        <Boton variante={filtro === 'todas' ? 'principal' : 'secundario'} aria-pressed={filtro === 'todas'}
          onClick={() => setFiltro('todas')}>
          Todas{carga.tipo === 'listo' ? ` (${lista.length})` : ''}
        </Boton>
      </div>

      {resultado && (
        <div ref={zonaResultado} tabIndex={-1} role={resultado.tono === 'error' ? 'alert' : 'status'}
          className={`${avisos.panel} ${avisos[resultado.tono]}`}>
          {resultado.id > 0 && <p className={avisos.motivo}>Solicitud #{resultado.id}</p>}
          <p>{resultado.texto}</p>
        </div>
      )}

      {errorRecarga && carga.tipo === 'listo' && (
        <MensajeError mensaje={`No pudimos actualizar la lista. ${errorRecarga}`} reintentando={ocupado !== null}
          onReintentar={() => void cargar(true)} />
      )}

      {carga.tipo === 'cargando' && <Esqueleto etiqueta="Cargando solicitudes…" lineas={4} />}
      {carga.tipo === 'error' && <MensajeError mensaje={carga.mensaje} onReintentar={() => void cargar(false)} />}
      {carga.tipo === 'listo' && visibles.length === 0 && (
        <TarjetaVacia nivelTitulo={3}
          titulo={filtro === 'pendientes' ? 'No hay solicitudes pendientes.' : 'Todavía no hay solicitudes.'}
          descripcion="Cuando alguien envíe una solicitud, aparecerá aquí." />
      )}
      {carga.tipo === 'listo' && visibles.length > 0 && (
        <ul className={estilos.lista}>
          {visibles.map((s) => (
            <TarjetaAdmin key={s.id} solicitud={s} abierta={abierta?.id === s.id ? abierta.accion : null}
              ocupada={ocupado === s.id} bloqueada={ocupado !== null} generandoPdf={generando === s.id}
              onAbrir={(accion) => { setAbierta({ id: s.id, accion }); setResultado(null); }}
              onCerrar={() => setAbierta(null)}
              onAprobar={() => void aprobar(s.id)}
              onRechazar={(motivo) => void rechazar(s.id, motivo)}
              onEditar={(cambios) => editar(s.id, cambios)}
              onChecklist={(modo, marcados) => void confirmarChecklist(s, modo, marcados)}
              onDescargarPdf={() => void descargarPdf(s)} />
          ))}
        </ul>
      )}
    </section>
  );
}

type PropsTarjeta = {
  solicitud: SolicitudAdmin;
  abierta: Accion | null;
  /** Esta tarjeta tiene una acción en curso. */
  ocupada: boolean;
  /** Hay una acción en curso en cualquier tarjeta. */
  bloqueada: boolean;
  /** Se está generando el PDF de esta tarjeta. */
  generandoPdf: boolean;
  onAbrir: (accion: Accion) => void;
  onCerrar: () => void;
  onAprobar: () => void;
  onRechazar: (motivo: string) => void;
  onEditar: (cambios: CambiosSolicitud) => Promise<void>;
  onChecklist: (modo: 'entregar' | 'recibir', marcados: ItemMarcado[]) => void;
  onDescargarPdf: () => void;
};

/**
 * Una solicitud. Si está pendiente: «Aprobar» o «Rechazar» con confirmación. Si está
 * pendiente o aprobada: «Editar» (CA-9.1) abre el formulario en la misma tarjeta. Si está
 * aprobada: «Entregar» (CA-10.1); en préstamo: «Registrar devolución» (CA-10.4); en
 * préstamo o devuelta: «Descargar PDF» (CA-10.3).
 */
function TarjetaAdmin({
  solicitud: s, abierta, ocupada, bloqueada, generandoPdf, onAbrir, onCerrar, onAprobar, onRechazar, onEditar,
  onChecklist, onDescargarPdf,
}: PropsTarjeta) {
  const id = useId();
  const [motivo, setMotivo] = useState('');
  const [errorMotivo, setErrorMotivo] = useState<string | null>(null);
  // Boton no reenvía ref: el foco vuelve buscando el botón dentro de su contenedor.
  const botones = useRef<HTMLDivElement>(null);
  const volverA = useRef<Accion | null>(null);
  const confirmacion = useRef<HTMLParagraphElement>(null);
  const campoMotivo = useRef<HTMLTextAreaElement>(null);
  const idTitulo = `${id}-titulo`;

  // Al abrir la confirmación, el foco va a ella; al cancelar vuelve al botón que la abrió.
  useEffect(() => {
    if (abierta === 'aprobar') confirmacion.current?.focus();
    else if (abierta === 'rechazar') campoMotivo.current?.focus();
    else if (volverA.current) {
      botones.current?.querySelector<HTMLButtonElement>(`[data-accion="${volverA.current}"]`)?.focus();
      volverA.current = null;
    }
  }, [abierta]);

  const cancelar = () => {
    volverA.current = abierta;
    setMotivo('');
    setErrorMotivo(null);
    onCerrar();
  };
  const conEscape = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !ocupada) { e.preventDefault(); cancelar(); }
  };

  function enviarRechazo(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const texto = motivo.trim();
    // CA-8.6: el mínimo cuenta solo caracteres visibles, como reject_request.
    if (caracteresVisibles(texto) < MOTIVO_MIN) {
      setErrorMotivo(`Escribe un motivo de al menos ${MOTIVO_MIN} caracteres.`);
      campoMotivo.current?.focus();
      return;
    }
    if (largo(texto) > MOTIVO_MAX) {
      setErrorMotivo(`El motivo no puede pasar de ${MOTIVO_MAX} caracteres.`);
      campoMotivo.current?.focus();
      return;
    }
    setErrorMotivo(null);
    campoMotivo.current?.focus(); // el botón se desactiva mientras corre: el foco no se pierde
    onRechazar(texto);
  }

  return (
    <li>
      <article className={estilos.tarjeta} aria-labelledby={idTitulo}>
        <div className={estilos.cabecera}>
          <h3 id={idTitulo} className={estilos.titulo}>Solicitud #{s.id}</h3>
          {esEstado(s.estado) ? <Insignia estado={s.estado} /> : <span>Estado: {s.estado}</span>}
        </div>
        <p>
          <span className={estilos.etiqueta}>Solicitante:</span> {s.solicitante?.trim() || 'Sin nombre'} · {s.correo}
        </p>
        <p className={estilos.ventana}>
          <span>Retiro: {fechaHora(s.inicio)}</span>
          <span>Devolución: {fechaHora(s.fin)}</span>
        </p>
        <ul className={estilos.items} aria-label={`Equipos de la solicitud #${s.id}`}>
          {s.items.map((i) => <li key={i.productoId}>{i.nombre} · {unidades(i.cantidad)}</li>)}
        </ul>
        {s.proposito && <p><span className={estilos.etiqueta}>Propósito:</span> {s.proposito}</p>}
        {s.estado === 'rechazada' && s.motivoRechazo && (
          <p className={estilos.motivo}><span className={estilos.etiqueta}>Motivo del rechazo:</span> {s.motivoRechazo}</p>
        )}
        <p className={estilos.enviada}>
          Enviada el {fechaCompleta(s.creadaEn)}{s.resueltaEn ? ` · Resuelta el ${fechaCompleta(s.resueltaEn)}` : ''}
        </p>
        {s.entregadaEn && (
          <p className={estilos.enviada}>
            Entregada el {fechaHoraEnvio(s.entregadaEn)}{s.entregadaPor?.trim() ? ` por ${s.entregadaPor.trim()}` : ''}
          </p>
        )}
        {s.recibidaEn && (
          <p className={estilos.enviada}>
            Devuelta el {fechaHoraEnvio(s.recibidaEn)}{s.recibidaPor?.trim() ? ` · recibió ${s.recibidaPor.trim()}` : ''}
          </p>
        )}

        {tieneAcciones(s.estado) && abierta === null && (
          <div ref={botones} className={formulario.acciones}>
            {s.estado === 'pendiente' && (
              <>
                <Boton data-accion="aprobar" disabled={bloqueada} onClick={() => onAbrir('aprobar')}>Aprobar</Boton>
                <Boton data-accion="rechazar" variante="secundario" disabled={bloqueada} onClick={() => onAbrir('rechazar')}>
                  Rechazar
                </Boton>
              </>
            )}
            {s.estado === 'aprobada' && (
              <Boton data-accion="entregar" disabled={bloqueada} onClick={() => onAbrir('entregar')}>Entregar</Boton>
            )}
            {esEditable(s.estado) && (
              <Boton data-accion="editar" variante="secundario" disabled={bloqueada} onClick={() => onAbrir('editar')}>
                Editar
              </Boton>
            )}
            {s.estado === 'en_prestamo' && (
              <Boton data-accion="recibir" disabled={bloqueada} onClick={() => onAbrir('recibir')}>
                Registrar devolución
              </Boton>
            )}
            {tienePdf(s.estado) && (
              <Boton data-accion="pdf" variante="secundario" cargando={generandoPdf} textoCargando="Generando PDF…"
                onClick={onDescargarPdf}>
                Descargar PDF
              </Boton>
            )}
          </div>
        )}

        {((s.estado === 'aprobada' && abierta === 'entregar') || (s.estado === 'en_prestamo' && abierta === 'recibir')) && (
          <ChecklistEntrega solicitud={s} modo={abierta} ocupada={ocupada} bloqueada={bloqueada}
            onConfirmar={(marcados) => onChecklist(abierta, marcados)}
            onCancelar={() => { volverA.current = abierta; onCerrar(); }} />
        )}

        {esEditable(s.estado) && abierta === 'editar' && (
          <EditorSolicitud solicitud={s} ocupada={ocupada} bloqueada={bloqueada} onGuardar={onEditar}
            onCancelar={() => { volverA.current = 'editar'; onCerrar(); }} />
        )}

        {s.estado === 'pendiente' && abierta === 'aprobar' && (
          <div className={formulario.panel} role="group" aria-labelledby={`${id}-confirmar`} onKeyDown={conEscape}>
            <p id={`${id}-confirmar`} ref={confirmacion} tabIndex={-1} className={formulario.subtitulo}>
              ¿Aprobar la solicitud #{s.id} completa?
            </p>
            <p className={formulario.ayuda}>Se aprueban todos sus equipos con estas fechas.</p>
            <div className={formulario.acciones}>
              <Boton cargando={ocupada} textoCargando="Aprobando…" disabled={bloqueada && !ocupada}
                onClick={() => { confirmacion.current?.focus(); onAprobar(); }}>
                Sí, aprobar
              </Boton>
              <Boton variante="secundario" disabled={ocupada} onClick={cancelar}>Cancelar</Boton>
            </div>
          </div>
        )}

        {s.estado === 'pendiente' && abierta === 'rechazar' && (
          <form className={formulario.panel} onSubmit={enviarRechazo} onKeyDown={conEscape} noValidate
            aria-label={`Rechazar la solicitud #${s.id}`}>
            <div className={formulario.campo}>
              <label className={formulario.etiqueta} htmlFor={`${id}-motivo`}>Motivo del rechazo</label>
              <p id={`${id}-ayuda`} className={formulario.ayuda}>
                Mínimo {MOTIVO_MIN} caracteres. Se rechaza la solicitud completa y la persona verá este motivo.
              </p>
              <textarea id={`${id}-motivo`} ref={campoMotivo} className={formulario.entrada} rows={3} required
                maxLength={MOTIVO_MAX} value={motivo}
                onChange={(e) => { setMotivo(e.target.value); setErrorMotivo(null); }}
                aria-invalid={errorMotivo ? true : undefined}
                aria-describedby={errorMotivo ? `${id}-ayuda ${id}-error` : `${id}-ayuda`} />
              {errorMotivo && <p id={`${id}-error`} className={formulario.errorCampo} role="alert">{errorMotivo}</p>}
            </div>
            <div className={formulario.acciones}>
              <Boton type="submit" cargando={ocupada} textoCargando="Rechazando…" disabled={bloqueada && !ocupada}>
                Confirmar rechazo
              </Boton>
              <Boton variante="secundario" disabled={ocupada} onClick={cancelar}>Cancelar</Boton>
            </div>
          </form>
        )}
      </article>
    </li>
  );
}
