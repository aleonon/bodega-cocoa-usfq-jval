/* eslint-disable react-refresh/only-export-components -- el proveedor y useCarrito() van juntos, como en Sesion.tsx */
// Contador del carrito para la barra (CA-7.1). Se alimenta SOLO de api/carrito.ts:
// - al entrar, cuenta las unidades con contarCarrito() (lectura sin efectos: no le
//   roba a /carrito el aviso «Tu carrito venció», que get_cart da una sola vez);
// - después escucha «el carrito cambió», que api/carrito.ts avisa tras cada operación
//   exitosa (también las de useAgregarAlCarrito, sin tocarlo);
// - a la hora de vencimiento (60 min) el contador vuelve a 0 sin preguntar a la base.
// Solo cuenta con la cuenta habilitada; sin sesión o con otra cuenta, el contador es 0.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { contarCarrito, escucharCambiosCarrito, type ResumenCarrito } from '../api/carrito';
import { useSesion } from './Sesion';

export type EstadoCarrito = {
  /** Suma de las cantidades de las líneas del carrito (un kit ×2 cuenta 2). */
  contador: number;
  /** Vuelve a contar el carrito. No lanza: si falla, conserva lo último que se supo. */
  refrescar: () => Promise<void>;
};

const Contexto = createContext<EstadoCarrito | null>(null);

/** Lo último que se supo del carrito y de quién es. */
type Conocido = { dueno: string; resumen: ResumenCarrito | null };

export function ProveedorCarrito({ children }: { children: ReactNode }) {
  const { usuario, puedeSolicitar } = useSesion();
  const idUsuario = usuario?.id ?? null;
  const activo = puedeSolicitar && idUsuario !== null;
  const [conocido, setConocido] = useState<Conocido | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());

  // El dueño vigente: un aviso que llega con otra sesión no se atribuye a nadie.
  const dueno = useRef<string | null>(null);
  useEffect(() => { dueno.current = activo ? idUsuario : null; }, [activo, idUsuario]);

  // Cada novedad sube la versión: una cuenta lenta que llega después de un cambio
  // más nuevo (por ejemplo, agregar mientras se contaba) no lo pisa.
  const version = useRef(0);

  useEffect(() => escucharCambiosCarrito((carrito) => {
    const id = dueno.current;
    if (!id) return;
    version.current += 1;
    setAhora(Date.now());
    setConocido({
      dueno: id,
      resumen: carrito ? { unidades: carrito.lineas.reduce((t, l) => t + l.cantidad, 0), venceEn: carrito.venceEn } : null,
    });
  }), []);

  const refrescar = useCallback((): Promise<void> => {
    if (!activo || !idUsuario) return Promise.resolve();
    const mia = ++version.current;
    return contarCarrito(idUsuario).then(
      (resumen) => {
        if (mia !== version.current || dueno.current !== idUsuario) return;
        setAhora(Date.now());
        setConocido({ dueno: idUsuario, resumen });
      },
      () => { /* sin red o sin permiso: se conserva lo último conocido */ },
    );
  }, [activo, idUsuario]);

  // Al entrar (o al habilitarse la cuenta, o al cambiar de persona) se cuenta el carrito.
  useEffect(() => { void refrescar(); }, [refrescar]);

  const resumen = activo && conocido?.dueno === idUsuario ? conocido.resumen : null;
  const msVence = resumen ? Date.parse(resumen.venceEn) : Number.NaN;
  const vigente = resumen !== null && !Number.isNaN(msVence) && msVence > ahora;

  // Vencimiento: al llegar la hora se vuelve a pintar y el contador queda en 0.
  // /carrito, al abrirse, pide el carrito y muestra «Tu carrito venció».
  useEffect(() => {
    if (!vigente) return;
    // setTimeout admite hasta ~24,8 días; el carrito vive 60 min.
    const t = setTimeout(() => setAhora(Date.now()), Math.min(msVence - Date.now() + 50, 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [vigente, msVence]);

  const contador = vigente ? resumen.unidades : 0;
  const valor = useMemo<EstadoCarrito>(() => ({ contador, refrescar }), [contador, refrescar]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

const SIN_CARRITO: EstadoCarrito = { contador: 0, refrescar: async () => {} };

/** Contador del carrito. Fuera de un ProveedorCarrito vale 0. */
export function useCarrito(): EstadoCarrito {
  return useContext(Contexto) ?? SIN_CARRITO;
}

/** «99+» desde 100; vacío con 0. */
export function textoContador(n: number): string {
  if (n <= 0) return '';
  return n > 99 ? '99+' : String(n);
}

/** «1 equipo», «3 equipos». */
export const equipos = (n: number) => `${n} ${n === 1 ? 'equipo' : 'equipos'}`;
