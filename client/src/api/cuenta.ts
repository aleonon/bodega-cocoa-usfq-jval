// Acceso con código al correo institucional (Supabase Auth) y perfil propio.
// ÚNICO archivo del cliente que habla con Auth y con la tabla `profiles`.
// Los permisos salen SOLO del perfil que devuelve la base (RLS: solo la propia fila),
// nunca de user_metadata ni de lo guardado en el navegador.
import { isAuthApiError, type Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

export type EstadoCuenta = 'sin_verificar' | 'pendiente' | 'habilitado' | 'rechazado' | 'deshabilitado';
export type TipoUsuario = 'estudiante' | 'docente_personal' | 'administrador';

export type Perfil = {
  id: string;
  correo: string;
  nombre: string | null;
  carrera: string | null;
  tipo: TipoUsuario;
  estado: EstadoCuenta;
  motivoRechazo: string | null;
};

export type Usuario = { id: string; correo: string };

/** Error con un mensaje apto para mostrar a la persona (sin detalles técnicos). */
export class ErrorCuenta extends Error {
  readonly paraLaPersona = true;
}

export const MENSAJE_DOMINIO = 'Usa tu correo USFQ (…@estud.usfq.edu.ec o …@usfq.edu.ec).';
const MENSAJE_CODIGO = 'El código no es correcto o ya venció. Revísalo o pide uno nuevo.';
const MENSAJE_LIMITE = 'Ya pediste varios códigos. Espera un momento antes de pedir otro.';
const MENSAJE_ALTA = `No pudimos crear tu cuenta. ${MENSAJE_DOMINIO} Si ya lo usas, inténtalo de nuevo en unos minutos.`;
const MENSAJE_GENERICO = 'No pudimos completar este paso. Revisa tu conexión e inténtalo de nuevo.';
export const MAX_TEXTO_PERFIL = 120;

const DOMINIOS = ['estud.usfq.edu.ec', 'usfq.edu.ec'];

/**
 * Misma regla que el hook de la base: un solo «@», parte local sin «+» y dominio exacto.
 * Es solo un aviso temprano: la base vuelve a comprobarlo.
 */
export function esCorreoUsfq(correo: string): boolean {
  const partes = correo.trim().toLowerCase().split('@');
  return partes.length === 2 && partes[0] !== '' && !partes[0]!.includes('+') && DOMINIOS.includes(partes[1]!);
}

function registrar(error: unknown) {
  if (import.meta.env.DEV) console.error(error);
}

// Traduce errores de Auth a mensajes en español. Se identifican por status/code
// (lo que recomienda la documentación), salvo el texto del hook de dominio, que es nuestro.
function traducirEnvio(error: unknown): ErrorCuenta {
  registrar(error);
  if (isAuthApiError(error)) {
    // El hook de dominio responde 403 con nuestro mensaje. En el envío del código no
    // hay otro 403 esperable, así que cualquier 403 se explica como correo no permitido.
    if (error.message.includes('Usa tu correo USFQ') || error.status === 403) return new ErrorCuenta(MENSAJE_DOMINIO);
    if (error.status === 429 || error.code === 'over_email_send_rate_limit' || error.code === 'over_request_rate_limit') {
      return new ErrorCuenta(MENSAJE_LIMITE);
    }
    // «Database error saving new user» (500 / unexpected_failure): el trigger de la base rechazó el alta.
    if (error.status >= 500 || error.code === 'unexpected_failure') return new ErrorCuenta(MENSAJE_ALTA);
  }
  return new ErrorCuenta(MENSAJE_GENERICO);
}

function traducirVerificacion(error: unknown): ErrorCuenta {
  registrar(error);
  if (isAuthApiError(error)) {
    if (error.status === 429 || error.code === 'over_request_rate_limit') {
      return new ErrorCuenta('Hiciste muchos intentos seguidos. Espera un momento e inténtalo de nuevo.');
    }
    // Código incorrecto o vencido (otp_expired, 401/403…): mensaje genérico que no
    // revela si el correo existe.
    if (error.status < 500) return new ErrorCuenta(MENSAJE_CODIGO);
  }
  return new ErrorCuenta(MENSAJE_GENERICO);
}

/** Paso 1: envía el código de 6 dígitos. Crea la cuenta si es la primera vez. */
export async function enviarCodigo(correo: string): Promise<void> {
  const limpio = correo.trim().toLowerCase();
  if (!esCorreoUsfq(limpio)) throw new ErrorCuenta(MENSAJE_DOMINIO);
  let resultado;
  try {
    resultado = await supabase.auth.signInWithOtp({ email: limpio, options: { shouldCreateUser: true } });
  } catch (e) {
    throw traducirEnvio(e);
  }
  if (resultado.error) throw traducirEnvio(resultado.error);
}

/** Paso 2: verifica el código. Devuelve el usuario con sesión iniciada. */
export async function verificarCodigo(correo: string, codigo: string): Promise<Usuario> {
  const token = codigo.replace(/\s/g, '');
  if (!/^\d{6}$/.test(token)) throw new ErrorCuenta('Escribe los 6 dígitos del código.');
  let resultado;
  try {
    resultado = await supabase.auth.verifyOtp({ email: correo.trim().toLowerCase(), token, type: 'email' });
  } catch (e) {
    throw traducirVerificacion(e);
  }
  const { data, error } = resultado;
  if (error || !data.user) throw traducirVerificacion(error);
  return aUsuario(data.session) ?? { id: data.user.id, correo: data.user.email ?? correo };
}

function aUsuario(sesion: Session | null): Usuario | null {
  return sesion ? { id: sesion.user.id, correo: sesion.user.email ?? '' } : null;
}

/** Sesión guardada (si la hay) al cargar la página. */
export async function obtenerSesion(): Promise<Usuario | null> {
  const { data } = await supabase.auth.getSession();
  return aUsuario(data.session);
}

/**
 * Avisa cada cambio de sesión (entrar, salir, renovar). El callback es SÍNCRONO:
 * la documentación desaconseja callbacks async porque pueden bloquearse.
 */
export function escucharSesion(alCambiar: (usuario: Usuario | null) => void): () => void {
  const { data } = supabase.auth.onAuthStateChange((_evento, sesion) => alCambiar(aUsuario(sesion)));
  return () => data.subscription.unsubscribe();
}

type FilaPerfil = {
  id: string; email: string; full_name: string | null; career: string | null;
  user_type: TipoUsuario; status: EstadoCuenta; rejection_reason: string | null;
};

/** Lee SOLO la propia fila de profiles (RLS lo garantiza; el filtro lo hace explícito). */
export async function obtenerMiPerfil(id: string): Promise<Perfil | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, full_name, career, user_type, status, rejection_reason')
    .eq('id', id)
    .maybeSingle<FilaPerfil>();
  if (error) {
    registrar(error);
    throw new ErrorCuenta('No pudimos cargar tu cuenta. Inténtalo de nuevo.');
  }
  return data
    ? {
        id: data.id, correo: data.email, nombre: data.full_name, carrera: data.career,
        tipo: data.user_type, estado: data.status, motivoRechazo: data.rejection_reason,
      }
    : null;
}

