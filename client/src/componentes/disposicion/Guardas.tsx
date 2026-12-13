// Guardas de ruta: SOLO comodidad de navegación. La seguridad real la imponen
// RLS y las funciones de la base (AGENTS.md).
import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAviso } from '../../estado/avisos';
import { useSesion } from '../../estado/Sesion';
import { Esqueleto } from '../Esqueleto/Esqueleto';
import { MensajeError } from '../MensajeError/MensajeError';

/** Pide sesión: sin ella, lleva a /entrar y vuelve aquí después. */
export function RequiereSesion({ children }: { children: ReactNode }) {
  const { usuario, cargando } = useSesion();
  const ubicacion = useLocation();
  if (cargando) return <Esqueleto etiqueta="Comprobando tu sesión…" />;
  if (!usuario) {
    const volver = encodeURIComponent(`${ubicacion.pathname}${ubicacion.search}`);
    return <Navigate to={`/entrar?volver=${volver}`} replace />;
  }
  return <>{children}</>;
}

/**
 * Solo administradores habilitados (según su perfil en la base). El resto va a / con aviso.
 * Va dentro de RequiereSesion (rutas.tsx): sin sesión, la persona pasa antes por
 * /entrar?volver=… y vuelve a la misma pestaña (CA-12.5).
 * Si no se pudo leer el perfil (red), NO se afirma que la persona no sea del personal:
 * se muestra el error con «Reintentar».
 */
export function SoloAdmin({ children }: { children: ReactNode }) {
  const { esAdmin, cargando, errorPerfil, recargarPerfil } = useSesion();
  const [reintentando, setReintentando] = useState(false);
  if (cargando) return <Esqueleto etiqueta="Comprobando tu sesión…" />;
  if (errorPerfil) {
    return <MensajeError mensaje="No pudimos comprobar tu cuenta. Revisa tu conexión e inténtalo de nuevo."
      reintentando={reintentando}
      onReintentar={async () => { setReintentando(true); try { await recargarPerfil(); } finally { setReintentando(false); } }} />;
  }
  if (!esAdmin) return <RedirigirConAviso texto="Esa sección es solo para el personal de COCOA." />;
  return <>{children}</>;
}

function RedirigirConAviso({ texto }: { texto: string }) {
  const aviso = useAviso();
  useEffect(() => { aviso({ texto }); }, [aviso, texto]);
  return <Navigate to="/" replace />;
}
