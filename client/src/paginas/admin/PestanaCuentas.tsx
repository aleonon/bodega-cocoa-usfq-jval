// Pestaña «Cuentas» de /admin (CA-1.5, CA-1.6, CA-1.7, CA-8.1 a CA-8.6): revisar las cuentas
// que esperan aprobación («Aprobar» y «Rechazar» con motivo), crear cuentas por
// preautorización («Crear cuenta», chip «Esperando primer ingreso» con «Revocar»), ver el
// promedio de estrellas, abrir el perfil (calificar, sancionar, bloquear) y desbloquear
// desde el chip «Bloqueadas». Toda regla la vuelve a validar la base.
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  aprobarCuenta, bloquearCuenta, desbloquearCuenta, ErrorCuentasAdmin, listarCuentas, MENSAJE_YA_REVISADA,
  promediosCalificacion, rechazarCuenta,
  type CuentaAdmin, type EstadoCuentaAdmin, type Promedio, type TipoCuenta,
} from '../../api/cuentasAdmin';
import { Boton } from '../../componentes/Boton/Boton';
import formulario from '../../componentes/carrito/Carrito.module.css';
import catalogo from '../../componentes/catalogo/Catalogo.module.css';
import avisos from '../../componentes/cuenta/Cuenta.module.css';
import { Esqueleto } from '../../componentes/Esqueleto/Esqueleto';
import { Insignia } from '../../componentes/Insignia/Insignia';
import type { EstadoInsignia } from '../../componentes/Insignia/estados';
import { MensajeError } from '../../componentes/MensajeError/MensajeError';
import estilos from '../../componentes/solicitudes/Solicitudes.module.css';
import { TarjetaVacia } from '../../componentes/TarjetaVacia/TarjetaVacia';
import { fechaHora } from '../../utils/fechas';
import { caracteresVisibles } from '../../utils/texto';
import { FormularioCrearCuenta, ListaPreautorizadas } from './CrearCuenta';
import { PerfilCuenta } from './PerfilCuenta';

export const MOTIVO_MIN = 5;
export const MOTIVO_MAX = 500;
const MENSAJE_GENERICO = 'No pudimos completar esta acción. Revisa tu conexión e inténtalo de nuevo.';

type Filtro = EstadoCuentaAdmin | 'preautorizada';
const FILTROS: { estado: Filtro; texto: string; vacio: string }[] = [
  { estado: 'pendiente', texto: 'Pendientes', vacio: 'No hay cuentas pendientes.' },
  { estado: 'habilitado', texto: 'Habilitadas', vacio: 'No hay cuentas habilitadas.' },
  { estado: 'rechazado', texto: 'Rechazadas', vacio: 'No hay cuentas rechazadas.' },
  { estado: 'deshabilitado', texto: 'Bloqueadas', vacio: 'No hay cuentas bloqueadas.' },
  { estado: 'preautorizada', texto: 'Esperando primer ingreso', vacio: 'No hay cuentas esperando su primer ingreso.' },
];
export const MENSAJE_CUENTA_CREADA = 'Cuenta creada. Dile a la persona que entre con su correo USFQ y su código.';
const MENSAJE_CUENTA_HABILITADA = 'Cuenta creada. Esa persona ya se había registrado: su cuenta quedó habilitada.';
const INSIGNIA: Record<EstadoCuentaAdmin, EstadoInsignia> = {
  pendiente: 'cuenta_pendiente', habilitado: 'cuenta_habilitada', rechazado: 'cuenta_rechazada',
  deshabilitado: 'cuenta_bloqueada',
};
const TIPOS: Record<TipoCuenta, string> = {
  estudiante: 'Estudiante', docente_personal: 'Personal o docente', administrador: 'Administrador',
};

type Carga = { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'listo'; cuentas: CuentaAdmin[] };
/** null = los promedios no se pudieron cargar (la lista sigue funcionando). */
type Promedios = Map<string, Promedio> | null;
type Resultado = { tono: 'exito' | 'error'; texto: string };

