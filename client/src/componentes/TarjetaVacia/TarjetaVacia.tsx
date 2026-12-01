import { Link } from 'react-router-dom';
import { clasesBoton } from '../Boton/clasesBoton';
import estilos from './TarjetaVacia.module.css';

type Props = {
  titulo: string;
  descripcion?: string;
  /** Siguiente acción sugerida, por ejemplo «Explorar catálogo». */
  accion?: { texto: string; a: string };
};

export function TarjetaVacia({ titulo, descripcion, accion }: Props) {
  return (
    <section className={estilos.tarjeta}>
      <h2 className={estilos.titulo}>{titulo}</h2>
      {descripcion && <p className={estilos.descripcion}>{descripcion}</p>}
      {accion && <Link className={clasesBoton('secundario')} to={accion.a}>{accion.texto}</Link>}
    </section>
  );
}
