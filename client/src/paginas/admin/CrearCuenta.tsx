// «Crear cuenta» y lista «Esperando primer ingreso» (CA-8.1). Solo se montan dentro de
// la pestaña «Cuentas» de /admin (SoloAdmin); la base vuelve a validar todo.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { esCorreoUsfq, MENSAJE_DOMINIO } from '../../api/cuenta';
import {
  crearCuenta, ErrorCuentasAdmin, listarPreautorizadas, revocarPreautorizacion,
  type Preautorizada, type ResultadoCrearCuenta,
} from '../../api/cuentasAdmin';
import { Boton } from '../../componentes/Boton/Boton';
import formulario from '../../componentes/carrito/Carrito.module.css';
import { Esqueleto } from '../../componentes/Esqueleto/Esqueleto';
import { Insignia } from '../../componentes/Insignia/Insignia';
import { MensajeError } from '../../componentes/MensajeError/MensajeError';
import estilos from '../../componentes/solicitudes/Solicitudes.module.css';
import { TarjetaVacia } from '../../componentes/TarjetaVacia/TarjetaVacia';
import { fechaHora } from '../../utils/fechas';

const MAX_NOMBRE = 120;
const GENERICO = 'No pudimos completar esta acción. Revisa tu conexión e inténtalo de nuevo.';
const mensajeDe = (e: unknown) => (e instanceof ErrorCuentasAdmin ? e.message : GENERICO);

type PropsFormulario = {
  alCrear: (resultado: ResultadoCrearCuenta) => void;
  alCancelar: () => void;
};

/** Formulario en la misma página: correo y nombre, errores junto a cada campo, Enter envía. */
export function FormularioCrearCuenta({ alCrear, alCancelar }: PropsFormulario) {
  const id = useId();
  const [correo, setCorreo] = useState('');
  const [nombre, setNombre] = useState('');
  const [errores, setErrores] = useState<{ correo?: string; nombre?: string; general?: string }>({});
  const [enviando, setEnviando] = useState(false);
  const campoCorreo = useRef<HTMLInputElement>(null);
  const campoNombre = useRef<HTMLInputElement>(null);

  useEffect(() => { campoCorreo.current?.focus(); }, []);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (enviando) return;
    // CA-8.6: .trim() de JS quita espacios, tabuladores y saltos de línea.
    const nuevos: typeof errores = {};
    if (!esCorreoUsfq(correo)) nuevos.correo = MENSAJE_DOMINIO;
    if (!nombre.trim()) nuevos.nombre = 'Escribe el nombre de la persona.';
    else if ([...nombre.trim()].length > MAX_NOMBRE) nuevos.nombre = `El nombre no puede pasar de ${MAX_NOMBRE} caracteres.`;
    setErrores(nuevos);
    if (nuevos.correo) { campoCorreo.current?.focus(); return; }
    if (nuevos.nombre) { campoNombre.current?.focus(); return; }

    setEnviando(true);
    try {
      alCrear(await crearCuenta(correo, nombre));
    } catch (e) {
      const texto = mensajeDe(e);
      // Los errores de la base sobre el correo (ya preautorizado, ya registrado) van junto al correo.
      if (/correo/i.test(texto)) { setErrores({ correo: texto }); campoCorreo.current?.focus(); }
      else setErrores({ general: texto });
    } finally {
      setEnviando(false);
    }
  }

  const describe = (campo: 'correo' | 'nombre', ayuda?: string) =>
    [ayuda, errores[campo] ? `${id}-${campo}-error` : null].filter(Boolean).join(' ') || undefined;

  return (
    <form className={formulario.panel} onSubmit={enviar} noValidate aria-labelledby={`${id}-titulo`}>
      <h3 id={`${id}-titulo`} className={formulario.subtitulo}>Crear cuenta</h3>
      <p id={`${id}-ayuda`} className={formulario.ayuda}>
        La persona no recibe una contraseña: entra con su correo USFQ y el código que le llega, y su cuenta nace habilitada.
      </p>
      <div className={formulario.campo}>
        <label className={formulario.etiqueta} htmlFor={`${id}-correo`}>Correo USFQ</label>
        <input id={`${id}-correo`} ref={campoCorreo} className={formulario.entrada} type="email" inputMode="email"
          autoComplete="off" placeholder="nombre@estud.usfq.edu.ec" value={correo}
          aria-invalid={errores.correo ? true : undefined} aria-describedby={describe('correo', `${id}-ayuda`)}
          onChange={(e) => { setCorreo(e.target.value); if (errores.correo) setErrores((x) => ({ ...x, correo: undefined })); }} />
        {errores.correo && <p id={`${id}-correo-error`} className={formulario.errorCampo} role="alert">{errores.correo}</p>}
      </div>
      <div className={formulario.campo}>
        <label className={formulario.etiqueta} htmlFor={`${id}-nombre`}>Nombre y apellido</label>
        <input id={`${id}-nombre`} ref={campoNombre} className={formulario.entrada} maxLength={MAX_NOMBRE} value={nombre}
          aria-invalid={errores.nombre ? true : undefined} aria-describedby={describe('nombre')}
          onChange={(e) => { setNombre(e.target.value); if (errores.nombre) setErrores((x) => ({ ...x, nombre: undefined })); }} />
        {errores.nombre && <p id={`${id}-nombre-error`} className={formulario.errorCampo} role="alert">{errores.nombre}</p>}
      </div>
      {errores.general && <p className={formulario.errorCampo} role="alert">{errores.general}</p>}
      <div className={formulario.acciones}>
        <Boton type="submit" cargando={enviando} textoCargando="Creando…">Crear cuenta</Boton>
        <Boton variante="secundario" onClick={alCancelar} disabled={enviando}>Cancelar</Boton>
      </div>
    </form>
  );
}

