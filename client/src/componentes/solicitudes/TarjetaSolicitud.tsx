import type { Solicitud } from '../../api/solicitudes';
import { fechaHora, fechaHoraEnvio } from '../../utils/fechas';
import { Insignia } from '../Insignia/Insignia';
import { ESTADOS, type EstadoInsignia } from '../Insignia/estados';
import estilos from './Solicitudes.module.css';

const esEstado = (e: string): e is EstadoInsignia => e in ESTADOS;
const unidades = (n: number) => `${n} ${n === 1 ? 'unidad' : 'unidades'}`;

/** Una solicitud propia: estado, ventana, ítems y, si la rechazaron, el motivo. */
export function TarjetaSolicitud({ solicitud: s }: { solicitud: Solicitud }) {
  const idTitulo = `solicitud-${s.id}`;
  return (
    <li>
      <article className={estilos.tarjeta} aria-labelledby={idTitulo}>
        <div className={estilos.cabecera}>
          <h2 id={idTitulo} className={estilos.titulo}>Solicitud #{s.id}</h2>
          {esEstado(s.estado) ? <Insignia estado={s.estado} /> : <span>{s.estado}</span>}
        </div>
        <p className={estilos.ventana}>
          <span>Retiro: {fechaHora(s.inicio)}</span>
          <span>Devolución: {fechaHora(s.fin)}</span>
        </p>
        <ul className={estilos.items} aria-label={`Equipos de la solicitud #${s.id}`}>
          {s.items.map((i) => <li key={i.productoId}>{i.nombre} · {unidades(i.cantidad)}</li>)}
        </ul>
        {s.proposito && <p><span className={estilos.etiqueta}>Propósito:</span> {s.proposito}</p>}
        {s.estado === 'rechazada' && s.motivoRechazo && (
          <p className={estilos.motivo}><span className={estilos.etiqueta}>Motivo del rechazo:</span> {s.motivoRechazo}</p>
        )}
        <p className={estilos.enviada}>
          Enviada el <time dateTime={s.creadaEn}>{fechaHoraEnvio(s.creadaEn)}</time>
        </p>
      </article>
    </li>
  );
}
