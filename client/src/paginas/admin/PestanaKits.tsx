// Pestaña «Kits» de /admin (CA-11.1 a CA-11.4): lista con «Nuevo kit», «Editar»,
// «Archivar» y «Restaurar», y un formulario con nombre, descripción y una tabla de
// equipos (buscador, cantidad con + y −, quitar). La base vuelve a validar todo.
// La foto del kit no se toca aquí (sin subida de imágenes).
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type Ref } from 'react';
import {
  archivarKit, buscarEquipos, CANTIDAD_MAX, DESCRIPCION_MAX, ErrorKitsAdmin, guardarKit, listarKitsAdmin, NOMBRE_MAX,
  type ComponenteKit, type EquipoBuscado, type KitAdmin,
} from '../../api/kitsAdmin';
import { Boton } from '../../componentes/Boton/Boton';
import formulario from '../../componentes/carrito/Carrito.module.css';
import catalogo from '../../componentes/catalogo/Catalogo.module.css';
import avisos from '../../componentes/cuenta/Cuenta.module.css';
import { Esqueleto } from '../../componentes/Esqueleto/Esqueleto';
import { MensajeError } from '../../componentes/MensajeError/MensajeError';
import lista from '../../componentes/solicitudes/Solicitudes.module.css';
import { TarjetaVacia } from '../../componentes/TarjetaVacia/TarjetaVacia';
import { fechaHora } from '../../utils/fechas';
import { caracteresVisibles } from '../../utils/texto';
import estilos from './PestanaKits.module.css';

const MENSAJE_GENERICO = 'No pudimos completar esta acción. Revisa tu conexión e inténtalo de nuevo.';
const mensajeDe = (e: unknown) => (e instanceof ErrorKitsAdmin ? e.message : MENSAJE_GENERICO);
const largo = (texto: string) => [...texto.trim()].length;
const equiposTexto = (n: number) => `${n} ${n === 1 ? 'equipo' : 'equipos'}`;

type Carga = { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'listo'; kits: KitAdmin[] };
type Aviso = { tono: 'exito' | 'error'; texto: string } | null;
/** null: sin formulario; 'nuevo'; o el kit que se edita. */
type Editor = null | 'nuevo' | KitAdmin;

