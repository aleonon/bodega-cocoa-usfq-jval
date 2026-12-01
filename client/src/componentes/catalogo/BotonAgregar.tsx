import type { ItemCarrito } from '../../api/carrito';
import { useAgregarAlCarrito } from '../../estado/useAgregarAlCarrito';
import { Boton } from '../Boton/Boton';
import estilos from './Catalogo.module.css';

/** «Agregar a mi solicitud» con su mensaje de resultado (anunciado a lectores). */
export function BotonAgregar({ item, nombre }: { item: ItemCarrito; nombre: string }) {
  const { agregar, cargando, mensaje } = useAgregarAlCarrito();
  return (
    <>
      <Boton
        onClick={() => void agregar(item)}
        cargando={cargando}
        textoCargando="Agregando…"
        aria-label={`Agregar a mi solicitud: ${nombre}`}
      >
        Agregar a mi solicitud
      </Boton>
      <p className={estilos.aviso} role="status">{mensaje}</p>
    </>
  );
}
