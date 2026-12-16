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
        {/* Una sola palabra en serif (DESIGN.md §3); el nombre accesible sigue siendo «Bodega COCOA». */}
        <h1 id="titulo-portada" className={estilos.titulo}><span className={estilos.serif}>Bodega</span> COCOA</h1>
        <p className={estilos.lema}>Menos fricción. Más creación.</p>
        <p className={estilos.texto}>
          La bodega de equipos audiovisuales de COCOA, en la USFQ. Cualquiera puede explorar el
          catálogo. Los estudiantes y profesores con cuenta habilitada piden varios equipos en una sola
          solicitud y siguen su estado; el personal de COCOA la revisa y la aprueba o la rechaza completa.
        </p>
        <div className={estilos.acciones}>
          <Link className={clasesBoton('acento')} to="/catalogo">Ver catálogo</Link>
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
                  {/* Decorativa: el nombre del enlace ya es el del equipo */}
                  <Imagen url={p.imagenUrl} nombre={p.nombre} decorativa />
                  <span className={estilos.nombre}>{p.nombre}</span>
                  {/* El espacio evita que el nombre accesible quede pegado: «Sony FX3Cámaras» */}
                  {p.categoria && <>{' '}<span className={estilos.categoria}>{p.categoria}</span></>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Banda roja (ronda 2B): la foto es un fondo CSS decorativo; solo la frase es texto. */}
      <div className={estilos.banda}>
        <p className={estilos.frase}>Tú pones la idea. Nosotros, el equipo.</p>
      </div>
    </div>
  );
}
