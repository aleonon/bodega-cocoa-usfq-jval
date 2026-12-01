// Puente entre los botones «Agregar a mi solicitud» y la API del carrito (CA-1.4).
// - Sin sesión: aviso con «Iniciar sesión» que vuelve a esta misma página.
// - Cuenta no habilitada: aviso, sin llamar a nada.
// - Cuenta habilitada: llama a agregarAlCarrito() y muestra su resultado.
// La seguridad real la impone la base (add_to_cart exige cuenta habilitada).
import { useCallback, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { agregarAlCarrito, type ItemCarrito } from '../api/carrito';
import { useAviso } from './avisos';
import { useSesion } from './Sesion';

export const AVISO_SIN_SESION = 'Inicia sesión para agregar equipos a tu solicitud.';
export const AVISO_PENDIENTE = 'Tu cuenta está en revisión; podrás solicitar cuando COCOA la habilite.';

export function useAgregarAlCarrito() {
  const { usuario, perfil, puedeSolicitar, cargando: cargandoSesion } = useSesion();
  const aviso = useAviso();
  const ubicacion = useLocation();
  const [cargando, setCargando] = useState(false);

  const agregar = useCallback(async (item: ItemCarrito) => {
    if (cargandoSesion) {
      aviso({ texto: 'Estamos cargando tu cuenta. Inténtalo en un momento.' });
      return;
    }
    if (!usuario) {
      const volver = `${ubicacion.pathname}${ubicacion.search}`;
      aviso({ texto: AVISO_SIN_SESION, accion: { texto: 'Iniciar sesión', a: `/entrar?volver=${encodeURIComponent(volver)}` } });
      return;
    }
    if (!puedeSolicitar) {
      if (!perfil) aviso({ texto: 'Estamos cargando tu cuenta. Inténtalo en un momento.' });
      else if (perfil.estado === 'pendiente') aviso({ texto: AVISO_PENDIENTE });
      else if (perfil.estado === 'sin_verificar') aviso({ texto: 'Verifica tu correo para continuar.' });
      else aviso({ texto: 'Tu cuenta no está habilitada para solicitar equipos.', accion: { texto: 'Ver mi cuenta', a: '/mi-cuenta' } });
      return;
    }
    setCargando(true);
    try {
      const resultado = await agregarAlCarrito(item);
      aviso({ texto: resultado.ok ? 'Agregado a tu solicitud.' : resultado.mensaje });
    } catch {
      aviso({ texto: 'No pudimos agregarlo. Inténtalo de nuevo.' });
    } finally {
      setCargando(false);
    }
  }, [usuario, perfil, puedeSolicitar, cargandoSesion, aviso, ubicacion.pathname, ubicacion.search]);

  return { agregar, cargando };
}
