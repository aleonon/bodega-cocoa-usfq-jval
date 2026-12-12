import { Link } from 'react-router-dom';
import type { Producto } from '../../api/catalogo';
import { unidades } from '../../utils/texto';
import { clasesBoton } from '../Boton/clasesBoton';
import { BotonAgregar } from './BotonAgregar';
import estilos from './Catalogo.module.css';
import { Imagen } from './Imagen';
import { LineaDisponibilidad, type DisponibilidadTarjeta } from './LineaDisponibilidad';

export function TarjetaProducto({ producto, disponibilidad }: { producto: Producto; disponibilidad?: DisponibilidadTarjeta }) {
  return (
    <article className={estilos.tarjeta}>
      <Imagen url={producto.imagenUrl} nombre={producto.nombre} />
      <h3 className={estilos.nombre}>
        <Link to={`/catalogo/${producto.slug}`}>{producto.nombre}</Link>
      </h3>
      <p className={estilos.meta}>
        {producto.categoria && <span>{producto.categoria}</span>}
        <span>{unidades(producto.unidades)}</span>
      </p>
      <LineaDisponibilidad disponibilidad={disponibilidad} />
      <div className={estilos.acciones}>
        <Link className={clasesBoton('secundario')} to={`/catalogo/${producto.slug}`}
          aria-label={`Ver equipo: ${producto.nombre}`}>
          Ver equipo
        </Link>
        <BotonAgregar item={{ productoId: producto.id, cantidad: 1 }} nombre={producto.nombre} />
      </div>
    </article>
  );
}
