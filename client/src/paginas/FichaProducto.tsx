import { Link, useParams } from 'react-router-dom';
import { obtenerProducto } from '../api/catalogo';
import { Esqueleto } from '../componentes/Esqueleto/Esqueleto';
import { MensajeError } from '../componentes/MensajeError/MensajeError';
import { TarjetaVacia } from '../componentes/TarjetaVacia/TarjetaVacia';
import { BotonAgregar } from '../componentes/catalogo/BotonAgregar';
import { Imagen } from '../componentes/catalogo/Imagen';
import { useCarga } from '../estado/useCarga';
import { unidades } from '../utils/texto';
import estilos from './Catalogo.module.css';
import { useTituloDocumento } from './useTituloDocumento';

export function FichaProducto() {
  const { slug = '' } = useParams();
  const { estado, reintentar } = useCarga(() => obtenerProducto(slug), slug);
  const producto = estado.tipo === 'listo' ? estado.datos : null;
  useTituloDocumento(producto?.nombre ?? 'Ficha del equipo');

  return (
    <div className={estilos.pagina}>
      <nav aria-label="Ruta de navegación" className={estilos.migas}>
        <Link to="/catalogo">← Volver al catálogo</Link>
      </nav>

      {estado.tipo === 'cargando' && <Esqueleto etiqueta="Cargando el equipo…" lineas={5} />}
      {estado.tipo === 'error' && <MensajeError mensaje={estado.mensaje} onReintentar={reintentar} />}
      {estado.tipo === 'listo' && !producto && (
        <TarjetaVacia titulo="No encontramos este equipo"
          descripcion="Puede que el enlace esté mal escrito o que el equipo ya no esté en el catálogo."
          accion={{ texto: 'Ir al catálogo', a: '/catalogo' }} />
      )}

      {producto && (
        <article className={estilos.ficha}>
          <div className={estilos.galeria}>
            <Imagen url={producto.imagenes[0] ?? null} nombre={producto.nombre} prioritaria />
            {producto.imagenes.length > 1 && (
              <div className={estilos.miniaturas}>
                {producto.imagenes.slice(1).map((url, i) => (
                  <Imagen key={url} url={url} nombre={`${producto.nombre} (vista ${i + 2})`} />
                ))}
              </div>
            )}
          </div>
          <div className={estilos.info}>
            <h1 className={estilos.titulo}>{producto.nombre}</h1>
            <dl className={estilos.datos}>
              {producto.categoria && (<><dt>Categoría</dt><dd>{producto.categoria}</dd></>)}
              {producto.marca && (<><dt>Marca</dt><dd>{producto.marca}</dd></>)}
              {producto.modelo && (<><dt>Modelo</dt><dd>{producto.modelo}</dd></>)}
              <dt>Unidades</dt><dd>{unidades(producto.unidades)}</dd>
            </dl>
            {producto.descripcion && <p className={estilos.descripcion}>{producto.descripcion}</p>}
            <div className={estilos.accionesFicha}>
              <BotonAgregar item={{ productoId: producto.id, cantidad: 1 }} nombre={producto.nombre} />
            </div>
          </div>
        </article>
      )}
    </div>
  );
}
