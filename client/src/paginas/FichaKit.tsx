import { Link, useParams } from 'react-router-dom';
import { obtenerKit } from '../api/catalogo';
import { Esqueleto } from '../componentes/Esqueleto/Esqueleto';
import { MensajeError } from '../componentes/MensajeError/MensajeError';
import { TarjetaVacia } from '../componentes/TarjetaVacia/TarjetaVacia';
import { BotonAgregar } from '../componentes/catalogo/BotonAgregar';
import { Imagen } from '../componentes/catalogo/Imagen';
import { useCarga } from '../estado/useCarga';
import estilos from './Catalogo.module.css';
import { useTituloDocumento } from './useTituloDocumento';

export function FichaKit() {
  const { slug = '' } = useParams();
  const { estado, reintentar } = useCarga(() => obtenerKit(slug), slug);
  const kit = estado.tipo === 'listo' ? estado.datos : null;
  useTituloDocumento(kit?.nombre ?? 'Ficha del kit');

  return (
    <div className={estilos.pagina}>
      <nav aria-label="Ruta de navegación" className={estilos.migas}>
        <Link to="/catalogo">← Volver al catálogo</Link>
      </nav>

      {estado.tipo === 'cargando' && <Esqueleto etiqueta="Cargando el kit…" lineas={5} />}
      {estado.tipo === 'error' && <MensajeError mensaje={estado.mensaje} onReintentar={reintentar} />}
      {estado.tipo === 'listo' && !kit && (
        <TarjetaVacia titulo="No encontramos este kit"
          descripcion="Puede que el enlace esté mal escrito o que el kit ya no esté en el catálogo."
          accion={{ texto: 'Ir al catálogo', a: '/catalogo' }} />
      )}

      {kit && (
        <article className={estilos.ficha}>
          <Imagen url={kit.imagenUrl} nombre={kit.nombre} prioritaria />
          <div className={estilos.info}>
            <h1 className={estilos.titulo}>{kit.nombre}</h1>
            <section aria-labelledby="titulo-contenido">
              <h2 id="titulo-contenido" className={estilos.subtitulo}>Contenido del kit</h2>
              <ul className={estilos.componentes}>
                {kit.componentes.map((c) => (
                  <li key={c.productoId}>
                    {c.slug ? <Link to={`/catalogo/${c.slug}`}>{c.nombre}</Link> : <span>{c.nombre}</span>}
                    <span className={estilos.cantidad}><span className="solo-lector">cantidad: </span>× {c.cantidad}</span>
                  </li>
                ))}
              </ul>
            </section>
            {kit.descripcion && <p className={estilos.descripcion}>{kit.descripcion}</p>}
            <div className={estilos.accionesFicha}>
              <BotonAgregar item={{ kitId: kit.id, cantidad: 1 }} nombre={kit.nombre} />
            </div>
          </div>
        </article>
      )}
    </div>
  );
}
