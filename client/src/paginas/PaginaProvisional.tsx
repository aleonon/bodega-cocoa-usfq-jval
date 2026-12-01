import estilos from './Paginas.module.css';
import { useTituloDocumento } from './useTituloDocumento';

type Props = { titulo: string; descripcion?: string };

/** Pantalla provisional mientras se construye la de verdad. */
export function PaginaProvisional({ titulo, descripcion }: Props) {
  useTituloDocumento(titulo);
  return (
    <section className={estilos.encabezado}>
      <h1 className={estilos.titulo}>{titulo}</h1>
      <p className={estilos.proximamente}>Próximamente</p>
      {descripcion && <p className={estilos.descripcion}>{descripcion}</p>}
    </section>
  );
}
