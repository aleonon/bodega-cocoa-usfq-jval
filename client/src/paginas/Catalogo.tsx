// Catálogo público (CA-2.1 a CA-2.5) con dos secciones (CA-6.2): «Equipos sueltos» y
// «Kits». La sección activa, la búsqueda y la categoría viven en la URL. En el celular
// el buscador queda fijo bajo la navegación (CA-6.5).
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { leerHorario } from '../api/carrito';
import { listarCategorias, listarKits, listarProductos } from '../api/catalogo';
import { Esqueleto } from '../componentes/Esqueleto/Esqueleto';
import { MensajeError } from '../componentes/MensajeError/MensajeError';
import { Pestanas } from '../componentes/Pestanas/Pestanas';
import { TarjetaVacia } from '../componentes/TarjetaVacia/TarjetaVacia';
import catalogo from '../componentes/catalogo/Catalogo.module.css';
import { CalendarioCatalogo } from '../componentes/catalogo/CalendarioCatalogo';
import type { DisponibilidadTarjeta } from '../componentes/catalogo/LineaDisponibilidad';
import { TarjetaKit } from '../componentes/catalogo/TarjetaKit';
import { TarjetaProducto } from '../componentes/catalogo/TarjetaProducto';
import { useCarga } from '../estado/useCarga';
import { useDisponibilidad } from '../estado/useDisponibilidad';
import { errorDeRango, kitsDisponibles } from '../utils/disponibilidad';
import { normalizar } from '../utils/texto';
import estilos from './Catalogo.module.css';
import { useTituloDocumento } from './useTituloDocumento';

type Seccion = 'equipos' | 'kits';
const cargarProductos = () => Promise.all([listarProductos(), listarCategorias()]);
const VACIO_EQUIPOS = 'No encontramos equipos con esos filtros. Quita un filtro o explora otra categoría.';

