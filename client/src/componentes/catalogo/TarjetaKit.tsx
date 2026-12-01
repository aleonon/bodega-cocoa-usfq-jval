import { Link } from 'react-router-dom';
import type { Kit } from '../../api/catalogo';
import { componentes } from '../../utils/texto';
import { clasesBoton } from '../Boton/clasesBoton';
import { BotonAgregar } from './BotonAgregar';
import estilos from './Catalogo.module.css';
import { Imagen } from './Imagen';

export function TarjetaKit({ kit }: { kit: Kit }) {
  return (
    <article className={estilos.tarjeta}>
      <Imagen url={kit.imagenUrl} nombre={kit.nombre} />
      <h3 className={estilos.nombre}>
        <Link to={`/kits/${kit.slug}`}>{kit.nombre}</Link>
      </h3>
      <p className={estilos.meta}><span>Kit</span><span>{componentes(kit.componentes.length)}</span></p>
      <div className={estilos.acciones}>
        <Link className={clasesBoton('secundario')} to={`/kits/${kit.slug}`} aria-label={`Ver kit: ${kit.nombre}`}>
          Ver kit
        </Link>
        <BotonAgregar item={{ kitId: kit.id, cantidad: 1 }} nombre={kit.nombre} />
      </div>
    </article>
  );
}
