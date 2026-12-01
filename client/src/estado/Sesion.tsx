/* eslint-disable react-refresh/only-export-components -- el encargo pide el proveedor y useSesion() en este archivo */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { escucharSesion, obtenerMiPerfil, obtenerSesion, salir as salirApi, type Perfil, type Usuario } from '../api/cuenta';

export type Sesion = {
  usuario: Usuario | null;
  perfil: Perfil | null;
  /** Solo con cuenta habilitada (dato de la base, no del navegador). */
  puedeSolicitar: boolean;
  esAdmin: boolean;
  /** true mientras se averigua si hay sesión o se carga el perfil. */
  cargando: boolean;
  recargarPerfil: () => Promise<void>;
  /** Devuelve false si la sesión solo se cerró en este navegador (sin respuesta del servidor). */
  salir: () => Promise<boolean>;
};

const ContextoSesion = createContext<Sesion | null>(null);

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [sesionLista, setSesionLista] = useState(false);
  const [perfil, setPerfil] = useState<{ id: string; datos: Perfil | null } | null>(null);

  // Sesión guardada al cargar y cambios posteriores (entrar, salir, otra pestaña).
  useEffect(() => {
    let vigente = true;
    // Si llega un evento (por ejemplo SIGNED_OUT) antes que getSession, manda el evento.
    let llegoEvento = false;
    obtenerSesion().then(
      (u) => { if (vigente && !llegoEvento) { setUsuario(u); setSesionLista(true); } },
      () => { if (vigente && !llegoEvento) setSesionLista(true); },
    );
    const dejarDeEscuchar = escucharSesion((u) => {
      // Callback síncrono: solo actualiza estado. El perfil se carga en otro efecto.
      llegoEvento = true;
      setUsuario((anterior) => (anterior?.id === u?.id ? anterior : u));
      setSesionLista(true);
    });
    return () => { vigente = false; dejarDeEscuchar(); };
  }, []);

  const idUsuario = usuario?.id ?? null;

  // Perfil del usuario actual. `vigente` descarta respuestas de una sesión anterior.
  useEffect(() => {
    if (!idUsuario) return;
    let vigente = true;
    obtenerMiPerfil(idUsuario).then(
      (datos) => { if (vigente) setPerfil({ id: idUsuario, datos }); },
      () => { if (vigente) setPerfil({ id: idUsuario, datos: null }); },
    );
    return () => { vigente = false; };
  }, [idUsuario]);

  const recargarPerfil = useCallback(async () => {
    if (!idUsuario) return;
    try {
      setPerfil({ id: idUsuario, datos: await obtenerMiPerfil(idUsuario) });
    } catch {
      setPerfil({ id: idUsuario, datos: null });
    }
  }, [idUsuario]);

  const salir = useCallback(async () => {
    const completo = await salirApi(); // si falla del todo, lanza y la sesión sigue
    setUsuario(null);
    setPerfil(null);
    return completo;
  }, []);

  const valor = useMemo<Sesion>(() => {
    // El perfil solo vale si corresponde al usuario actual (evita datos de otra sesión).
    const datos = perfil && perfil.id === idUsuario ? perfil.datos : null;
    const cargandoPerfil = idUsuario !== null && perfil?.id !== idUsuario;
    return {
      usuario,
      perfil: datos,
      puedeSolicitar: datos?.estado === 'habilitado',
      esAdmin: datos?.tipo === 'administrador' && datos.estado === 'habilitado',
      cargando: !sesionLista || cargandoPerfil,
      recargarPerfil,
      salir,
    };
  }, [usuario, perfil, idUsuario, sesionLista, recargarPerfil, salir]);

  return <ContextoSesion.Provider value={valor}>{children}</ContextoSesion.Provider>;
}

/** Sesión actual. Fuera de un ProveedorSesion se comporta como «sin sesión». */
export function useSesion(): Sesion {
  return useContext(ContextoSesion) ?? SIN_SESION;
}

const SIN_SESION: Sesion = {
  usuario: null, perfil: null, puedeSolicitar: false, esAdmin: false, cargando: false,
  recargarPerfil: async () => {}, salir: async () => true,
};