type PropsLista = {
  /** Avisa el resultado de revocar (éxito o error) para mostrarlo arriba. */
  alResultado: (r: { tono: 'exito' | 'error'; texto: string }) => void;
};

type Carga = { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'listo'; lista: Preautorizada[] };

/** Chip «Esperando primer ingreso»: preautorizaciones vigentes, con «Revocar». */
export function ListaPreautorizadas({ alResultado }: PropsLista) {
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' });
  const [intento, setIntento] = useState(0);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const enCurso = useRef(false);

  useEffect(() => {
    let vigente = true;
    listarPreautorizadas().then(
      (lista) => { if (vigente) setCarga({ tipo: 'listo', lista }); },
      (e: unknown) => { if (vigente) setCarga({ tipo: 'error', mensaje: mensajeDe(e) }); },
    );
    return () => { vigente = false; };
  }, [intento]);

  async function revocar(p: Preautorizada) {
    if (enCurso.current) return;
    enCurso.current = true;
    setOcupado(p.correo);
    try {
      await revocarPreautorizacion(p.correo);
      setCarga((c) => (c.tipo === 'listo' ? { tipo: 'listo', lista: c.lista.filter((x) => x.correo !== p.correo) } : c));
      alResultado({ tono: 'exito', texto: `Se revocó la preautorización de ${p.correo}.` });
    } catch (e) {
      alResultado({ tono: 'error', texto: mensajeDe(e) });
    } finally {
      enCurso.current = false;
      setOcupado(null);
    }
  }

  if (carga.tipo === 'cargando') return <Esqueleto etiqueta="Cargando cuentas…" lineas={3} />;
  if (carga.tipo === 'error') {
    return <MensajeError mensaje={carga.mensaje} onReintentar={() => { setCarga({ tipo: 'cargando' }); setIntento((n) => n + 1); }} />;
  }
  if (carga.lista.length === 0) return <TarjetaVacia nivelTitulo={3} titulo="No hay cuentas esperando su primer ingreso." />;
  return (
    <ul className={estilos.lista}>
      {carga.lista.map((p) => (
        <li key={p.correo}>
          <article className={estilos.tarjeta} aria-label={p.nombre}>
            <div className={estilos.cabecera}>
              <h3 className={estilos.titulo}>{p.nombre}</h3>
              <Insignia estado="cuenta_pendiente" texto="Esperando primer ingreso" />
            </div>
            <p className={estilos.ventana}><span>{p.correo}</span></p>
            <p className={estilos.enviada}>Creada: {fechaHora(p.creadaEn)}</p>
            <div className={formulario.acciones}>
              <Boton variante="secundario" onClick={() => void revocar(p)} cargando={ocupado === p.correo}
                textoCargando="Revocando…" disabled={ocupado !== null && ocupado !== p.correo}
                aria-label={`Revocar la preautorización de ${p.nombre}`}>
                Revocar
              </Boton>
            </div>
          </article>
        </li>
      ))}
    </ul>
  );
}