/** Guarda nombre y carrera. SOLO esas dos columnas: nunca status ni user_type. */
export async function guardarNombreCarrera(id: string, nombre: string, carrera: string): Promise<void> {
  const n = nombre.trim();
  const c = carrera.trim();
  if (!n) throw new ErrorCuenta('Escribe tu nombre.');
  if (!c) throw new ErrorCuenta('Escribe tu carrera o área.');
  if (n.length > MAX_TEXTO_PERFIL || c.length > MAX_TEXTO_PERFIL) {
    throw new ErrorCuenta(`Usa como máximo ${MAX_TEXTO_PERFIL} caracteres.`);
  }
  const { error } = await supabase.from('profiles').update({ full_name: n, career: c }).eq('id', id);
  if (error) {
    registrar(error);
    throw new ErrorCuenta('No pudimos guardar tus datos. Inténtalo de nuevo.');
  }
}

/**
 * Cierra la sesión. Si el servidor no responde, la borra igual de ESTE navegador
 * (scope 'local') para que la siguiente persona no quede dentro, y lo avisa.
 * Devuelve false si solo se pudo cerrar localmente.
 */
export async function salir(): Promise<boolean> {
  const { error } = await supabase.auth.signOut();
  if (!error) return true;
  registrar(error);
  const local = await supabase.auth.signOut({ scope: 'local' });
  if (local.error) {
    registrar(local.error);
    throw new ErrorCuenta('No pudimos cerrar tu sesión. Inténtalo de nuevo.');
  }
  return false;
}
