import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { listarCategorias, listarKits, listarProductos } from '../api/catalogo';
import { Esqueleto } from '../componentes/Esqueleto/Esqueleto';
import { MensajeError } from '../componentes/MensajeError/MensajeError';
import { TarjetaVacia } from '../componentes/TarjetaVacia/TarjetaVacia';
import catalogo from '../componentes/catalogo/Catalogo.module.css';
import { TarjetaKit } from '../componentes/catalogo/TarjetaKit';
import { TarjetaProducto } from '../componentes/catalogo/TarjetaProducto';
import { useCarga } from '../estado/useCarga';
import { normalizar } from '../utils/texto';
import estilos from './Catalogo.module.css';
import { useTituloDocumento } from './useTituloDocumento';

const cargarProductos = () => Promise.all([listarProductos(), listarCategorias()]);

export function Catalogo() {
  useTituloDocumento('Catálogo');
  const [parametros, setParametros] = useSearchParams();
  const q = parametros.get('q') ?? '';
  const categoria = parametros.get('categoria') ?? '';
  const { estado, reintentar } = useCarga(cargarProductos);
  // Los kits se cargan aparte: si fallan, los 30 equipos siguen visibles.
  const kits = useCarga(listarKits);

  // Cambia un parámetro de la URL sin llenar el historial (se puede compartir y recargar).
  function fijar(nombre: 'q' | 'categoria', valor: string) {
    setParametros((p) => {
      const nuevos = new URLSearchParams(p);
      if (valor) nuevos.set(nombre, valor); else nuevos.delete(nombre);
      return nuevos;
    }, { replace: true });
  }

  const filtrados = useMemo(() => {
    if (estado.tipo !== 'listo') return [];
    const [productos, categorias] = estado.datos;
    const nombreCategoria = categorias.find((c) => c.slug === categoria)?.nombre;
    const termino = normalizar(q);
    return productos.filter((p) =>
      (!categoria || p.categoria === nombreCategoria) &&
      (!termino || normalizar(`${p.nombre} ${p.marca ?? ''} ${p.categoria ?? ''}`).includes(termino)));
  }, [estado, q, categoria]);

  return (
    <div className={estilos.pagina}>
      <header className={estilos.cabecera}>
        <h1 className={estilos.titulo}>Catálogo</h1>
        <p className={estilos.bajada}>Encuentra el equipo para tu próximo proyecto.</p>

        <form className={estilos.buscador} role="search" onSubmit={(e) => e.preventDefault()}>
          <label className={estilos.etiqueta} htmlFor="buscar-equipo">Buscar equipo</label>
          <div className={estilos.campo}>
            <input
              id="buscar-equipo"
              className={estilos.entrada}
              type="search"
              placeholder="Nombre, marca o categoría"
              value={q}
              onChange={(e) => fijar('q', e.target.value)}
            />
          </div>
        </form>

        {estado.tipo === 'listo' && (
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
      </header>

      {estado.tipo === 'cargando' && <Esqueleto etiqueta="Cargando el catálogo…" lineas={6} />}

      {estado.tipo === 'error' && <MensajeError mensaje={estado.mensaje} onReintentar={reintentar} />}

      {estado.tipo === 'listo' && (
        <>
          <section className={estilos.seccion} aria-labelledby="titulo-equipos">
            <h2 id="titulo-equipos" className={estilos.subtitulo}>Equipos</h2>
            <p className={estilos.resultado} role="status">
              {filtrados.length === 1 ? '1 equipo' : `${filtrados.length} equipos`}
            </p>
            {filtrados.length === 0 ? (
              <TarjetaVacia
                nivelTitulo={3}
                titulo="No encontramos equipos con esos filtros. Quita un filtro o explora otra categoría."
                accion={{ texto: 'Quitar filtros', a: '/catalogo' }}
              />
            ) : (
              <ul className={catalogo.rejilla}>
                {filtrados.map((p) => <li key={p.id}><TarjetaProducto producto={p} /></li>)}
              </ul>
            )}
          </section>

          <section className={estilos.seccion} aria-labelledby="titulo-kits">
            <h2 id="titulo-kits" className={estilos.subtitulo}>Kits</h2>
            {kits.estado.tipo === 'cargando' && <Esqueleto etiqueta="Cargando los kits…" lineas={3} />}
            {kits.estado.tipo === 'error' && (
              <MensajeError mensaje="No pudimos cargar los kits. Inténtalo de nuevo." onReintentar={kits.reintentar} />
            )}
            {kits.estado.tipo === 'listo' && (
              kits.estado.datos.length === 0 ? (
                <p className={estilos.resultado}>Todavía no hay kits en el catálogo.</p>
              ) : (
                <ul className={catalogo.rejilla}>
                  {kits.estado.datos.map((k) => <li key={k.id}><TarjetaKit kit={k} /></li>)}
                </ul>
              )
            )}
          </section>
        </>
      )}
    </div>
  );
}
