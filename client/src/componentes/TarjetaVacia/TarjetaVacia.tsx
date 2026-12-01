import { Link } from 'react-router-dom';
import { clasesBoton } from '../Boton/clasesBoton';
import estilos from './TarjetaVacia.module.css';

type Props = {
  titulo: string;
  descripcion?: string;
  /** Siguiente acción sugerida, por ejemplo «Explorar catálogo». */
  accion?: { texto: string; a: string };
  /** Nivel del encabezado según dónde se use (por defecto h2). */
  nivelTitulo?: 2 | 3;
};

export function TarjetaVacia({ titulo, descripcion, accion, nivelTitulo = 2 }: Props) {
  const Titulo = nivelTitulo === 3 ? 'h3' : 'h2';
  return (
    <section className={estilos.tarjeta}>
      <Titulo className={estilos.titulo}>{titulo}</Titulo>
      {descripcion && <p className={estilos.descripcion}>{descripcion}</p>}
      {accion && <Link className={clasesBoton('secundario')} to={accion.a}>{accion.texto}</Link>}
    </section>
  );
}