const mensajeDe = (e: unknown) => (e instanceof ErrorCuentasAdmin ? e.message : MENSAJE_GENERICO);
/** Caracteres como los cuenta la base para el máximo (char_length), sin espacios de los extremos. */
const largoMotivo = (texto: string) => [...texto.trim()].length;

/** Promedios de estrellas; si fallan, la lista igual se muestra. */
const cargarPromedios = (): Promise<Promedios> => promediosCalificacion().catch(() => null);

type Props = {
  /** Avisa a la página que cambió el número de pendientes (para «Cuentas (n)»). */
  alCambiar?: () => void;
};

export function PestanaCuentas({ alCambiar }: Props) {
  const [filtro, setFiltro] = useState<Filtro>('pendiente');
  const [creando, setCreando] = useState(false);
  // Sube al crear una cuenta: vuelve a montar la lista activa con los datos nuevos.
  const [version, setVersion] = useState(0);
  const botonCrear = useRef<HTMLButtonElement>(null);
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' });
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [rechazando, setRechazando] = useState<string | null>(null);
  const [perfilAbierto, setPerfilAbierto] = useState<string | null>(null);
  const [desbloqueando, setDesbloqueando] = useState<string | null>(null); // confirmación en la tarjeta
  const [promedios, setPromedios] = useState<Promedios>(new Map());
  // Cuentas cuyo promedio no se pudo actualizar tras calificarlas (se ve el anterior con aviso).
  const [promediosFallidos, setPromediosFallidos] = useState<ReadonlySet<string>>(new Set());
  const enCurso = useRef(false); // doble clic: corta antes de que React repinte
  const pedido = useRef(0);
  const zonaResultado = useRef<HTMLDivElement>(null);

  const cargar = useCallback(async (estado: EstadoCuentaAdmin) => {
    const n = ++pedido.current;
    setCarga({ tipo: 'cargando' });
    try {
      const [cuentas, p] = await Promise.all([listarCuentas(estado), cargarPromedios()]);
      if (n === pedido.current) { setPromedios(p); if (p) setPromediosFallidos(new Set()); setCarga({ tipo: 'listo', cuentas }); }
    } catch (e) {
      if (n === pedido.current) setCarga({ tipo: 'error', mensaje: mensajeDe(e) });
    }
  }, []);

  useEffect(() => {
    if (filtro === 'preautorizada') return; // esa lista se carga sola (ListaPreautorizadas)
    let vigente = true;
    const n = ++pedido.current;
    Promise.all([listarCuentas(filtro), cargarPromedios()]).then(
      ([cuentas, p]) => {
        if (vigente && n === pedido.current) { setPromedios(p); if (p) setPromediosFallidos(new Set()); setCarga({ tipo: 'listo', cuentas }); }
      },
      (e: unknown) => { if (vigente && n === pedido.current) setCarga({ tipo: 'error', mensaje: mensajeDe(e) }); },
    );
    return () => { vigente = false; };
  }, [filtro, version]);

  // El resultado recibe el foco: la tarjeta acaba de desaparecer de «Pendientes».
  useEffect(() => { if (resultado) zonaResultado.current?.focus(); }, [resultado]);

  function elegir(estado: Filtro) {
    if (estado === filtro) return;
    setRechazando(null);
    setPerfilAbierto(null);
    setDesbloqueando(null);
    setResultado(null);
    setPromediosFallidos(new Set());
    setCarga({ tipo: 'cargando' });
    setFiltro(estado);
  }

  function alCrear(r: 'preautorizada' | 'habilitada') {
    setCreando(false);
    setResultado({ tono: 'exito', texto: r === 'habilitada' ? MENSAJE_CUENTA_HABILITADA : MENSAJE_CUENTA_CREADA });
    alCambiar?.(); // si estaba pendiente y quedó habilitada, baja «Cuentas (n)»
    if (filtro !== 'preautorizada') setCarga({ tipo: 'cargando' });
    setVersion((v) => v + 1);
  }

  /**
   * Ejecuta una acción; si sale bien, saca la cuenta de la lista y avisa arriba. Si falla, la
   * lista no cambia y el error va arriba, o a `alFallar` si se muestra junto al control (CA-8.4).
   */
  async function actuar(id: string, accion: () => Promise<void>, textoExito: string,
    alFallar?: (mensaje: string) => void): Promise<boolean> {
    if (enCurso.current) return false;
    enCurso.current = true;
    const pedidoInicial = pedido.current; // si la lista cambió (otro chip), no se toca
    setOcupado(id);
    setResultado(null);
    try {
      await accion();
      alCambiar?.();
      if (pedido.current !== pedidoInicial) return true;
      setCarga((c) => (c.tipo === 'listo' ? { tipo: 'listo', cuentas: c.cuentas.filter((x) => x.id !== id) } : c));
      setRechazando(null);
      setDesbloqueando(null);
      setPerfilAbierto((p) => (p === id ? null : p));
      setResultado({ tono: 'exito', texto: textoExito });
      return true;
    } catch (e) {
      if (pedido.current !== pedidoInicial) return false;
      const yaRevisada = e instanceof ErrorCuentasAdmin && e.message === MENSAJE_YA_REVISADA;
      // «Ya fue revisada» va arriba: la recarga quita la tarjeta y su error se perdería.
      if (alFallar && !yaRevisada) alFallar(mensajeDe(e));
      else setResultado({ tono: 'error', texto: mensajeDe(e) });
      // Otro administrador ya la revisó: la tarjeta está desactualizada, se recarga la lista.
      if (e instanceof ErrorCuentasAdmin && e.message === MENSAJE_YA_REVISADA) void recargarSinBorrarAviso();
      return false;
    } finally {
      enCurso.current = false;
      setOcupado(null);
    }
  }

  /** Bloquear y desbloquear: devuelve null si salió bien o el error para mostrarlo junto al control. */
  async function actuarEnLinea(id: string, accion: () => Promise<void>, textoExito: string): Promise<string | null> {
    let error: string | null = null;
    const ok = await actuar(id, accion, textoExito, (m) => { error = m; });
    // null también si el error ya se mostró arriba (o no hubo acción): nada que poner en línea.
    return ok ? null : error;
  }

  /** Recarga los promedios tras calificar. Si falla, conserva los anteriores y lo avisa en la tarjeta. */
  function recalcularPromedios(id: string) {
    promediosCalificacion().then(
      (p) => { setPromedios(p); setPromediosFallidos(new Set()); },
      () => setPromediosFallidos((anteriores) => new Set(anteriores).add(id)),
    );
  }

  /** Recarga la lista sin esqueleto (para no perder el aviso que acaba de mostrarse). */
  async function recargarSinBorrarAviso() {
    const n = ++pedido.current;
    try {
      if (filtro === 'preautorizada') return;
      const cuentas = await listarCuentas(filtro);
      if (n === pedido.current) setCarga({ tipo: 'listo', cuentas });
    } catch {
      /* la lista anterior sigue a la vista; el aviso ya explica la situación */
    }
  }

  const actual = FILTROS.find((f) => f.estado === filtro)!;

  return (
    <section className={formulario.columna} aria-labelledby="titulo-cuentas-admin">
      <h2 id="titulo-cuentas-admin" className={formulario.subtitulo}>Cuentas</h2>

      {creando ? (
        <FormularioCrearCuenta alCrear={alCrear}
          alCancelar={() => { setCreando(false); setTimeout(() => botonCrear.current?.focus(), 0); }} />
      ) : (
        <div>
          <Boton ref={botonCrear} variante="secundario" onClick={() => { setResultado(null); setCreando(true); }} disabled={ocupado !== null}>
            Crear cuenta
          </Boton>
        </div>
      )}

      <ul className={catalogo.chips} aria-label="Filtrar cuentas por estado">
        {FILTROS.map((f) => (
          <li key={f.estado}>
            <button type="button" className={catalogo.chip} aria-pressed={filtro === f.estado} onClick={() => elegir(f.estado)}
              disabled={ocupado !== null}>
              {f.texto}
            </button>
          </li>
        ))}
      </ul>

      {resultado && (
        <div ref={zonaResultado} tabIndex={-1} role={resultado.tono === 'error' ? 'alert' : 'status'}
          className={`${avisos.panel} ${avisos[resultado.tono]}`}>
          <p>{resultado.texto}</p>
        </div>
      )}

      {filtro === 'preautorizada' && <ListaPreautorizadas key={version} alResultado={setResultado} />}
      {filtro !== 'preautorizada' && carga.tipo === 'cargando' && <Esqueleto etiqueta="Cargando cuentas…" lineas={4} />}
      {filtro !== 'preautorizada' && carga.tipo === 'error' && <MensajeError mensaje={carga.mensaje} onReintentar={() => void cargar(filtro)} />}
      {filtro !== 'preautorizada' && carga.tipo === 'listo' && carga.cuentas.length === 0 && <TarjetaVacia nivelTitulo={3} titulo={actual.vacio} />}
      {filtro !== 'preautorizada' && carga.tipo === 'listo' && carga.cuentas.length > 0 && (
        <ul className={estilos.lista}>
          {carga.cuentas.map((c) => (
            <li key={c.id}>
              <TarjetaCuenta
                cuenta={c}
                ocupada={ocupado === c.id}
                bloqueada={ocupado !== null && ocupado !== c.id}
                rechazando={rechazando === c.id}
                promedio={promedios === null ? undefined : promedios.get(c.id) ?? null}
                perfilAbierto={perfilAbierto === c.id}
                desbloqueando={desbloqueando === c.id}
                alAlternarPerfil={() => { setResultado(null); setPerfilAbierto(perfilAbierto === c.id ? null : c.id); }}
                alAbrirRechazo={() => { setResultado(null); setRechazando(c.id); }}
                alCancelarRechazo={() => setRechazando(null)}
                alAbrirDesbloqueo={() => { setResultado(null); setDesbloqueando(c.id); }}
                alCancelarDesbloqueo={() => setDesbloqueando(null)}
                alAprobar={() => actuar(c.id, () => aprobarCuenta(c.id), 'Cuenta habilitada.')}
                alRechazar={(motivo) => actuar(c.id, () => rechazarCuenta(c.id, motivo), 'Cuenta rechazada.')}
                promedioDesactualizado={promediosFallidos.has(c.id)}
                alBloquear={(motivo) => actuarEnLinea(c.id, () => bloquearCuenta(c.id, motivo),
                  'Cuenta bloqueada. No podrá agregar al carrito ni enviar solicitudes. La verás en «Bloqueadas».')}
                alDesbloquear={() => actuarEnLinea(c.id, () => desbloquearCuenta(c.id),
                  'Cuenta desbloqueada. Ya puede volver a solicitar equipos.')}
                alCalificar={() => recalcularPromedios(c.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type PropsTarjeta = {
  cuenta: CuentaAdmin;
  ocupada: boolean;
  bloqueada: boolean;
  rechazando: boolean;
  /** undefined = no se pudo cargar; null = sin calificar. */
  promedio: Promedio | null | undefined;
  perfilAbierto: boolean;
  desbloqueando: boolean;
  alAlternarPerfil: () => void;
  alAbrirRechazo: () => void;
  alCancelarRechazo: () => void;
  alAbrirDesbloqueo: () => void;
  alCancelarDesbloqueo: () => void;
  alAprobar: () => Promise<boolean>;
  alRechazar: (motivo: string) => Promise<boolean>;
  /** La última recarga del promedio falló: se ve el anterior con un aviso. */
  promedioDesactualizado: boolean;
  /** null = salió bien; si no, el error para mostrar junto al control (CA-8.4). */
  alBloquear: (motivo: string) => Promise<string | null>;
  alDesbloquear: () => Promise<string | null>;
  alCalificar: () => void;
};

const decimal = new Intl.NumberFormat('es-EC', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** «★★★★☆ 3,5 (2 calificaciones)» o «Sin calificar». Las estrellas son decorativas. */
function PromedioEstrellas({ promedio }: { promedio: Promedio | null | undefined }) {
  if (promedio === undefined) return <p className={estilos.enviada}>Calificación no disponible</p>;
  if (promedio === null) return <p className={estilos.enviada}>Sin calificar</p>;
  const llenas = Math.round(promedio.promedio);
  const texto = `Promedio: ${decimal.format(promedio.promedio)} de 5 (${promedio.total} ${promedio.total === 1 ? 'calificación' : 'calificaciones'})`;
  return (
    <p className={estilos.enviada}>
      <span aria-hidden="true">{'★'.repeat(llenas)}{'☆'.repeat(5 - llenas)} </span>
      {texto}
    </p>
  );
}

function TarjetaCuenta({
  cuenta, ocupada, bloqueada, rechazando, promedio, promedioDesactualizado, perfilAbierto, desbloqueando, alAlternarPerfil, alAbrirRechazo,
  alCancelarRechazo, alAbrirDesbloqueo, alCancelarDesbloqueo, alAprobar, alRechazar, alBloquear, alDesbloquear, alCalificar,
}: PropsTarjeta) {
  const id = useId();
  const [errorDesbloqueo, setErrorDesbloqueo] = useState<string | null>(null);
  const nombre = cuenta.nombre?.trim() || 'Sin nombre';

  return (
    <article className={estilos.tarjeta} aria-labelledby={`${id}-nombre`}>
      <div className={estilos.cabecera}>
        <h3 id={`${id}-nombre`} className={estilos.titulo}>{nombre}</h3>
        <Insignia estado={INSIGNIA[cuenta.estado]} />
      </div>
      <p className={estilos.ventana}>
        <span>{cuenta.correo}</span>
        <span>{TIPOS[cuenta.tipo]}</span>
      </p>
      <p className={estilos.enviada}>Registrada: {fechaHora(cuenta.registradaEn)}</p>
      <PromedioEstrellas promedio={promedio} />
      <div role="status">
        {promedioDesactualizado && <p className={estilos.enviada}>No se pudo actualizar el promedio.</p>}
      </div>
      {(cuenta.estado === 'rechazado' || cuenta.estado === 'deshabilitado') && cuenta.motivoRechazo && (
        <p className={estilos.motivo}>
          <span className={estilos.etiqueta}>{cuenta.estado === 'deshabilitado' ? 'Motivo del bloqueo:' : 'Motivo:'}</span> {cuenta.motivoRechazo}
        </p>
      )}

      {cuenta.estado === 'pendiente' && !rechazando && (
        <div className={formulario.acciones}>
          <Boton onClick={() => void alAprobar()} cargando={ocupada} textoCargando="Aprobando…" disabled={bloqueada}
            aria-label={ocupada ? `Aprobando la cuenta de ${nombre}` : `Aprobar la cuenta de ${nombre}`}>
            Aprobar
          </Boton>
          <Boton variante="secundario" onClick={alAbrirRechazo} disabled={ocupada || bloqueada}
            aria-label={`Rechazar la cuenta de ${nombre}`}>
            Rechazar
          </Boton>
        </div>
      )}

      {cuenta.estado === 'pendiente' && rechazando && (
        <FormularioRechazo ocupada={ocupada} bloqueada={bloqueada} alCancelar={alCancelarRechazo} alRechazar={alRechazar} />
      )}

      {cuenta.estado === 'deshabilitado' && !desbloqueando && !perfilAbierto && (
        <div className={formulario.acciones}>
          <Boton variante="secundario" onClick={alAbrirDesbloqueo} disabled={ocupada || bloqueada}
            aria-label={`Desbloquear la cuenta de ${nombre}`}>
            Desbloquear
          </Boton>
        </div>
      )}
      {cuenta.estado === 'deshabilitado' && desbloqueando && !perfilAbierto && (
        <div className={formulario.campo}>
          <p>¿Desbloquear a {nombre}? Volverá a poder agregar al carrito y enviar solicitudes.</p>
          <div className={formulario.acciones}>
            <Boton onClick={() => { setErrorDesbloqueo(null); void alDesbloquear().then(setErrorDesbloqueo); }}
              cargando={ocupada} textoCargando="Desbloqueando…" disabled={bloqueada}>
              Confirmar desbloqueo
            </Boton>
            <Boton variante="secundario" onClick={() => { setErrorDesbloqueo(null); alCancelarDesbloqueo(); }} disabled={ocupada}>Cancelar</Boton>
          </div>
          {/* role="alert" ya es una región aria-live asertiva: sin contenedor extra para no leerlo dos veces. */}
          {errorDesbloqueo && <p className={formulario.errorCampo} role="alert">{errorDesbloqueo}</p>}
        </div>
      )}

      {!rechazando && !desbloqueando && (
        <div>
          <Boton variante="secundario" onClick={alAlternarPerfil} disabled={ocupada || bloqueada}
            aria-expanded={perfilAbierto} aria-controls={perfilAbierto ? `perfil-${cuenta.id}` : undefined}
            aria-label={`${perfilAbierto ? 'Ocultar' : 'Ver'} perfil de ${nombre}`}>
            {perfilAbierto ? 'Ocultar perfil' : 'Ver perfil'}
          </Boton>
        </div>
      )}
      {perfilAbierto && (
        <PerfilCuenta cuenta={cuenta} bloqueada={bloqueada} cambiandoEstado={ocupada}
          alBloquear={alBloquear} alDesbloquear={alDesbloquear} alCalificar={alCalificar} />
      )}
    </article>
  );
}

type PropsFormulario = {
  ocupada: boolean;
  bloqueada: boolean;
  alCancelar: () => void;
  alRechazar: (motivo: string) => Promise<boolean>;
};

/** Motivo del rechazo dentro de la tarjeta (sin modal). Se monta al abrirlo: al cerrarse, su texto se descarta. */
function FormularioRechazo({ ocupada, bloqueada, alCancelar, alRechazar }: PropsFormulario) {
  const id = useId();
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const campo = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { campo.current?.focus(); }, []);

  async function confirmar(evento: FormEvent) {
    evento.preventDefault();
    // CA-8.6: el mínimo cuenta solo caracteres visibles (misma regla que la base).
    if (caracteresVisibles(motivo) < MOTIVO_MIN) {
      setError(`Escribe un motivo de al menos ${MOTIVO_MIN} caracteres.`);
      campo.current?.focus();
      return;
    }
    if (largoMotivo(motivo) > MOTIVO_MAX) {
      setError(`El motivo no puede pasar de ${MOTIVO_MAX} caracteres.`);
      campo.current?.focus();
      return;
    }
    setError(null);
    await alRechazar(motivo);
  }

  return (
    <form className={formulario.campo} onSubmit={confirmar} noValidate>
      <label className={formulario.etiqueta} htmlFor={`${id}-motivo`}>Motivo del rechazo</label>
      <textarea id={`${id}-motivo`} ref={campo} className={formulario.entrada} rows={3} value={motivo}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-contador${error ? ` ${id}-error` : ''}`}
        onChange={(e) => { setMotivo(e.target.value); if (error) setError(null); }} />
      <p id={`${id}-contador`} className={formulario.ayuda}>
        {largoMotivo(motivo)}/{MOTIVO_MAX} · La persona lo verá al ingresar. Mínimo {MOTIVO_MIN} caracteres.
      </p>
      {error && <p id={`${id}-error`} className={formulario.errorCampo} role="alert">{error}</p>}
      <div className={formulario.acciones}>
        <Boton type="submit" cargando={ocupada} textoCargando="Rechazando…" disabled={bloqueada}>Confirmar rechazo</Boton>
        <Boton variante="secundario" onClick={alCancelar} disabled={ocupada}>Cancelar</Boton>
      </div>
    </form>
  );
}
