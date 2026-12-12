// Portada (CA-6.1): qué es Bodega COCOA, una muestra de equipos reales y el camino al
// catálogo. El texto sale de README.md y docs/contexto-proyecto.md: nada inventado.
import { Link } from 'react-router-dom';
import { listarProductos } from '../api/catalogo';
import { clasesBoton } from '../componentes/Boton/clasesBoton';
import { Imagen } from '../componentes/catalogo/Imagen';
import { Esqueleto } from '../componentes/Esqueleto/Esqueleto';
import { MensajeError } from '../componentes/MensajeError/MensajeError';
import { TarjetaVacia } from '../componentes/TarjetaVacia/TarjetaVacia';
import { useCarga } from '../estado/useCarga';
import { useSesion } from '../estado/Sesion';
import { elegirMuestra } from '../utils/portada';
import estilos from './Portada.module.css';
import { useTituloDocumento } from './useTituloDocumento';

export function Portada() {
  useTituloDocumento('Bodega COCOA');
  const { usuario } = useSesion();
  const { estado, reintentar } = useCarga(listarProductos);

  return (
    <div className={estilos.pagina}>
      <section className={estilos.presentacion} aria-labelledby="titulo-portada">
        <h1 id="titulo-portada" className={estilos.titulo}>Bodega COCOA</h1>
        <p className={estilos.lema}>Menos fricción. Más creación.</p>
        <p className={estilos.texto}>
          La bodega de equipos audiovisuales de COCOA, en la USFQ. Si eres estudiante o profesor
          autorizado, explora el catálogo, pide varios equipos en una sola solicitud y sigue su estado.
          Cada solicitud la revisa y aprueba el personal de COCOA.
        </p>
        <div className={estilos.acciones}>
          <Link className={clasesBoton('principal')} to="/catalogo">Ver catálogo</Link>
          {!usuario && <Link className={clasesBoton('secundario')} to="/entrar">Iniciar sesión</Link>}
        </div>
      </section>

      <section className={estilos.muestra} aria-labelledby="titulo-muestra">
        <h2 id="titulo-muestra" className={estilos.subtitulo}>Algunos equipos de la bodega</h2>
        {estado.tipo === 'cargando' && <Esqueleto etiqueta="Cargando equipos…" lineas={4} />}
        {estado.tipo === 'error' && <MensajeError mensaje={estado.mensaje} onReintentar={reintentar} />}
        {estado.tipo === 'listo' && estado.datos.length === 0 && (
          <TarjetaVacia nivelTitulo={3} titulo="Todavía no hay equipos en el catálogo." />
        )}
        {estado.tipo === 'listo' && estado.datos.length > 0 && (
          <ul className={estilos.rejilla}>
            {elegirMuestra(estado.datos).map((p) => (
              <li key={p.id}>
                <Link className={estilos.tarjeta} to={`/catalogo/${p.slug}`}>
                  <Imagen url={p.imagenUrl} nombre={p.nombre} />
                  <span className={estilos.nombre}>{p.nombre}</span>
                  {p.categoria && <span className={estilos.categoria}>{p.categoria}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
