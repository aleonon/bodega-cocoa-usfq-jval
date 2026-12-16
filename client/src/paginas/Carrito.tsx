// /carrito (CA-3.1 a CA-3.9): ítems, ventana única, disponibilidad y envío.
// Toda la lógica de reservas vive en la base; esta pantalla solo llama a api/carrito.ts.
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  cambiarCantidad, claveLinea, consultarDisponibilidad, enviarSolicitud, ErrorCarrito, fijarVentana,
  leerHorario, obtenerCarrito, quitarDelCarrito,
  type Carrito as TipoCarrito, type Disponibilidad, type Horario, type LineaCarrito, type RespuestaCarrito,
} from '../api/carrito';
import { Boton } from '../componentes/Boton/Boton';
import estilosCarrito from '../componentes/carrito/Carrito.module.css';
import { LineaDelCarrito } from '../componentes/carrito/LineaDelCarrito';
import { SelectorVentana, type ValoresVentana } from '../componentes/carrito/SelectorVentana';
import { SolicitudEnviada } from '../componentes/carrito/SolicitudEnviada';
import { Esqueleto } from '../componentes/Esqueleto/Esqueleto';
import { MensajeError } from '../componentes/MensajeError/MensajeError';
import { TarjetaVacia } from '../componentes/TarjetaVacia/TarjetaVacia';
import { useSesion } from '../estado/Sesion';
import { AVISO_PENDIENTE } from '../estado/useAgregarAlCarrito';
import { fechaHora, isoEcuador, minutosRestantes, partesEcuador, yaPaso } from '../utils/fechas';
import { horaPermitidaOVacia } from '../utils/horario';
import paginas from './Catalogo.module.css';
import { useTituloDocumento } from './useTituloDocumento';

const MAX_PROPOSITO = 500;
const MINUTOS_AVISO = 10;
/** Si el reloj del equipo va adelantado, se vuelve a preguntar a la base cada 15 s. */
const REINTENTO_VENCIMIENTO_MS = 15_000;
const MENSAJE_GENERICO = 'No pudimos completar este paso. Revisa tu conexión e inténtalo de nuevo.';
const VENTANA_VACIA: ValoresVentana = { fechaInicio: '', horaInicio: '', fechaFin: '', horaFin: '' };

const mensajeDe = (e: unknown) => (e instanceof ErrorCarrito ? e.message : MENSAJE_GENERICO);

function valoresDe(c: TipoCarrito | null): ValoresVentana {
  if (!c?.inicio || !c.fin) return VENTANA_VACIA;
  const i = partesEcuador(c.inicio);
  const f = partesEcuador(c.fin);
  return { fechaInicio: i.fecha, horaInicio: i.hora, fechaFin: f.fecha, horaFin: f.hora };
}
/** Lo que el selector muestra al cargar: una hora guardada fuera del horario queda «sin elegir». */
const valoresElegibles = (c: TipoCarrito | null): ValoresVentana => {
  const v = valoresDe(c);
  return { ...v, horaInicio: horaPermitidaOVacia(v.horaInicio), horaFin: horaPermitidaOVacia(v.horaFin) };
};
const mismaVentana = (a: ValoresVentana, b: ValoresVentana) =>
  a.fechaInicio === b.fechaInicio && a.horaInicio === b.horaInicio && a.fechaFin === b.fechaFin && a.horaFin === b.horaFin;

/** Huella de lo que se va a enviar: líneas con cantidad y ventana. */
const huella = (c: TipoCarrito | null) =>
  c ? `${c.inicio ? Date.parse(c.inicio) : ''}|${c.fin ? Date.parse(c.fin) : ''}|${c.lineas.map((l) => `${claveLinea(l)}×${l.cantidad}`).sort().join(',')}` : '';

/**
 * Mantiene el orden que la persona ya ve. Al bajar una cantidad la base quita y vuelve
 * a agregar la línea (queda al final); reordenarla movería el foco de quien usa teclado.
 */
function conservarOrden(nuevo: TipoCarrito | null, anterior: TipoCarrito | null): TipoCarrito | null {
  if (!nuevo || !anterior) return nuevo;
  const posicion = new Map(anterior.lineas.map((l, i) => [claveLinea(l), i]));
  const de = (l: LineaCarrito) => posicion.get(claveLinea(l)) ?? Number.MAX_SAFE_INTEGER;
  return { ...nuevo, lineas: [...nuevo.lineas].sort((a, b) => de(a) - de(b)) };
}

