// Puente entre los botones «Agregar a mi solicitud» y la API del carrito (CA-1.4).
// - Sin sesión: aviso con «Iniciar sesión» que vuelve a esta misma página.
// - Perfil que no se pudo leer: aviso con «Reintentar» (no «cargando» para siempre).
// - Cuenta no habilitada: aviso, sin llamar a nada (pendiente con «Actualizar estado»).
// - Cuenta habilitada: llama a agregarAlCarrito() y muestra su resultado.
// La seguridad real la impone la base (add_to_cart exige cuenta habilitada).
import { useCallback, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { agregarAlCarrito, type ItemCarrito } from '../api/carrito';
import { useAviso } from './avisos';
import { useSesion } from './Sesion';

export const AVISO_SIN_SESION = 'Inicia sesión para agregar equipos a tu solicitud.';
export const AVISO_PENDIENTE = 'Tu cuenta está en revisión; podrás solicitar cuando COCOA la habilite.';
/** Texto que devuelve api/carrito.ts cuando la base no reconoce la sesión. */
const MENSAJE_SESION_CARRITO = 'Necesitas iniciar sesión.';

export function useAgregarAlCarrito() {
  const { usuario, perfil, puedeSolicitar, cargando: cargandoSesion, errorPerfil, recargarPerfil, salir } = useSesion();
  const navegar = useNavigate();
  const aviso = useAviso();
  const ubicacion = useLocation();
  const [cargando, setCargando] = useState(false);

  const agregar = useCallback(async (item: ItemCarrito) => {
    if (cargandoSesion) {
      aviso({ texto: 'Estamos cargando tu cuenta. Inténtalo en un momento.' });
      return;
    }
    const volver = `${ubicacion.pathname}${ubicacion.search}`;
    const avisoSinSesion = () => aviso({
      texto: AVISO_SIN_SESION,
      accion: { texto: 'Iniciar sesión', a: `/entrar?volver=${encodeURIComponent(volver)}` },
    });
    if (!usuario) {
      avisoSinSesion();
      return;
    }
    // Relee el perfil y cuenta el resultado (el aviso se cierra al pulsar el botón).
    const actualizar = async () => {
      const r = await recargarPerfil();
      if (!r.ok) aviso({ texto: 'No pudimos actualizar el estado de tu cuenta. Inténtalo de nuevo.' });
      else if (r.perfil?.estado === 'habilitado') aviso({ texto: 'Tu cuenta ya está habilitada. Ya puedes agregar equipos.' });
      else if (r.perfil?.estado === 'pendiente') aviso({ texto: 'Tu cuenta sigue en revisión.' });
    };
    if (!puedeSolicitar) {
      if (errorPerfil) {
        aviso({ texto: 'No pudimos cargar tu cuenta.', accion: { texto: 'Reintentar', alPulsar: () => void actualizar() } });
      } else if (!perfil) {
        aviso({ texto: 'No encontramos los datos de tu cuenta.', accion: { texto: 'Ver mi cuenta', a: '/mi-cuenta' } });
      } else if (perfil.estado === 'pendiente') {
        aviso({ texto: AVISO_PENDIENTE, accion: { texto: 'Actualizar estado', alPulsar: () => void actualizar() } });
      }
      else if (perfil.estado === 'sin_verificar') aviso({ texto: 'Verifica tu correo para continuar.' });
      else aviso({ texto: 'Tu cuenta no está habilitada para solicitar equipos.', accion: { texto: 'Ver mi cuenta', a: '/mi-cuenta' } });
      return;
    }
    setCargando(true);
    try {
      const resultado = await agregarAlCarrito(item);
      // api/carrito.ts (línea ~64, no se edita aquí) convierte «permission denied» / JWT
      // vencido en «Necesitas iniciar sesión.»: se muestra el mismo aviso con «Iniciar sesión».
      // La sesión que tiene el navegador ya no vale: se cierra aquí antes de ir a /entrar
      // (si no, /entrar vería la sesión vieja y devolvería a la persona sin dejarla entrar).
      if (!resultado.ok && resultado.mensaje === MENSAJE_SESION_CARRITO) {
        aviso({
          texto: AVISO_SIN_SESION,
          accion: {
            texto: 'Iniciar sesión',
            alPulsar: () => {
              void salir().catch(() => undefined).finally(() => navegar(`/entrar?volver=${encodeURIComponent(volver)}`));
            },
          },
        });
      }
      else aviso({ texto: resultado.ok ? 'Agregado a tu solicitud.' : resultado.mensaje });
    } catch {
      aviso({ texto: 'No pudimos agregarlo. Inténtalo de nuevo.' });
    } finally {
      setCargando(false);
    }
  }, [usuario, perfil, puedeSolicitar, cargandoSesion, errorPerfil, recargarPerfil, salir, navegar, aviso, ubicacion.pathname, ubicacion.search]);

  return { agregar, cargando };
}
