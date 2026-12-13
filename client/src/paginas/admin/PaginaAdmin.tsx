// /admin (CA-1.5, CA-1.6, CA-4.1, CA-11.1): pestañas «Cuentas», «Solicitudes» y «Kits».
// La ruta ya está protegida por <SoloAdmin>; la seguridad real la imponen RLS y las RPC.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { contarPendientes } from '../../api/cuentasAdmin';
import { useTituloDocumento } from '../useTituloDocumento';
import estilos from './Admin.module.css';
import { PestanaCuentas } from './PestanaCuentas';
import { PestanaKits } from './PestanaKits';
import { PestanaSolicitudes } from './PestanaSolicitudes';

type Pestana = 'cuentas' | 'solicitudes' | 'kits';
const PESTANAS: Pestana[] = ['cuentas', 'solicitudes', 'kits'];
const esPestana = (v: string | null): v is Pestana => (PESTANAS as (string | null)[]).includes(v);

export function PaginaAdmin() {
  useTituloDocumento('Panel de administración');
  const [parametros, setParametros] = useSearchParams();
  const crudo = parametros.get('pestana');
  const activa: Pestana = esPestana(crudo) ? crudo : 'cuentas';
  const [pendientes, setPendientes] = useState<number | null>(null);
  const botones = useRef<Record<Pestana, HTMLButtonElement | null>>({ cuentas: null, solicitudes: null, kits: null });

  // Contador de «Cuentas (n)». Si falla, la etiqueta queda solo como «Cuentas».
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let vigente = true;
    contarPendientes().then(
      (n) => { if (vigente) setPendientes(n); },
      () => { if (vigente) setPendientes(null); },
    );
    return () => { vigente = false; };
  }, [version]);
  const recontar = useCallback(() => setVersion((v) => v + 1), []);

  function elegir(p: Pestana, enfocar = false) {
    // replace: cambiar de pestaña no llena el historial, pero la URL sobrevive a una recarga.
    setParametros((anteriores) => {
      const nuevos = new URLSearchParams(anteriores);
      nuevos.set('pestana', p);
      return nuevos;
    }, { replace: true });
    if (enfocar) botones.current[p]?.focus();
  }

  // Teclado del patrón WAI-ARIA «Tabs»: flechas, Inicio y Fin (activación automática).
  function alPulsarTecla(evento: KeyboardEvent<HTMLButtonElement>) {
    const i = PESTANAS.indexOf(activa);
    const destino =
      evento.key === 'ArrowRight' ? PESTANAS[(i + 1) % PESTANAS.length]
      : evento.key === 'ArrowLeft' ? PESTANAS[(i - 1 + PESTANAS.length) % PESTANAS.length]
      : evento.key === 'Home' ? PESTANAS[0]
      : evento.key === 'End' ? PESTANAS[PESTANAS.length - 1]
      : undefined;
    if (!destino) return;
    evento.preventDefault();
    elegir(destino, true);
  }

  const etiqueta = (p: Pestana) =>
    p === 'cuentas' ? (pendientes ? `Cuentas (${pendientes})` : 'Cuentas') : p === 'solicitudes' ? 'Solicitudes' : 'Kits';

  return (
    <div className={estilos.pagina}>
      <h1 className={estilos.titulo}>Panel de administración</h1>
      <div role="tablist" aria-label="Secciones de administración" className={estilos.pestanas}>
        {PESTANAS.map((p) => (
          <button
            key={p}
            ref={(b) => { botones.current[p] = b; }}
            type="button"
            role="tab"
            id={`pestana-${p}`}
            aria-selected={activa === p}
            aria-controls={activa === p ? `panel-${p}` : undefined}
            tabIndex={activa === p ? 0 : -1}
            className={estilos.pestana}
            onClick={() => elegir(p)}
            onKeyDown={alPulsarTecla}
          >
            {etiqueta(p)}
          </button>
        ))}
      </div>
      {/* Sin tabIndex: el panel empieza con chips y botones enfocables (patrón APG). */}
      <div role="tabpanel" id={`panel-${activa}`} aria-labelledby={`pestana-${activa}`}>
        {activa === 'cuentas' && <PestanaCuentas alCambiar={recontar} />}
        {activa === 'solicitudes' && <PestanaSolicitudes />}
        {activa === 'kits' && <PestanaKits />}
      </div>
    </div>
  );
}
