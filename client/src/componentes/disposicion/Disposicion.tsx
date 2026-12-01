import { Outlet } from 'react-router-dom';
import estilos from './Disposicion.module.css';
import { ProveedorSesion } from '../../estado/Sesion';
import { Avisos } from './Avisos';
import { Contenedor } from './Contenedor';
import { Navbar } from './Navbar';
import { Pie } from './Pie';

/** Diseño común de todas las rutas: navegación, contenido y pie. */
export function Disposicion() {
  return (
    <ProveedorSesion>
    <Avisos>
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
    </Avisos>
    </ProveedorSesion>
  );
}
