import { Outlet } from 'react-router-dom';
import estilos from './Disposicion.module.css';
import { Anunciador } from './Anunciador';
import { Contenedor } from './Contenedor';
import { Navbar } from './Navbar';
import { Pie } from './Pie';

/** Diseño común de todas las rutas: navegación, contenido y pie. */
export function Disposicion() {
  return (
    <Anunciador>
    <div className={estilos.pagina}>
      <a className={estilos.saltar} href="#contenido">Saltar al contenido</a>
      <Navbar />
      <main id="contenido" tabIndex={-1} className={estilos.principal}>
        <Contenedor>
          <Outlet />
        </Contenedor>
      </main>
      <Pie />
    </div>
    </Anunciador>
  );
}
