import type { ItemCarrito } from '../../api/carrito';
import { useAgregarAlCarrito } from '../../estado/useAgregarAlCarrito';
import { Boton } from '../Boton/Boton';

/** «Agregar a mi solicitud». El resultado se muestra en el aviso global (Avisos). */
export function BotonAgregar({ item, nombre }: { item: ItemCarrito; nombre: string }) {
  const { agregar, cargando } = useAgregarAlCarrito();
  return (
      <Boton
        onClick={() => void agregar(item)}
        cargando={cargando}
        textoCargando="Agregando…"
        aria-label={cargando ? `Agregando a mi solicitud: ${nombre}` : `Agregar a mi solicitud: ${nombre}`}
      >
        Agregar a mi solicitud
      </Boton>
  );
}
