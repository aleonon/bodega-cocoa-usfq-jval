import { Link } from 'react-router-dom';
import type { Perfil } from '../../api/cuenta';
import { clasesBoton } from '../Boton/clasesBoton';
import { useState } from 'react';
import { Boton } from '../Boton/Boton';
import estilos from './Cuenta.module.css';

export const TEXTO_PENDIENTE = 'Tu solicitud fue enviada a COCOA. Te avisaremos cuando tu cuenta esté habilitada.';

type Props = {
  perfil: Perfil;
  /** Vuelve a leer el perfil: muestra «Actualizar estado» en una cuenta pendiente. */
  alActualizar?: () => Promise<{ ok: boolean } | void> | void;
};

/** Explica el estado de la cuenta (CA-1.2). El estado viene de la base, no del navegador. */
export function EstadoCuenta({ perfil, alActualizar }: Props) {
  switch (perfil.estado) {
    case 'pendiente':
      return (
        <section className={`${estilos.panel} ${estilos.advertencia}`} aria-labelledby="titulo-estado">
          <h2 id="titulo-estado" className={estilos.titulo}>Cuenta en revisión</h2>
          <p>{TEXTO_PENDIENTE}</p>
          <div className={estilos.acciones}>
            {alActualizar && <BotonActualizar alActualizar={alActualizar} />}
            <Link className={clasesBoton('secundario')} to="/catalogo">Explorar catálogo</Link>
          </div>
        </section>
      );
    case 'rechazado':
      return (
        <section className={`${estilos.panel} ${estilos.error}`} aria-labelledby="titulo-estado">
          <h2 id="titulo-estado" className={estilos.titulo}>COCOA no aprobó tu cuenta</h2>
          {perfil.motivoRechazo && <p>Motivo: <span className={estilos.motivo}>{perfil.motivoRechazo}</span></p>}
          <p>Si crees que es un error, acércate a la Bodega COCOA para más información.</p>
        </section>
      );
    case 'deshabilitado':
      return (
        <section className={`${estilos.panel} ${estilos.neutro}`} aria-labelledby="titulo-estado">
          <h2 id="titulo-estado" className={estilos.titulo}>Tu cuenta está deshabilitada</h2>
          {perfil.motivoRechazo && <p>Motivo: <span className={estilos.motivo}>{perfil.motivoRechazo}</span></p>}
          <p>Por ahora no puedes solicitar equipos. Acércate a la Bodega COCOA para más información.</p>
        </section>
      );
    case 'sin_verificar':
      return (
        <section className={`${estilos.panel} ${estilos.advertencia}`} aria-labelledby="titulo-estado">
          <h2 id="titulo-estado" className={estilos.titulo}>Falta verificar tu correo</h2>
          <p>Entra de nuevo con el código que te enviamos para verificarlo.</p>
        </section>
      );
    case 'habilitado':
      return (
        <section className={`${estilos.panel} ${estilos.exito}`} aria-labelledby="titulo-estado">
          <h2 id="titulo-estado" className={estilos.titulo}>Cuenta habilitada</h2>
          <p>Ya puedes solicitar equipos de COCOA.</p>
          <div className={estilos.acciones}>
            <Link className={clasesBoton('principal')} to="/catalogo">Ir al catálogo</Link>
            {perfil.tipo === 'administrador' && (
              <Link className={clasesBoton('secundario')} to="/admin">Ir a la administración</Link>
            )}
          </div>
        </section>
      );
  }
}

/**
 * «Actualizar estado»: relee el perfil; mientras espera no se puede volver a pulsar.
 * Si la cuenta cambió, este panel desaparece; si no, dice qué pasó.
 */
function BotonActualizar({ alActualizar }: { alActualizar: () => Promise<{ ok: boolean } | void> | void }) {
  const [cargando, setCargando] = useState(false);
  const [resultado, setResultado] = useState<string | null>(null);
  async function actualizar() {
    setCargando(true);
    setResultado(null);
    try {
      const r = await alActualizar();
      setResultado(r && r.ok === false
        ? 'No pudimos actualizar el estado de tu cuenta. Inténtalo de nuevo.'
        : 'Tu cuenta sigue en revisión.');
    } finally {
      setCargando(false);
    }
  }
  return (
    <>
      <Boton variante="principal" cargando={cargando} textoCargando="Actualizando…" onClick={() => void actualizar()}>
        Actualizar estado
      </Boton>
      <p role="status" className={estilos.ayuda}>{resultado}</p>
    </>
  );
}
