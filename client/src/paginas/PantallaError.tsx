import { Link, useRouteError } from 'react-router-dom';
import { MensajeError } from '../componentes/MensajeError/MensajeError';
import estilos from './Paginas.module.css';
import { useTituloDocumento } from './useTituloDocumento';

/** Error inesperado de una ruta: mensaje en español, sin detalles técnicos. */
export function PantallaError() {
  const error = useRouteError();
  useTituloDocumento('Algo salió mal');
  if (import.meta.env.DEV) console.error(error); // solo en desarrollo, para el equipo
  return (
    <main className={estilos.pantallaError}>
      <section className={estilos.encabezado}>
        <h1 className={estilos.titulo}>Algo salió mal</h1>
        <MensajeError
          mensaje="No pudimos mostrar esta página. Inténtalo de nuevo en unos segundos."
          onReintentar={() => window.location.reload()}
        />
        <Link to="/catalogo">Ir al catálogo</Link>
      </section>
    </main>
  );
}
