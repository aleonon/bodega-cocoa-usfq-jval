import { Link } from 'react-router-dom';
import { clasesBoton } from '../componentes/Boton/clasesBoton';
import estilos from './Paginas.module.css';
import { useTituloDocumento } from './useTituloDocumento';

export function NoEncontrada() {
  useTituloDocumento('Página no encontrada');
  return (
    <section className={estilos.encabezado}>
      <h1 className={estilos.titulo}>No encontramos esta página</h1>
      <p className={estilos.descripcion}>
        Puede que el enlace esté mal escrito o que la página ya no exista.
      </p>
      <div className={estilos.acciones}>
        <Link className={clasesBoton('principal')} to="/catalogo">Ir al catálogo</Link>
      </div>
    </section>
  );
}