export function Carrito() {
  useTituloDocumento('Carrito');
  const { perfil, puedeSolicitar, recargarPerfil } = useSesion();
  let contenido;
  if (!perfil) {
    contenido = <MensajeError mensaje="No pudimos cargar tu cuenta. Inténtalo de nuevo." onReintentar={() => void recargarPerfil()} />;
  } else if (!puedeSolicitar) {
    // Sin llamar a la base: la cuenta no puede usar el carrito (la base también lo impide).
    const texto = perfil.estado === 'pendiente' ? AVISO_PENDIENTE
      : perfil.estado === 'sin_verificar' ? 'Verifica tu correo para continuar.'
        : 'Tu cuenta no está habilitada para solicitar equipos.';
    contenido = <TarjetaVacia titulo={texto} accion={{ texto: 'Ver mi cuenta', a: '/mi-cuenta' }} />;
  } else {
    contenido = <CarritoHabilitado />;
  }
  return (
    <div className={paginas.pagina}>
      <h1 className={paginas.titulo}>Carrito</h1>
      {contenido}
    </div>
  );
}

type Carga = { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'listo' };
type EstadoDisponibilidad =
  | { tipo: 'sin' } | { tipo: 'consultando' } | { tipo: 'error'; mensaje: string } | { tipo: 'lista'; mapa: Disponibilidad };
type Enviada = { id: number; inicio: string | null; fin: string | null };
type Foco = 'equipos' | 'vacio' | null;