export function Catalogo() {
  useTituloDocumento('Catálogo');
  const [parametros, setParametros] = useSearchParams();
  const q = parametros.get('q') ?? '';
  const categoria = parametros.get('categoria') ?? '';
  const seccion: Seccion = parametros.get('seccion') === 'kits' ? 'kits' : 'equipos';
  const desde = parametros.get('desde');
  const hasta = parametros.get('hasta');
  const solo = parametros.get('solo') === '1';
  const [ahora] = useState(() => Date.now());
  const { estado, reintentar } = useCarga(cargarProductos);
  // Los kits se cargan aparte: si fallan, los equipos siguen visibles.
  const kits = useCarga(listarKits);

  // Cambia un parámetro de la URL sin llenar el historial (se puede compartir y recargar).
  // Los demás parámetros (sección, búsqueda, categoría) se conservan.
  function fijar(nombre: 'q' | 'categoria' | 'seccion' | 'solo', valor: string) {
    fijarVarios({ [nombre]: valor });
  }
  function fijarVarios(cambios: Record<string, string>) {
    setParametros((p) => {
      const nuevos = new URLSearchParams(p);
      for (const [nombre, valor] of Object.entries(cambios)) {
        if (valor) nuevos.set(nombre, valor); else nuevos.delete(nombre);
      }
      return nuevos;
    }, { replace: true });
  }

  const termino = normalizar(q);

  // Horario de app_settings: hasta tenerlo no se muestra el selector ni se consulta. Las horas
  // y su validación salen de utils/horario.
  const horario = useCarga(leerHorario);
  const datosHorario = horario.estado.tipo === 'listo' ? horario.estado.datos : null;

  // Rango de la URL (?desde=&hasta=, ISO). Si no es válido (fechas, futuro u horas fuera
  // de utils/horario) no se consulta y el error se muestra junto a los campos. Hasta
  // tener el horario no se consulta.
  const errorUrl = desde && hasta && datosHorario ? errorDeRango(desde, hasta, ahora) : null;
  const rango = desde && hasta && datosHorario && !errorUrl ? { desde, hasta } : null;
  // Ids a consultar: equipos + componentes de kits. Se espera a que ambas listas se
  // resuelvan para hacer UNA sola consulta por rango.
  const ids = useMemo(() => {
    if (estado.tipo !== 'listo' || kits.estado.tipo === 'cargando') return null;
    const lista = estado.datos[0].map((p) => p.id);
    if (kits.estado.tipo === 'listo') for (const k of kits.estado.datos) for (const c of k.componentes) lista.push(c.productoId);
    return lista;
  }, [estado, kits.estado]);
  const disp = useDisponibilidad(rango, ids);
  const dispDe = (libres: number | null | undefined): DisponibilidadTarjeta | undefined =>
    disp.estado.tipo === 'consultando' ? { estado: 'consultando' }
      : disp.estado.tipo === 'listo' ? { estado: 'listo', libres: libres ?? null }
        : undefined;
  const libresMapa = disp.estado.tipo === 'listo' ? disp.estado.libres : null;
  const filtrarSolo = solo && libresMapa !== null;

  const equipos = useMemo(() => {
    if (estado.tipo !== 'listo') return [];
    const [productos, categorias] = estado.datos;
    const nombreCategoria = categorias.find((c) => c.slug === categoria)?.nombre;
    return productos.filter((p) =>
      (!categoria || p.categoria === nombreCategoria) &&
      (!termino || normalizar(`${p.nombre} ${p.marca ?? ''} ${p.categoria ?? ''}`).includes(termino)) &&
      (!filtrarSolo || (libresMapa!.get(p.id) ?? 0) > 0));
  }, [estado, termino, categoria, filtrarSolo, libresMapa]);

  // Los kits no tienen categoría: se busca en su nombre y en los de sus componentes.
  const kitsFiltrados = useMemo(() => {
    if (kits.estado.tipo !== 'listo') return [];
    return kits.estado.datos.filter((k) =>
      (!termino || normalizar(`${k.nombre} ${k.componentes.map((c) => c.nombre).join(' ')}`).includes(termino)) &&
      (!filtrarSolo || (kitsDisponibles(k, libresMapa!) ?? 0) >= 1));
  }, [kits.estado, termino, filtrarSolo, libresMapa]);

  const totalEquipos = estado.tipo === 'listo' ? ` (${estado.datos[0].length})` : '';
  const totalKits = kits.estado.tipo === 'listo' ? ` (${kits.estado.datos.length})` : '';
  const enKits = seccion === 'kits';
  // Enlaces de los estados vacíos: quitan solo los filtros indicados y conservan la
  // sección y el rango de fechas.
  const sinParametros = (...nombres: string[]) => {
    const p = new URLSearchParams(parametros);
    for (const n of nombres) p.delete(n);
    const texto = p.toString();
    return texto ? `/catalogo?${texto}` : '/catalogo';
  };
  const sinBusqueda = sinParametros('q', 'solo');
  const sinFiltrosEquipos = sinParametros('q', 'categoria', 'solo');

  return (
    <div className={estilos.pagina}>
      <header className={estilos.cabecera}>
        <h1 className={estilos.titulo}>Catálogo</h1>
        <p className={estilos.bajada}>Encuentra el equipo para tu próximo proyecto.</p>
      </header>

      {/* Desplegable nativo (ronda 2B): cerrado al inicio; abierto si la URL ya trae una
          ventana de fechas (aplicada o con error). Al cerrarlo el selector sigue montado. */}
      <details className={estilos.desplegable} open={Boolean(desde || hasta)}>
        <summary className={estilos.resumen}>Disponibilidad por fechas</summary>
        <CalendarioCatalogo
          key={`${desde ?? ''}|${hasta ?? ''}`}
          horario={horario.estado.tipo === 'listo' ? { tipo: 'listo', datos: horario.estado.datos }
            : horario.estado.tipo === 'error' ? { tipo: 'error', reintentar: horario.reintentar } : { tipo: 'cargando' }}
          desde={desde}
          hasta={hasta}
          errorUrl={errorUrl}
          ahora={ahora}
          estado={disp.estado}
          reintentar={disp.reintentar}
          alElegir={(d, h) => fijarVarios({ desde: d, hasta: h })}
        />
      </details>

      <Pestanas<Seccion>
        etiqueta="Secciones del catálogo"
        prefijo="catalogo"
        activa={seccion}
        alElegir={(s) => fijar('seccion', s === 'equipos' ? '' : s)}
        pestanas={[
          { id: 'equipos', texto: `Equipos sueltos${totalEquipos}` },
          { id: 'kits', texto: `Kits${totalKits}` },
        ]}
      >
        <div className={estilos.panel}>
          {/* Fijo bajo la navegación al hacer scroll (CA-6.5) */}
          <form className={estilos.barraBuscador} role="search" data-buscador-fijo="" onSubmit={(e) => e.preventDefault()}>
            <label className={estilos.etiqueta} htmlFor="buscar-catalogo">{enKits ? 'Buscar kit' : 'Buscar equipo'}</label>
            <div className={estilos.campo}>
              <input
                id="buscar-catalogo"
                className={estilos.entrada}
                type="search"
                placeholder={enKits ? 'Nombre del kit o de un equipo' : 'Nombre, marca o categoría'}
                value={q}
                onChange={(e) => fijar('q', e.target.value)}
              />
            </div>
          </form>

          {libresMapa !== null && (
            <div>
              <button type="button" className={catalogo.chip} aria-pressed={solo}
                onClick={() => fijar('solo', solo ? '' : '1')}>Solo disponibles</button>
            </div>
          )}

          {!enKits && estado.tipo === 'listo' && (
            <nav aria-label="Categorías">
              <ul className={catalogo.chips}>
                <li>
                  <button type="button" className={catalogo.chip} aria-pressed={!categoria}
                    onClick={() => fijar('categoria', '')}>Todas</button>
                </li>
                {estado.datos[1].map((c) => (
                  <li key={c.slug}>
                    <button type="button" className={catalogo.chip} aria-pressed={categoria === c.slug}
                      onClick={() => fijar('categoria', categoria === c.slug ? '' : c.slug)}>{c.nombre}</button>
                  </li>
                ))}
              </ul>
            </nav>
          )}

          {!enKits && (
            <section className={estilos.seccion} aria-labelledby="titulo-equipos">
              <h2 id="titulo-equipos" className={estilos.subtitulo}>Equipos sueltos</h2>
              {estado.tipo === 'cargando' && <Esqueleto etiqueta="Cargando el catálogo…" lineas={6} />}
              {estado.tipo === 'error' && <MensajeError mensaje={estado.mensaje} onReintentar={reintentar} />}
              {estado.tipo === 'listo' && (
                <>
                  <p className={estilos.resultado} role="status">
                    {equipos.length === 1 ? '1 equipo' : `${equipos.length} equipos`}
                  </p>
                  {equipos.length === 0 ? (
                    <TarjetaVacia nivelTitulo={3} titulo={VACIO_EQUIPOS}
                      accion={{ texto: 'Quitar filtros', a: sinFiltrosEquipos }} />
                  ) : (
                    <ul className={`${catalogo.rejilla} ${estilos.lista}`} aria-busy={disp.estado.tipo === 'consultando' || undefined}>
                      {equipos.map((p) => (
                        <li key={p.id}><TarjetaProducto producto={p} disponibilidad={dispDe(libresMapa?.get(p.id))} /></li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </section>
          )}

          {enKits && (
            <section className={estilos.seccion} aria-labelledby="titulo-kits">
              <h2 id="titulo-kits" className={estilos.subtitulo}>Kits</h2>
              {kits.estado.tipo === 'cargando' && <Esqueleto etiqueta="Cargando los kits…" lineas={3} />}
              {kits.estado.tipo === 'error' && (
                <MensajeError mensaje="No pudimos cargar los kits. Inténtalo de nuevo." onReintentar={kits.reintentar} />
              )}
              {kits.estado.tipo === 'listo' && (
                <>
                  <p className={estilos.resultado} role="status">
                    {kitsFiltrados.length === 1 ? '1 kit' : `${kitsFiltrados.length} kits`}
                  </p>
                  {kitsFiltrados.length === 0 ? (
                    <TarjetaVacia nivelTitulo={3}
                      titulo={kits.estado.datos.length === 0 ? 'Todavía no hay kits en el catálogo.'
                        : filtrarSolo ? 'No encontramos kits disponibles con esos filtros.' : 'No encontramos kits con esa búsqueda.'}
                      accion={kits.estado.datos.length === 0 ? undefined
                        : { texto: filtrarSolo ? 'Quitar filtros' : 'Quitar búsqueda', a: sinBusqueda }} />
                  ) : (
                    <ul className={`${catalogo.rejilla} ${estilos.lista}`} aria-busy={disp.estado.tipo === 'consultando' || undefined}>
                      {kitsFiltrados.map((k) => (
                        <li key={k.id}><TarjetaKit kit={k} disponibilidad={dispDe(libresMapa ? kitsDisponibles(k, libresMapa) : null)} /></li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </section>
          )}
        </div>
      </Pestanas>
    </div>
  );
}
