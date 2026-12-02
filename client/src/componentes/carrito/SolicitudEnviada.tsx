import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { fechaHora } from '../../utils/fechas';
import { clasesBoton } from '../Boton/clasesBoton';
import { Insignia } from '../Insignia/Insignia';
import estilos from './Carrito.module.css';

type Props = { id: number; inicio: string | null; fin: string | null };

/** Éxito de CA-3.5: la solicitud quedó «Pendiente de aprobación» (DESIGN.md §6). */
export function SolicitudEnviada({ id, inicio, fin }: Props) {
  const titulo = useRef<HTMLHeadingElement>(null);
  // El foco va al resultado para que se anuncie (el formulario desaparece).
  useEffect(() => { titulo.current?.focus(); }, []);
  return (
    <section className={estilos.exito} aria-labelledby="solicitud-enviada">
      <Insignia estado="pendiente" />
      <h2 id="solicitud-enviada" ref={titulo} tabIndex={-1}>Solicitud enviada. Está pendiente de aprobación.</h2>
      <p>Solicitud <strong>#{id}</strong></p>
      {inicio && fin && (
        <p>
          Retiro: {fechaHora(inicio)}<br />
          Devolución: {fechaHora(fin)}
        </p>
      )}
      <p>Las unidades quedan retenidas mientras COCOA revisa tu solicitud completa. Sigue su estado en Mis solicitudes.</p>
      <div className={estilos.acciones}>
        <Link className={clasesBoton('principal')} to="/mis-solicitudes">Ver mis solicitudes</Link>
        <Link className={clasesBoton('secundario')} to="/catalogo">Explorar catálogo</Link>
      </div>
    </section>
  );
}
