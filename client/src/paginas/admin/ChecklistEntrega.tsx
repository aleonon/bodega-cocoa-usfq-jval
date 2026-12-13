// Checklist de entrega (CA-10.1, CA-10.2) y de devolución (CA-10.4) dentro de la tarjeta de
// la solicitud. Una fila por producto y cantidad; «Confirmar» queda deshabilitado hasta que
// todo esté marcado. La base vuelve a exigir el checklist completo (deliver_request,
// return_request): esto es solo la ayuda en pantalla.
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { ItemMarcado, SolicitudAdmin } from '../../api/solicitudes';
import { Boton } from '../../componentes/Boton/Boton';
import formulario from '../../componentes/carrito/Carrito.module.css';
import estilos from './ChecklistEntrega.module.css';

export type ModoChecklist = 'entregar' | 'recibir';

type Props = {
  solicitud: Pick<SolicitudAdmin, 'id' | 'items'>;
  modo: ModoChecklist;
  /** Esta tarjeta tiene una acción en curso. */
  ocupada: boolean;
  /** Hay una acción en curso en cualquier tarjeta. */
  bloqueada: boolean;
  /** Los ítems marcados con su cantidad: la base comprueba que sigan siendo los de la solicitud. */
  onConfirmar: (marcados: ItemMarcado[]) => void;
  onCancelar: () => void;
};

const unidades = (n: number) => `${n} ${n === 1 ? 'unidad' : 'unidades'}`;

const TEXTOS = {
  entregar: {
    titulo: (id: number) => `Entregar la solicitud #${id}`,
    ayuda: 'Marca cada equipo a medida que lo entregas. Al confirmar, la solicitud pasa a «En préstamo» y se descarga el comprobante en PDF.',
    confirmar: 'Confirmar entrega',
    cargando: 'Entregando…',
  },
  recibir: {
    titulo: (id: number) => `Registrar la devolución de la solicitud #${id}`,
    ayuda: 'Marca cada equipo a medida que lo recibes. Al confirmar, la solicitud pasa a «Devuelta» y sus unidades quedan libres para otras solicitudes.',
    confirmar: 'Confirmar devolución',
    cargando: 'Registrando…',
  },
} as const;

export function ChecklistEntrega({ solicitud: s, modo, ocupada, bloqueada, onConfirmar, onCancelar }: Props) {
  const id = useId();
  const textos = TEXTOS[modo];
  const [marcados, setMarcados] = useState<ReadonlySet<number>>(() => new Set());
  const titulo = useRef<HTMLParagraphElement>(null);
  const botonConfirmar = useRef<HTMLButtonElement>(null);
  const enfocarConfirmar = useRef(false);

  // Al abrir, el foco va al título del checklist.
  useEffect(() => { titulo.current?.focus(); }, []);

  const total = s.items.length;
  const hechos = s.items.filter((i) => marcados.has(i.productoId)).length;
  const completo = total > 0 && hechos === total;

  // «Marcar todo» se desactiva al marcar todo: el foco pasa a «Confirmar» en vez de perderse.
  useEffect(() => {
    if (completo && enfocarConfirmar.current) botonConfirmar.current?.focus();
    enfocarConfirmar.current = false;
  }, [completo]);

  const alternar = (productoId: number, marcado: boolean) => setMarcados((m) => {
    const nuevo = new Set(m);
    if (marcado) nuevo.add(productoId); else nuevo.delete(productoId);
    return nuevo;
  });

  function confirmar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!completo || bloqueada) return;
    titulo.current?.focus(); // el botón se desactiva mientras corre: el foco no se pierde
    onConfirmar(s.items.map((i) => ({ productoId: i.productoId, cantidad: i.cantidad })));
  }
  const conEscape = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !ocupada) { e.preventDefault(); onCancelar(); }
  };

  return (
    <form className={formulario.panel} onSubmit={confirmar} onKeyDown={conEscape} noValidate
      aria-labelledby={`${id}-titulo`}>
      <p id={`${id}-titulo`} ref={titulo} tabIndex={-1} className={formulario.subtitulo}>{textos.titulo(s.id)}</p>
      <p className={formulario.ayuda}>{textos.ayuda}</p>

      <fieldset className={formulario.grupo} disabled={ocupada}>
        <legend className={formulario.leyenda}>Equipos de la solicitud</legend>
        <ul className={estilos.lista}>
          {s.items.map((i) => (
            <li key={i.productoId}>
              <label className={estilos.fila}>
                <input type="checkbox" className={estilos.casilla} checked={marcados.has(i.productoId)}
                  onChange={(e) => alternar(i.productoId, e.target.checked)} />
                <span className={estilos.nombre}>{i.nombre}</span>
                <span className={estilos.cantidad}>· {unidades(i.cantidad)}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>

      <p id={`${id}-resumen`} className={estilos.resumen} aria-live="polite">
        {hechos} de {total} marcados{completo ? '' : '. Marca todos los equipos para confirmar.'}
      </p>

      <div className={formulario.acciones}>
        <Boton variante="secundario" disabled={completo || ocupada}
          onClick={() => { enfocarConfirmar.current = true; setMarcados(new Set(s.items.map((i) => i.productoId))); }}>
          Marcar todo
        </Boton>
        <Boton ref={botonConfirmar} type="submit" cargando={ocupada} textoCargando={textos.cargando}
          disabled={!completo || (bloqueada && !ocupada)} aria-describedby={`${id}-resumen`}>
          {textos.confirmar}
        </Boton>
        <Boton variante="secundario" disabled={ocupada} onClick={onCancelar}>Cancelar</Boton>
      </div>
    </form>
  );
}
