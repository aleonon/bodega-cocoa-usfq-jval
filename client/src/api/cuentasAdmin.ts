// Cuentas para el panel del administrador (CA-1.5, CA-1.6, CA-1.7).
// Lee `profiles` (la política «administrador: leer perfiles» le da todas las filas;
// a cualquier otra persona, solo la suya) y cambia el estado SOLO con las RPC
// approve_account / reject_account, que validan el rol dentro de la base.
import { supabase } from './supabase';

export type EstadoCuentaAdmin = 'pendiente' | 'habilitado' | 'rechazado';
export type TipoCuenta = 'estudiante' | 'docente_personal' | 'administrador';

export type CuentaAdmin = {
  id: string;
  correo: string;
  nombre: string | null;
  tipo: TipoCuenta;
  estado: EstadoCuentaAdmin;
  motivoRechazo: string | null;
  registradaEn: string;
};

/** Error con un mensaje apto para mostrar a la persona (sin detalles técnicos). */
export class ErrorCuentasAdmin extends Error {
  readonly paraLaPersona = true;
}

export const MENSAJE_SIN_PERMISO = 'No tienes permiso para esta acción.';
export const MENSAJE_YA_REVISADA = 'Esta cuenta ya fue revisada. Actualizamos la lista.';
const MENSAJE_LISTA = 'No pudimos cargar las cuentas. Revisa tu conexión e inténtalo de nuevo.';
const MENSAJE_ACCION = 'No pudimos completar esta acción. Revisa tu conexión e inténtalo de nuevo.';
// Mensajes propios de 03_cuentas.sql que sí se muestran tal cual.
const PROPIA_CUENTA = 'No puedes cambiar el estado de tu propia cuenta.';
const SIN_SESION = 'Necesitas iniciar sesión.';
const CODIGOS_PROPIOS = new Set(['22023', 'P0002']);

const COLUMNAS = 'id, email, full_name, user_type, status, rejection_reason, created_at';

type Fila = {
  id: string; email: string; full_name: string | null; user_type: TipoCuenta;
  status: EstadoCuentaAdmin; rejection_reason: string | null; created_at: string;
};
type ErrorBase = { message?: string; code?: string };

function registrar(error: unknown) {
  if (import.meta.env.DEV) console.error(error);
}

function traducir(error: ErrorBase, porDefecto: string): ErrorCuentasAdmin {
  registrar(error);
  const mensaje = error.message ?? '';
  if (mensaje.startsWith(PROPIA_CUENTA)) return new ErrorCuentasAdmin(PROPIA_CUENTA);
  if (mensaje.startsWith(SIN_SESION)) return new ErrorCuentasAdmin('Tu sesión venció. Vuelve a entrar.');
  // «La cuenta está «habilitado» y no puede pasar a…»: otro administrador ya la revisó.
  if (error.code === '22023' && mensaje.startsWith('La cuenta está')) return new ErrorCuentasAdmin(MENSAJE_YA_REVISADA);
  if (error.code === '42501' || /permission denied|Solo un administrador/i.test(mensaje)) {
    return new ErrorCuentasAdmin(MENSAJE_SIN_PERMISO);
  }
  // Postgres también usa 22023 con textos propios en inglés: esos no se muestran.
  if (error.code && CODIGOS_PROPIOS.has(error.code) && mensaje && !/invalid input|violates/i.test(mensaje)) {
    return new ErrorCuentasAdmin(mensaje);
  }
  return new ErrorCuentasAdmin(porDefecto);
}

/** Cuentas en un estado, de la más antigua a la más reciente (cola por orden de registro). */
export async function listarCuentas(estado: EstadoCuentaAdmin): Promise<CuentaAdmin[]> {
  let respuesta: { data: Fila[] | null; error: ErrorBase | null };
  try {
    respuesta = await supabase.from('profiles').select(COLUMNAS).eq('status', estado)
      .order('created_at', { ascending: true });
  } catch (e) {
    registrar(e);
    throw new ErrorCuentasAdmin(MENSAJE_LISTA);
  }
  if (respuesta.error) throw traducir(respuesta.error, MENSAJE_LISTA);
  return (respuesta.data ?? []).map((f) => ({
    id: f.id,
    correo: f.email,
    nombre: f.full_name,
    tipo: f.user_type,
    estado: f.status,
    motivoRechazo: f.rejection_reason,
    registradaEn: f.created_at,
  }));
}

