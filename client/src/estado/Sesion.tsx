/* eslint-disable react-refresh/only-export-components -- el encargo pide el proveedor y useSesion() en este archivo */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { escucharSesion, obtenerMiPerfil, obtenerSesion, salir as salirApi, type Perfil, type Usuario } from '../api/cuenta';

export type Sesion = {
  usuario: Usuario | null;
  perfil: Perfil | null;
  /** Solo con cuenta habilitada (dato de la base, no del navegador). */
  puedeSolicitar: boolean;
  esAdmin: boolean;
  /** true mientras se averigua si hay sesión o se carga el perfil. */
  cargando: boolean;
  /** true si hay sesión pero no se pudo leer el perfil (p. ej. sin red). Se arregla con recargarPerfil. */
  errorPerfil: boolean;
  /** Relee el perfil. `ok: false` si falló la lectura; `perfil` es el resultado (o null). */
  recargarPerfil: () => Promise<{ ok: boolean; perfil: Perfil | null }>;
  /** Devuelve false si la sesión solo se cerró en este navegador (sin respuesta del servidor). */
  salir: () => Promise<boolean>;
};

const ContextoSesion = createContext<Sesion | null>(null);

/** Mínimo entre dos relecturas automáticas del perfil al volver a la pestaña. */
export const ESPERA_RELECTURA_MS = 10_000;

type EstadoPerfil = { id: string; datos: Perfil | null; error: boolean };

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [sesionLista, setSesionLista] = useState(false);
  const [perfil, setPerfil] = useState<EstadoPerfil | null>(null);
  const ultimaLectura = useRef(0);
  // Usuario vigente: una respuesta que llega cuando la sesión ya cambió se descarta.
  const usuarioVigente = useRef<string | null>(null);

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
      if (!u) setPerfil(null); // SIGNED_OUT: no queda ningún dato de la sesión anterior
      setSesionLista(true);
    });
    return () => { vigente = false; dejarDeEscuchar(); };
  }, []);

  const idUsuario = usuario?.id ?? null;
  useEffect(() => { usuarioVigente.current = idUsuario; }, [idUsuario]);

  // Perfil del usuario actual. `vigente` descarta respuestas de una sesión anterior.
  useEffect(() => {
    if (!idUsuario) return;
    let vigente = true;
    ultimaLectura.current = Date.now();
    obtenerMiPerfil(idUsuario).then(
      (datos) => { if (vigente) setPerfil({ id: idUsuario, datos, error: false }); },
      () => { if (vigente) setPerfil({ id: idUsuario, datos: null, error: true }); },
    );
    return () => { vigente = false; };
  }, [idUsuario]);

  /**
   * Vuelve a leer el perfil (p. ej. tras «Actualizar estado»). Sin esqueleto: el perfil
   * anterior sigue a la vista hasta que llega el nuevo; si falla y ya había uno, se conserva.
   */
  const recargarPerfil = useCallback(async (): Promise<{ ok: boolean; perfil: Perfil | null }> => {
    const id = idUsuario;
    if (!id) return { ok: false, perfil: null };
    ultimaLectura.current = Date.now();
    try {
      const datos = await obtenerMiPerfil(id);
      if (usuarioVigente.current !== id) return { ok: false, perfil: null }; // otra sesión o SIGNED_OUT
      setPerfil({ id, datos, error: false });
      return { ok: true, perfil: datos };
    } catch {
      if (usuarioVigente.current !== id) return { ok: false, perfil: null };
      // Si ya había un perfil de esta persona, se conserva (una relectura fallida no la deshabilita).
      let anterior: Perfil | null = null;
      setPerfil((p) => {
        if (p && p.id === id && p.datos) { anterior = p.datos; return p; }
        return { id, datos: null, error: true };
      });
      return { ok: false, perfil: anterior };
    }
  }, [idUsuario]);

  // Al volver a la pestaña (p. ej. tras esperar la aprobación), se relee el perfil:
  // una cuenta recién habilitada se nota sin recargar la página. Como mucho cada 10 s.
  useEffect(() => {
    if (!idUsuario) return;
    const alVolver = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - ultimaLectura.current < ESPERA_RELECTURA_MS) return;
      void recargarPerfil();
    };
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener('focus', alVolver);
    return () => {
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener('focus', alVolver);
    };
  }, [idUsuario, recargarPerfil]);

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
      errorPerfil: !cargandoPerfil && idUsuario !== null && !datos && perfil?.error === true,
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
  usuario: null, perfil: null, puedeSolicitar: false, esAdmin: false, cargando: false, errorPerfil: false,
  recargarPerfil: async () => ({ ok: false, perfil: null }), salir: async () => true,
};
