import type { ItemCarrito } from '../../api/carrito';
import { useAgregarAlCarrito } from '../../estado/useAgregarAlCarrito';
import { Boton } from '../Boton/Boton';
import estilos from './Catalogo.module.css';

/**
 * «Agregar a mi solicitud» con su mensaje visible junto al botón. El anuncio para
 * lectores de pantalla sale de la región viva única (Anunciador), no de aquí.
 */
export function BotonAgregar({ item, nombre }: { item: ItemCarrito; nombre: string }) {
  const { agregar, cargando, mensaje } = useAgregarAlCarrito();
  return (
    <>
      <Boton
        onClick={() => void agregar(item)}
        cargando={cargando}
        textoCargando="Agregando…"
        aria-label={cargando ? `Agregando a mi solicitud: ${nombre}` : `Agregar a mi solicitud: ${nombre}`}
      >
        Agregar a mi solicitud
      </Boton>
      {mensaje && <p className={estilos.aviso}>{mensaje}</p>}
    </>
  );
}