/** Cuántas cuentas esperan revisión (para la etiqueta «Cuentas (n)»). */
export async function contarPendientes(): Promise<number> {
  let respuesta: { count: number | null; error: ErrorBase | null };
  try {
    respuesta = await supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('status', 'pendiente');
  } catch (e) {
    registrar(e);
    throw new ErrorCuentasAdmin(MENSAJE_LISTA);
  }
  if (respuesta.error) throw traducir(respuesta.error, MENSAJE_LISTA);
  return respuesta.count ?? 0;
}

async function llamar(funcion: string, parametros: Record<string, unknown>): Promise<void> {
  let respuesta: { error: ErrorBase | null };
  try {
    respuesta = await supabase.rpc(funcion, parametros);
  } catch (e) {
    registrar(e);
    throw new ErrorCuentasAdmin(MENSAJE_ACCION);
  }
  if (respuesta.error) throw traducir(respuesta.error, MENSAJE_ACCION);
}

/** pendiente → habilitado (CA-1.5). */
export function aprobarCuenta(id: string): Promise<void> {
  return llamar('approve_account', { p_id: id });
}

/** pendiente → rechazado con motivo de 5 a 500 caracteres (CA-1.6). La base lo vuelve a validar. */
export function rechazarCuenta(id: string, motivo: string): Promise<void> {
  return llamar('reject_account', { p_id: id, p_reason: motivo.trim() });
}

// ---------------------------------------------------------------------
// «Crear cuenta» por preautorización (CA-8.1, 07_cuentas_admin.sql). Sin
// service_role: el administrador preautoriza el correo y la cuenta nace habilitada
// cuando la persona entra por primera vez con su código.
// ---------------------------------------------------------------------

export type Preautorizada = { correo: string; nombre: string; creadaEn: string };
export type ResultadoCrearCuenta = 'preautorizada' | 'habilitada';

/** Correos preautorizados que todavía esperan su primer ingreso (ni usados ni revocados). */
export async function listarPreautorizadas(): Promise<Preautorizada[]> {
  let respuesta: { data: { email: string; full_name: string; created_at: string }[] | null; error: ErrorBase | null };
  try {
    respuesta = await supabase.from('preauthorized_emails').select('email, full_name, created_at')
      .is('used_at', null).is('revoked_at', null).order('created_at', { ascending: true });
  } catch (e) {
    registrar(e);
    throw new ErrorCuentasAdmin(MENSAJE_LISTA);
  }
  if (respuesta.error) throw traducir(respuesta.error, MENSAJE_LISTA);
  return (respuesta.data ?? []).map((f) => ({ correo: f.email, nombre: f.full_name, creadaEn: f.created_at }));
}

/**
 * Crea la cuenta (preautoriza el correo). Devuelve «habilitada» si la persona ya
 * tenía una cuenta pendiente (queda habilitada al instante) o «preautorizada».
 */
export async function crearCuenta(correo: string, nombre: string): Promise<ResultadoCrearCuenta> {
  let respuesta: { data: { resultado?: string } | null; error: ErrorBase | null };
  try {
    respuesta = await supabase.rpc('admin_crear_cuenta', { p_email: correo.trim(), p_nombre: nombre.trim() });
  } catch (e) {
    registrar(e);
    throw new ErrorCuentasAdmin(MENSAJE_ACCION);
  }
  if (respuesta.error) throw traducir(respuesta.error, MENSAJE_ACCION);
  return respuesta.data?.resultado === 'habilitada' ? 'habilitada' : 'preautorizada';
}

/** Revoca una preautorización que todavía espera su primer ingreso. */
export function revocarPreautorizacion(correo: string): Promise<void> {
  return llamar('admin_revocar_preautorizacion', { p_email: correo });
}
