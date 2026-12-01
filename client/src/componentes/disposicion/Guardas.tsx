// Guardas de ruta: SOLO comodidad de navegación. La seguridad real la imponen
// RLS y las funciones de la base (AGENTS.md).
import { useEffect, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAviso } from '../../estado/avisos';
import { useSesion } from '../../estado/Sesion';
import { Esqueleto } from '../Esqueleto/Esqueleto';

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

/** Solo administradores habilitados (según su perfil en la base). El resto va a / con aviso. */
export function SoloAdmin({ children }: { children: ReactNode }) {
  const { esAdmin, cargando } = useSesion();
  if (cargando) return <Esqueleto etiqueta="Comprobando tu sesión…" />;
  if (!esAdmin) return <RedirigirConAviso texto="Esa sección es solo para el personal de COCOA." />;
  return <>{children}</>;
}

function RedirigirConAviso({ texto }: { texto: string }) {
  const aviso = useAviso();
  useEffect(() => { aviso({ texto }); }, [aviso, texto]);
  return <Navigate to="/" replace />;
}
