import estilos from './Disposicion.module.css';
import { Contenedor } from './Contenedor';

export function Pie() {
  return (
    <footer className={estilos.pie}>
      <Contenedor>
        <div className={estilos.pieInterior}>
          <p className={estilos.marcaPie}>Bodega COCOA</p>
          <p className={estilos.creditos}>
            Universidad San Francisco de Quito · Desarrollo Web 3
          </p>
        </div>
      </Contenedor>
    </footer>
  );
}