function CarritoHabilitado() {
  const idProposito = useId();
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' });
  const [intento, setIntento] = useState(0);
  const [carrito, setCarrito] = useState<TipoCarrito | null>(null);
  const [horario, setHorario] = useState<Horario | null>(null);
  const [avisoVencido, setAvisoVencido] = useState<string | null>(null);
  const [enviada, setEnviada] = useState<Enviada | null>(null);
  const [disponibilidad, setDisponibilidad] = useState<EstadoDisponibilidad>({ tipo: 'sin' });
  const [ventana, setVentana] = useState<ValoresVentana>(VENTANA_VACIA);
  const [errorVentana, setErrorVentana] = useState<string | null>(null);
  const [errorLinea, setErrorLinea] = useState<{ clave: string; mensaje: string } | null>(null);
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [proposito, setProposito] = useState('');
  const [errorProposito, setErrorProposito] = useState<string | null>(null);
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());

  // Doble clic: una sola operación a la vez. El ref corta antes de que React repinte.
  const enCurso = useRef(false);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const consulta = useRef(0);
  const campoProposito = useRef<HTMLTextAreaElement>(null);
  const tituloEquipos = useRef<HTMLHeadingElement>(null);
  const zonaVacia = useRef<HTMLDivElement>(null);
  const focoPendiente = useRef<Foco>(null);
  const setFoco = (f: Foco) => { focoPendiente.current = f; };

  const refrescarDisponibilidad = useCallback(async (c: TipoCarrito | null) => {
    const n = ++consulta.current;
    if (!c?.inicio || !c.fin || c.lineas.length === 0) { setDisponibilidad({ tipo: 'sin' }); return; }
    setDisponibilidad({ tipo: 'consultando' });
    try {
      const mapa = await consultarDisponibilidad(c);
      if (n === consulta.current) setDisponibilidad({ tipo: 'lista', mapa });
    } catch (e) {
      if (n === consulta.current) setDisponibilidad({ tipo: 'error', mensaje: mensajeDe(e) });
    }
  }, []);

  const aplicar = useCallback((r: RespuestaCarrito) => {
    // El aviso de vencido se muestra una vez: la siguiente respuesta sin aviso lo quita.
    setAvisoVencido(r.aviso);
    setCarrito((anterior) => conservarOrden(r.carrito, anterior));
    void refrescarDisponibilidad(r.carrito);
  }, [refrescarDisponibilidad]);

  const ejecutar = useCallback(async (nombre: string, accion: () => Promise<void>) => {
    if (enCurso.current) return;
    enCurso.current = true;
    setOcupado(nombre);
    try {
      await accion();
    } finally {
      enCurso.current = false;
      setOcupado(null);
    }
  }, []);

  // Foco a propósito tras quitar una línea o cuando el carrito queda vacío: se aplica
  // después del render en que aparece el destino.
  useEffect(() => {
    const destino = focoPendiente.current === 'equipos' ? tituloEquipos.current
      : focoPendiente.current === 'vacio' ? zonaVacia.current : null;
    if (!destino) return;
    destino.focus();
    focoPendiente.current = null;
  });

  // Carga inicial (y «Reintentar»): carrito + reglas de horario.
  useEffect(() => {
    let vigente = true;
    Promise.all([obtenerCarrito(), leerHorario()]).then(
      ([r, h]) => {
        if (!vigente) return;
        setHorario(h);
        setVentana(valoresElegibles(r.carrito));
        aplicar(r);
        setCarga({ tipo: 'listo' });
      },
      (e: unknown) => { if (vigente) setCarga({ tipo: 'error', mensaje: mensajeDe(e) }); },
    );
    return () => { vigente = false; };
  }, [intento, aplicar]);

  // Cuenta regresiva de los 60 minutos (CA-3.2). Al llegar a 0 se vuelve a pedir el
  // carrito: la base lo descarta y devuelve «Tu carrito venció. Vuelve a armarlo.».
  const hayCarrito = carrito !== null;
  useEffect(() => {
    if (!hayCarrito) return;
    const t = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [hayCarrito]);
  const minutos = carrito ? minutosRestantes(carrito.venceEn, ahora) : null;
  // Pasa por ejecutar(): no se cruza con un cambio de cantidad en curso. Si la base
  // dice que aún no vence (reloj adelantado) o falla la red, se reintenta cada 15 s.
  const ultimoIntento = useRef(0);
  useEffect(() => {
    if (!carrito || minutos !== 0 || ocupado || ahora - ultimoIntento.current < REINTENTO_VENCIMIENTO_MS) return;
    ultimoIntento.current = ahora;
    void ejecutar('vencimiento', async () => {
      try {
        const r = await obtenerCarrito();
        aplicar(r);
        if (!r.carrito) setFoco('vacio');
      } catch (e) {
        setErrorGeneral(mensajeDe(e));
      }
    });
  }, [carrito, minutos, ocupado, ahora, aplicar, ejecutar]);

  const alCambiarCantidad = (linea: LineaCarrito, nueva: number) => ejecutar(`cantidad:${claveLinea(linea)}`, async () => {
    setErrorLinea(null);
    setErrorGeneral(null);
    setErrorEnvio(null);
    try {
      aplicar(await cambiarCantidad(linea, nueva));
    } catch (e) {
      setErrorLinea({ clave: claveLinea(linea), mensaje: mensajeDe(e) });
      // Si la base la quitó a medias (bajar = quitar + agregar), se muestra lo que quedó.
      try { aplicar(await obtenerCarrito()); } catch { /* se conserva lo que se ve */ }
    }
  });

  const alQuitar = (linea: LineaCarrito) => ejecutar(`quitar:${claveLinea(linea)}`, async () => {
    setErrorLinea(null);
    setErrorGeneral(null);
    setErrorEnvio(null);
    try {
      const r = await quitarDelCarrito(linea);
      aplicar(r);
      setFoco(r.carrito && r.carrito.lineas.length > 0 ? 'equipos' : 'vacio');
    } catch (e) {
      setErrorLinea({ clave: claveLinea(linea), mensaje: mensajeDe(e) });
    }
  });

  async function alElegirVentana(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const { fechaInicio, horaInicio, fechaFin, horaFin } = ventana;
    if (!fechaInicio || !horaInicio || !fechaFin || !horaFin) {
      setErrorVentana('Elige la fecha y hora de inicio y de fin.');
      return;
    }
    const inicio = isoEcuador(fechaInicio, horaInicio);
    const fin = isoEcuador(fechaFin, horaFin);
    const [msInicio, msFin] = [Date.parse(inicio), Date.parse(fin)];
    if (Number.isNaN(msInicio) || Number.isNaN(msFin)) { setErrorVentana('Selecciona una fecha válida.'); return; }
    if (msFin <= msInicio) { setErrorVentana('La fecha de fin debe ser posterior a la de inicio.'); return; }
    if (yaPaso(inicio)) { setErrorVentana('El inicio debe ser en el futuro.'); return; }
    await ejecutar('ventana', async () => {
      setErrorVentana(null);
      setErrorEnvio(null);
      try {
        // El resto de reglas (intervalos, horario de retiro…) las aplica set_cart_window.
        aplicar(await fijarVentana(inicio, fin));
      } catch (e) {
        setErrorVentana(mensajeDe(e));
      }
    });
  }

  // Sin filtrar: si la ventana guardada está fuera del horario, no coincide con lo que
  // muestra el selector («Elige la hora») y no deja enviar hasta elegir otra.
  const ventanaGuardada = valoresDe(carrito);
  const ventanaVigente = Boolean(carrito?.inicio) && mismaVentana(ventana, ventanaGuardada);
  const lineas = carrito?.lineas ?? [];
  const todoDisponible = disponibilidad.tipo === 'lista' && lineas.length > 0
    && lineas.every((l) => disponibilidad.mapa[claveLinea(l)] === true);
  const puedeEnviar = ventanaVigente && todoDisponible;

  async function alEnviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!puedeEnviar) return;
    const texto = proposito.trim();
    if (!texto) {
      setErrorProposito('Escribe para qué usarás los equipos.');
      campoProposito.current?.focus();
      return;
    }
    if (texto.length > MAX_PROPOSITO) {
      setErrorProposito(`El propósito no puede pasar de ${MAX_PROPOSITO} caracteres.`);
      campoProposito.current?.focus();
      return;
    }
    setErrorProposito(null);
    await ejecutar('enviar', async () => {
      setErrorEnvio(null);
      try {
        // La base envía el carrito que tiene guardado: si cambió en otra pestaña,
        // se muestra primero lo nuevo para que la persona lo revise.
        const actual = await obtenerCarrito();
        if (actual.aviso || huella(actual.carrito) !== huella(carrito)) {
          aplicar(actual);
          if (!actual.carrito) { setFoco('vacio'); return; }
          setErrorEnvio('Tu carrito cambió en otra pestaña o ventana. Revisa los equipos y la disponibilidad antes de enviar.');
          return;
        }
        const r = await enviarSolicitud(texto);
        if (r.tipo === 'vencido') {
          aplicar({ carrito: null, aviso: r.aviso });
          setFoco('vacio');
          return;
        }
        setEnviada({ id: r.id, inicio: r.inicio ?? carrito?.inicio ?? null, fin: r.fin ?? carrito?.fin ?? null });
        setProposito('');
        setVentana(VENTANA_VACIA);
        setAvisoVencido(null);
        aplicar({ carrito: null, aviso: null });
      } catch (e) {
        // CA-3.6 a 3.9: «Ese equipo ya no está disponible en esas fechas. Equipo: …».
        // La base no creó nada y dejó el carrito igual; propósito y fechas se conservan.
        setErrorEnvio(mensajeDe(e));
        if (e instanceof ErrorCarrito && e.codigo === 'P0001') {
          try { aplicar(await obtenerCarrito()); } catch { /* se conserva lo que se ve */ }
        }
      }
    });
  }

  if (carga.tipo === 'cargando') return <Esqueleto etiqueta="Cargando tu carrito…" lineas={4} />;
  if (carga.tipo === 'error') {
    return <MensajeError mensaje={carga.mensaje} onReintentar={() => { setCarga({ tipo: 'cargando' }); setIntento((n) => n + 1); }} />;
  }
  if (enviada) return <SolicitudEnviada {...enviada} />;
  if (!carrito || lineas.length === 0) {
    // role="status": si vence con la pantalla abierta, el lector de pantalla lo anuncia.
    return (
      <div ref={zonaVacia} tabIndex={-1} role={avisoVencido ? 'status' : undefined}>
        <TarjetaVacia
          titulo={avisoVencido ?? 'Tu carrito está vacío.'}
          descripcion="Agrega equipos desde el catálogo para armar tu solicitud. El carrito no reserva: las unidades se retienen al enviar la solicitud."
          accion={{ texto: 'Explorar catálogo', a: '/catalogo' }}
        />
      </div>
    );
  }

  const motivoBloqueo = !ventanaVigente
    ? 'Elige las fechas y pulsa «Consultar disponibilidad» antes de enviar.'
    : disponibilidad.tipo === 'consultando' ? 'Consultando disponibilidad…'
      : disponibilidad.tipo === 'lista' && !todoDisponible
        ? 'Algún equipo no está disponible en esas fechas. Cambia las fechas o quítalo del carrito.'
        : null;
  const disponibleDe = (l: LineaCarrito): boolean | 'consultando' | undefined => {
    if (!ventanaVigente) return undefined;
    if (disponibilidad.tipo === 'consultando') return 'consultando';
    return disponibilidad.tipo === 'lista' ? disponibilidad.mapa[claveLinea(l)] === true : undefined;
  };

  return (
    <div className={estilosCarrito.disposicion}>
      <section className={estilosCarrito.columna} aria-labelledby="titulo-equipos">
        <h2 id="titulo-equipos" ref={tituloEquipos} tabIndex={-1} className={estilosCarrito.subtitulo}>Equipos en tu carrito</h2>
        {avisoVencido && <p className={estilosCarrito.aviso} role="status">{avisoVencido}</p>}
        {minutos !== null && (
          <p className={minutos <= MINUTOS_AVISO ? `${estilosCarrito.vence} ${estilosCarrito.venceProximo}` : estilosCarrito.vence}>
            {minutos > 0
              ? `Tu carrito vence en ${minutos} min.${minutos <= MINUTOS_AVISO ? ' Envía la solicitud antes de que se vacíe.' : ''}`
              : 'Tu carrito está venciendo…'}
          </p>
        )}
        <p className={estilosCarrito.nota}>El carrito no reserva: las unidades se retienen al enviar la solicitud.</p>
        {errorGeneral && <p className={estilosCarrito.alerta} role="alert">{errorGeneral}</p>}
        <ul className={estilosCarrito.lista}>
          {lineas.map((l) => (
            <LineaDelCarrito key={claveLinea(l)} linea={l} disponible={disponibleDe(l)} ocupado={ocupado !== null}
              error={errorLinea?.clave === claveLinea(l) ? errorLinea.mensaje : null}
              onCambiarCantidad={(n) => void alCambiarCantidad(l, n)} onQuitar={() => void alQuitar(l)} />
          ))}
        </ul>
      </section>

      <div className={estilosCarrito.columna}>
        {horario && (
          <SelectorVentana valores={ventana} horario={horario} error={errorVentana} ahora={ahora}
            cargando={ocupado === 'ventana'} deshabilitado={ocupado !== null && ocupado !== 'ventana'}
            onCambiar={(v) => { setVentana(v); setErrorVentana(null); }} onEnviar={(e) => void alElegirVentana(e)} />
        )}

        <form className={estilosCarrito.panel} onSubmit={(e) => void alEnviar(e)} noValidate aria-labelledby="titulo-envio">
          <h2 id="titulo-envio" className={estilosCarrito.subtitulo}>Enviar solicitud</h2>
          {ventanaVigente && carrito.inicio && carrito.fin && (
            <p className={estilosCarrito.ventanaElegida}>
              <span>Retiro: {fechaHora(carrito.inicio)}</span>
              <span>Devolución: {fechaHora(carrito.fin)}</span>
            </p>
          )}
          {disponibilidad.tipo === 'error' && ventanaVigente && (
            <MensajeError mensaje={disponibilidad.mensaje} onReintentar={() => void refrescarDisponibilidad(carrito)} />
          )}
          <div className={estilosCarrito.campo}>
            <label className={estilosCarrito.etiqueta} htmlFor={idProposito}>Propósito de uso</label>
            <p id={`${idProposito}-ayuda`} className={estilosCarrito.ayuda}>
              En pocas palabras, para qué usarás los equipos. Por ejemplo: documental para la clase de Cine.
            </p>
            <textarea id={idProposito} ref={campoProposito} className={estilosCarrito.entrada} rows={3} required
              maxLength={MAX_PROPOSITO} value={proposito}
              onChange={(e) => { setProposito(e.target.value); setErrorProposito(null); }}
              aria-invalid={errorProposito ? true : undefined}
              aria-describedby={errorProposito ? `${idProposito}-ayuda ${idProposito}-error` : `${idProposito}-ayuda`} />
            {errorProposito && <p id={`${idProposito}-error`} className={estilosCarrito.errorCampo} role="alert">{errorProposito}</p>}
          </div>
          {errorEnvio && <p className={estilosCarrito.alerta} role="alert">{errorEnvio}</p>}
          {motivoBloqueo && <p id="motivo-bloqueo" className={estilosCarrito.ayuda}>{motivoBloqueo}</p>}
          <div>
            <Boton type="submit" cargando={ocupado === 'enviar'} textoCargando="Enviando solicitud…"
              disabled={!puedeEnviar || (ocupado !== null && ocupado !== 'enviar')}
              aria-describedby={motivoBloqueo ? 'motivo-bloqueo' : undefined}>
              Enviar solicitud
            </Boton>
          </div>
        </form>
      </div>
    </div>
  );
}
