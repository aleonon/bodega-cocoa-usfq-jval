// /mis-solicitudes: solicitudes propias con estado, ventana e ítems (vista my_requests, RLS).
import { listarMisSolicitudes } from '../api/solicitudes';
import { Esqueleto } from '../componentes/Esqueleto/Esqueleto';
import { MensajeError } from '../componentes/MensajeError/MensajeError';
import estilos from '../componentes/solicitudes/Solicitudes.module.css';
import { TarjetaSolicitud } from '../componentes/solicitudes/TarjetaSolicitud';
import { TarjetaVacia } from '../componentes/TarjetaVacia/TarjetaVacia';
import { useCarga } from '../estado/useCarga';
import paginas from './Catalogo.module.css';
import { useTituloDocumento } from './useTituloDocumento';

export function MisSolicitudes() {
  useTituloDocumento('Mis solicitudes');
  const { estado, reintentar } = useCarga(listarMisSolicitudes);
  return (
    <div className={paginas.pagina}>
      <h1 className={paginas.titulo}>Mis solicitudes</h1>
      {estado.tipo === 'cargando' && <Esqueleto etiqueta="Cargando tus solicitudes…" lineas={4} />}
      {estado.tipo === 'error' && <MensajeError mensaje={estado.mensaje} onReintentar={reintentar} />}
      {estado.tipo === 'listo' && estado.datos.length === 0 && (
        <TarjetaVacia titulo="Todavía no tienes solicitudes."
          descripcion="Arma tu carrito con los equipos que necesitas y envía tu solicitud."
          accion={{ texto: 'Explorar catálogo', a: '/catalogo' }} />
      )}
      {estado.tipo === 'listo' && estado.datos.length > 0 && (
        <ul className={estilos.lista}>
          {estado.datos.map((s) => <TarjetaSolicitud key={s.id} solicitud={s} />)}
        </ul>
      )}
    </div>
  );
}