export function PestanaKits() {
  const [carga, setCarga] = useState<Carga>({ tipo: 'cargando' });
  const [verArchivados, setVerArchivados] = useState(false);
  const [editor, setEditor] = useState<Editor>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [archivando, setArchivando] = useState<number | null>(null);
  const enCurso = useRef(false);
  const zonaAviso = useRef<HTMLDivElement>(null);
  const botonNuevo = useRef<HTMLButtonElement>(null);

  const cargar = useCallback(async (conEsqueleto = true) => {
    if (conEsqueleto) setCarga({ tipo: 'cargando' });
    try {
      setCarga({ tipo: 'listo', kits: await listarKitsAdmin() });
    } catch (e) {
      setCarga({ tipo: 'error', mensaje: mensajeDe(e) });
    }
  }, []);

  useEffect(() => {
    let vigente = true;
    listarKitsAdmin().then(
      (kits) => { if (vigente) setCarga({ tipo: 'listo', kits }); },
      (e: unknown) => { if (vigente) setCarga({ tipo: 'error', mensaje: mensajeDe(e) }); },
    );
    return () => { vigente = false; };
  }, []);

  useEffect(() => { if (aviso) zonaAviso.current?.focus(); }, [aviso]);

  function abrir(e: Editor) {
    setAviso(null);
    setEditor(e);
  }

  async function alGuardado() {
    setEditor(null);
    setAviso({ tono: 'exito', texto: 'Kit guardado.' });
    await cargar(false);
  }

  async function alternarArchivo(kit: KitAdmin) {
    if (enCurso.current) return;
    enCurso.current = true;
    setArchivando(kit.id);
    setAviso(null);
    try {
      await archivarKit(kit.id, !kit.archivado);
      setAviso({
        tono: 'exito',
        texto: kit.archivado ? `Kit «${kit.nombre}» restaurado. Vuelve a aparecer en el catálogo.`
          : `Kit «${kit.nombre}» archivado. Ya no aparece en el catálogo.`,
      });
      await cargar(false);
    } catch (e) {
      setAviso({ tono: 'error', texto: mensajeDe(e) });
    } finally {
      enCurso.current = false;
      setArchivando(null);
    }
  }

  const kits = carga.tipo === 'listo' ? carga.kits : [];
  const visibles = kits.filter((k) => k.archivado === verArchivados);
  const cuantosArchivados = kits.filter((k) => k.archivado).length;
  const ocupado = archivando !== null;

  return (
    <section className={formulario.columna} aria-labelledby="titulo-kits-admin">
      <div className={estilos.cabecera}>
        <h2 id="titulo-kits-admin" className={formulario.subtitulo}>Kits</h2>
        {editor === null && (
          <Boton ref={botonNuevo} onClick={() => abrir('nuevo')} disabled={ocupado || carga.tipo !== 'listo'}>Nuevo kit</Boton>
        )}
      </div>

      {aviso && (
        <div ref={zonaAviso} tabIndex={-1} role={aviso.tono === 'error' ? 'alert' : 'status'}
          className={`${avisos.panel} ${avisos[aviso.tono]}`}>
          <p>{aviso.texto}</p>
        </div>
      )}

      {editor !== null && (
        <FormularioKit
          key={editor === 'nuevo' ? 'nuevo' : editor.id}
          kit={editor === 'nuevo' ? null : editor}
          alGuardado={alGuardado}
          alCancelar={() => { setEditor(null); requestAnimationFrame(() => botonNuevo.current?.focus()); }}
        />
      )}

      {editor === null && (
        <>
          <ul className={catalogo.chips} aria-label="Filtrar kits">
            <li>
              <button type="button" className={catalogo.chip} aria-pressed={!verArchivados} onClick={() => setVerArchivados(false)}>
                Activos
              </button>
            </li>
            <li>
              <button type="button" className={catalogo.chip} aria-pressed={verArchivados} onClick={() => setVerArchivados(true)}>
                {carga.tipo === 'listo' ? `Archivados (${cuantosArchivados})` : 'Archivados'}
              </button>
            </li>
          </ul>

          {carga.tipo === 'cargando' && <Esqueleto etiqueta="Cargando kits…" lineas={4} />}
          {carga.tipo === 'error' && <MensajeError mensaje={carga.mensaje} onReintentar={() => void cargar()} />}
          {carga.tipo === 'listo' && visibles.length === 0 && (
            <TarjetaVacia nivelTitulo={3}
              titulo={verArchivados ? 'No hay kits archivados' : 'Todavía no hay kits'}
              descripcion={verArchivados ? 'Los kits que archives aparecen aquí y puedes restaurarlos.'
                : 'Crea uno con «Nuevo kit»: elige los equipos y sus cantidades.'} />
          )}
          {carga.tipo === 'listo' && visibles.length > 0 && (
            <ul className={lista.lista}>
              {visibles.map((k) => (
                <li key={k.id}>
                  <TarjetaKit kit={k} inactivo={ocupado} archivando={archivando === k.id}
                    alEditar={() => abrir(k)} alArchivar={() => void alternarArchivo(k)} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------ tarjeta
type PropsTarjeta = {
  kit: KitAdmin;
  inactivo: boolean;
  archivando: boolean;
  alEditar: () => void;
  alArchivar: () => void;
};

function TarjetaKit({ kit, inactivo, archivando, alEditar, alArchivar }: PropsTarjeta) {
  const id = useId();
  const total = kit.componentes.reduce((s, c) => s + c.cantidad, 0);
  return (
    <article className={lista.tarjeta} aria-labelledby={`${id}-nombre`}>
      <div className={lista.cabecera}>
        <h3 id={`${id}-nombre`} className={lista.titulo}>{kit.nombre}</h3>
      </div>
      <p className={lista.enviada}>
        {equiposTexto(total)}{kit.archivado && kit.archivadoEl ? ` · Archivado: ${fechaHora(kit.archivadoEl)}` : ''}
      </p>
      {kit.componentes.length > 0 && (
        <ul className={lista.items}>
          {kit.componentes.map((c) => <li key={c.productId}>{c.cantidad} × {c.producto}</li>)}
        </ul>
      )}
      <div className={formulario.acciones}>
        {!kit.archivado && (
          <Boton variante="secundario" disabled={inactivo} onClick={alEditar} aria-label={`Editar ${kit.nombre}`}>Editar</Boton>
        )}
        <Boton variante="secundario" disabled={inactivo} cargando={archivando}
          textoCargando={kit.archivado ? 'Restaurando…' : 'Archivando…'} onClick={alArchivar}
          aria-label={`${kit.archivado ? 'Restaurar' : 'Archivar'} ${kit.nombre}`}>
          {kit.archivado ? 'Restaurar' : 'Archivar'}
        </Boton>
      </div>
    </article>
  );
}

// ------------------------------------------------------------ formulario
type Errores = { nombre?: string; descripcion?: string; componentes?: string; general?: string };

type PropsFormulario = {
  kit: KitAdmin | null;
  alGuardado: () => Promise<void>;
  alCancelar: () => void;
};

function FormularioKit({ kit, alGuardado, alCancelar }: PropsFormulario) {
  const id = useId();
  const [nombre, setNombre] = useState(kit?.nombre ?? '');
  const [descripcion, setDescripcion] = useState(kit?.descripcion ?? '');
  const [componentes, setComponentes] = useState<ComponenteKit[]>(kit?.componentes ?? []);
  const [errores, setErrores] = useState<Errores>({});
  const [guardando, setGuardando] = useState(false);
  const enCurso = useRef(false);
  const campoNombre = useRef<HTMLInputElement>(null);
  const campoDescripcion = useRef<HTMLTextAreaElement>(null);
  const campoBuscar = useRef<HTMLInputElement>(null);
  const zonaGeneral = useRef<HTMLDivElement>(null);

  useEffect(() => { campoNombre.current?.focus(); }, []);

  function limpiar(campo: keyof Errores) {
    if (errores[campo] || errores.general) setErrores({ ...errores, [campo]: undefined, general: undefined });
  }

  function agregar(equipo: EquipoBuscado) {
    limpiar('componentes');
    setComponentes((actuales) => actuales.some((c) => c.productId === equipo.id)
      ? actuales.map((c) => (c.productId === equipo.id ? { ...c, cantidad: Math.min(CANTIDAD_MAX, c.cantidad + 1) } : c))
      : [...actuales, { productId: equipo.id, producto: equipo.nombre, cantidad: 1 }]);
  }

  function cambiarCantidad(productId: number, delta: number) {
    limpiar('componentes');
    setComponentes((actuales) => actuales.map((c) => (c.productId === productId
      ? { ...c, cantidad: Math.min(CANTIDAD_MAX, Math.max(1, c.cantidad + delta)) } : c)));
  }

  function quitar(productId: number) {
    limpiar('componentes');
    setComponentes((actuales) => actuales.filter((c) => c.productId !== productId));
    campoBuscar.current?.focus();
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (enCurso.current) return;
    const nuevos: Errores = {};
    if (caracteresVisibles(nombre) < 1) nuevos.nombre = 'Escribe el nombre del kit.';
    else if (largo(nombre) > NOMBRE_MAX) nuevos.nombre = `El nombre no puede pasar de ${NOMBRE_MAX} caracteres.`;
    if (largo(descripcion) > DESCRIPCION_MAX) nuevos.descripcion = `La descripción no puede pasar de ${DESCRIPCION_MAX} caracteres.`;
    if (componentes.length === 0) nuevos.componentes = 'Agrega al menos un equipo al kit.';
    setErrores(nuevos);
    if (nuevos.nombre) { campoNombre.current?.focus(); return; }
    if (nuevos.descripcion) { campoDescripcion.current?.focus(); return; }
    if (nuevos.componentes) { campoBuscar.current?.focus(); return; }

    enCurso.current = true;
    setGuardando(true);
    try {
      await guardarKit(kit?.id ?? null, nombre, descripcion, componentes);
      enCurso.current = false;
      setGuardando(false);
      await alGuardado();
    } catch (e) {
      enCurso.current = false;
      setGuardando(false);
      const campo = e instanceof ErrorKitsAdmin ? e.campo : null;
      const texto = mensajeDe(e);
      setErrores(campo ? { [campo]: texto } : { general: texto });
      // Tras repintar: el buscador estaba deshabilitado mientras se guardaba.
      requestAnimationFrame(() => {
        if (campo === 'nombre') campoNombre.current?.focus();
        else if (campo === 'descripcion') campoDescripcion.current?.focus();
        else if (campo === 'componentes') campoBuscar.current?.focus();
        else zonaGeneral.current?.focus();
      });
    }
  }

  const titulo = kit ? `Editar kit «${kit.nombre}»` : 'Nuevo kit';
  return (
    <form className={`${formulario.panel} ${estilos.formulario}`} onSubmit={enviar} noValidate aria-labelledby={`${id}-titulo`}>
      <h3 id={`${id}-titulo`} className={formulario.subtitulo}>{titulo}</h3>

      {errores.general && (
        <div ref={zonaGeneral} tabIndex={-1} role="alert" className={`${avisos.panel} ${avisos.error}`}>
          <p>{errores.general}</p>
        </div>
      )}

      <div className={formulario.campo}>
        <label className={formulario.etiqueta} htmlFor={`${id}-nombre`}>Nombre</label>
        <input id={`${id}-nombre`} ref={campoNombre} className={formulario.entrada} value={nombre} autoComplete="off"
          aria-required="true" aria-invalid={errores.nombre ? true : undefined}
          aria-describedby={errores.nombre ? `${id}-nombre-error` : undefined}
          onChange={(e) => { setNombre(e.target.value); limpiar('nombre'); }} />
        {errores.nombre && <p id={`${id}-nombre-error`} className={formulario.errorCampo} role="alert">{errores.nombre}</p>}
      </div>

      <div className={formulario.campo}>
        <label className={formulario.etiqueta} htmlFor={`${id}-desc`}>Descripción (opcional)</label>
        <textarea id={`${id}-desc`} ref={campoDescripcion} className={formulario.entrada} rows={3} value={descripcion}
          aria-invalid={errores.descripcion ? true : undefined}
          aria-describedby={`${id}-desc-ayuda${errores.descripcion ? ` ${id}-desc-error` : ''}`}
          onChange={(e) => { setDescripcion(e.target.value); limpiar('descripcion'); }} />
        <p id={`${id}-desc-ayuda`} className={formulario.ayuda}>{largo(descripcion)}/{DESCRIPCION_MAX}</p>
        {errores.descripcion && <p id={`${id}-desc-error`} className={formulario.errorCampo} role="alert">{errores.descripcion}</p>}
      </div>

      <fieldset className={formulario.grupo} aria-describedby={errores.componentes ? `${id}-comp-error` : undefined}>
        <legend className={formulario.leyenda}>Equipos del kit</legend>
        <Buscador ref={campoBuscar} invalido={Boolean(errores.componentes)} deshabilitado={guardando} alElegir={agregar} />
        {errores.componentes && <p id={`${id}-comp-error`} className={formulario.errorCampo} role="alert">{errores.componentes}</p>}
        {componentes.length === 0 ? (
          <p className={formulario.ayuda}>Todavía no agregas equipos. Búscalos por nombre.</p>
        ) : (
          <div className={estilos.marcoTabla}>
            <table className={estilos.tabla}>
              <caption className="solo-lector">Equipos del kit y sus cantidades</caption>
              <thead>
                <tr><th scope="col">Equipo</th><th scope="col">Cantidad</th><th scope="col"><span className="solo-lector">Acciones</span></th></tr>
              </thead>
              <tbody>
                {componentes.map((c) => (
                  <tr key={c.productId}>
                    <th scope="row" className={estilos.equipo}>{c.producto}</th>
                    <td>
                      <div className={formulario.cantidad}>
                        <button type="button" className={formulario.botonCantidad}
                          aria-disabled={guardando || c.cantidad <= 1 ? true : undefined}
                          aria-label={`Quitar una unidad de ${c.producto}`}
                          onClick={() => { if (!guardando && c.cantidad > 1) cambiarCantidad(c.productId, -1); }}>−</button>
                        <span className={formulario.numero} aria-live="polite" aria-label={`Cantidad de ${c.producto}: ${c.cantidad}`}>{c.cantidad}</span>
                        <button type="button" className={formulario.botonCantidad}
                          aria-disabled={guardando || c.cantidad >= CANTIDAD_MAX ? true : undefined}
                          aria-label={`Agregar una unidad de ${c.producto}`}
                          onClick={() => { if (!guardando && c.cantidad < CANTIDAD_MAX) cambiarCantidad(c.productId, 1); }}>+</button>
                      </div>
                    </td>
                    <td>
                      <button type="button" className={formulario.quitar} aria-disabled={guardando ? true : undefined}
                        aria-label={`Quitar ${c.producto} del kit`}
                        onClick={() => { if (!guardando) quitar(c.productId); }}>Quitar</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </fieldset>

      <div className={formulario.acciones}>
        <Boton type="submit" cargando={guardando} textoCargando="Guardando…">Guardar</Boton>
        <Boton type="button" variante="secundario" disabled={guardando} onClick={alCancelar}>Cancelar</Boton>
      </div>
    </form>
  );
}

// ------------------------------------------------------------ buscador de equipos
type PropsBuscador = {
  ref: Ref<HTMLInputElement>;
  invalido: boolean;
  deshabilitado: boolean;
  alElegir: (equipo: EquipoBuscado) => void;
};

type Busqueda = { tipo: 'inactiva' } | { tipo: 'buscando' } | { tipo: 'error'; mensaje: string } | { tipo: 'listo'; equipos: EquipoBuscado[] };
/** Resultado de la última consulta respondida, con la clave (texto + intento) que la pidió. */
type Respuesta = { clave: string; busqueda: Busqueda };

function Buscador({ ref, invalido, deshabilitado, alElegir }: PropsBuscador) {
  const id = useId();
  const [texto, setTexto] = useState('');
  const [intento, setIntento] = useState(0);
  const [respuesta, setRespuesta] = useState<Respuesta | null>(null);
  const consulta = texto.trim();
  const clave = `${intento}|${consulta}`;
  // Se deriva del texto: con menos de 2 letras no se busca; si la respuesta es de otra
  // consulta, todavía se está buscando.
  const busqueda: Busqueda = consulta.length < 2 ? { tipo: 'inactiva' }
    : respuesta?.clave === clave ? respuesta.busqueda : { tipo: 'buscando' };

  useEffect(() => {
    if (consulta.length < 2) return;
    let vigente = true;
    const espera = setTimeout(() => {
      buscarEquipos(consulta).then(
        (equipos) => { if (vigente) setRespuesta({ clave, busqueda: { tipo: 'listo', equipos } }); },
        (e: unknown) => { if (vigente) setRespuesta({ clave, busqueda: { tipo: 'error', mensaje: mensajeDe(e) } }); },
      );
    }, 250);
    return () => { vigente = false; clearTimeout(espera); };
  }, [consulta, clave]);

  return (
    <div className={formulario.campo}>
      <label className={formulario.etiqueta} htmlFor={`${id}-buscar`}>Buscar equipo</label>
      <input id={`${id}-buscar`} ref={ref} type="search" className={formulario.entrada} value={texto} autoComplete="off"
        aria-invalid={invalido ? true : undefined} aria-describedby={`${id}-ayuda`} disabled={deshabilitado}
        onChange={(e) => setTexto(e.target.value)}
        // Enter en el buscador no envía el formulario del kit (se guarda solo con «Guardar»).
        onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
      <p id={`${id}-ayuda`} className={formulario.ayuda}>Escribe al menos 2 letras del nombre.</p>
      <div aria-live="polite">
        {busqueda.tipo === 'buscando' && <p className={formulario.consultando}>Buscando…</p>}
        {busqueda.tipo === 'error' && <MensajeError mensaje={busqueda.mensaje} onReintentar={() => setIntento((n) => n + 1)} />}
        {busqueda.tipo === 'listo' && busqueda.equipos.length === 0 && (
          <p className={formulario.ayuda}>No encontramos equipos con «{consulta}».</p>
        )}
        {busqueda.tipo === 'listo' && busqueda.equipos.length > 0 && (
          <p className="solo-lector">
            {busqueda.equipos.length === 1 ? '1 equipo encontrado.' : `${busqueda.equipos.length} equipos encontrados.`}
          </p>
        )}
      </div>
      {busqueda.tipo === 'listo' && busqueda.equipos.length > 0 && (
        <ul className={estilos.resultados} aria-label="Resultados de la búsqueda">
          {busqueda.equipos.map((e) => (
            <li key={e.id}>
              <button type="button" className={estilos.resultado} disabled={deshabilitado} onClick={() => alElegir(e)}
                aria-label={`Agregar ${e.nombre} al kit`}>
                <span className={estilos.nombreResultado}>{e.nombre}</span>
                {e.categoria && <span className={estilos.categoria}>{e.categoria}</span>}
                <span aria-hidden="true" className={estilos.mas}>Agregar</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
