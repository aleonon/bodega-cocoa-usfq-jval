// Solicitudes de la persona con sesión. Lee SOLO la vista my_requests, que filtra por
// auth.uid() y respeta RLS (security_invoker): nunca ve solicitudes de otras personas,
// ni unidades concretas, series o costos.
import { conRotulos } from '../utils/estadosSolicitud';
import { caracteresVisibles } from '../utils/texto';
import { supabase } from './supabase';

export type EstadoSolicitud =
  | 'pendiente' | 'aprobada' | 'en_prestamo' | 'devuelta' | 'rechazada' | 'cancelada' | 'vencida';

export type ItemSolicitud = { productoId: number; nombre: string; cantidad: number };

export type Solicitud = {
  id: number;
  estado: EstadoSolicitud;
  inicio: string;
  fin: string;
  proposito: string | null;
  motivoRechazo: string | null;
  creadaEn: string;
  items: ItemSolicitud[];
};

/** Error con un mensaje apto para mostrar a la persona (sin detalles técnicos). */
export class ErrorSolicitudes extends Error {
  readonly paraLaPersona = true;
}

const COLUMNAS = 'id, status, start_at, end_at, purpose, rejection_reason, created_at, items';

type Fila = {
  id: number; status: EstadoSolicitud; start_at: string; end_at: string; purpose: string | null;
  rejection_reason: string | null; created_at: string;
  items: { product_id: number; product: string; quantity: number }[] | null;
};

/** Mis solicitudes, de la más reciente a la más antigua. */
export async function listarMisSolicitudes(): Promise<Solicitud[]> {
  // Antes de listar, se pasan a «vencida» las pendientes cuyo inicio ya llegó
  // (docs/api-reservas.md). Es solo un refresco: si falla (por ejemplo, cuenta no
  // habilitada), la lista igual se muestra con lo que diga la base.
  try {
    await supabase.rpc('expire_requests');
  } catch {
    /* sin conexión: la consulta de abajo mostrará el error */
  }

  let respuesta: { data: Fila[] | null; error: unknown };
  try {
    respuesta = await supabase.from('my_requests').select(COLUMNAS).order('created_at', { ascending: false });
  } catch {
    throw new ErrorSolicitudes('No pudimos cargar tus solicitudes. Revisa tu conexión e inténtalo de nuevo.');
  }
  if (respuesta.error) {
    if (import.meta.env.DEV) console.error(respuesta.error);
    throw new ErrorSolicitudes('No pudimos cargar tus solicitudes. Revisa tu conexión e inténtalo de nuevo.');
  }
  return (respuesta.data ?? []).map((f) => ({
    id: f.id,
    estado: f.status,
    inicio: f.start_at,
    fin: f.end_at,
    proposito: f.purpose,
    motivoRechazo: f.rejection_reason,
    creadaEn: f.created_at,
    items: (f.items ?? []).map((i) => ({ productoId: i.product_id, nombre: i.product, cantidad: i.quantity })),
  }));
}

// ---------------------------------------------------------------------
// Administración (E4). La vista admin_requests devuelve cero filas a quien no
// es administrador, y approve_request / reject_request validan el rol en la base.
// ---------------------------------------------------------------------

export type SolicitudAdmin = Solicitud & {
  solicitante: string | null;
  correo: string;
  resueltaEn: string | null;
};

export type ResultadoAprobacion = { tipo: 'aprobada' } | { tipo: 'vencida' };

const COLUMNAS_ADMIN =
  'id, status, requester_name, requester_email, start_at, end_at, purpose, rejection_reason, created_at, resolved_at, items';
const MENSAJE_ADMIN = 'No pudimos cargar las solicitudes. Revisa tu conexión e inténtalo de nuevo.';
const MENSAJE_ACCION = 'No pudimos completar esta acción. Revisa tu conexión e inténtalo de nuevo.';
const MENSAJE_SESION = 'Necesitas iniciar sesión.';
const MENSAJE_PERMISO = 'No tienes permiso para esta acción.';
// Mismos límites y textos que reject_request (CA-4.3, CA-8.6).
const MOTIVO_MIN = 5;
const MOTIVO_MAX = 500;
const MOTIVO_CORTO = `Escribe un motivo de al menos ${MOTIVO_MIN} caracteres.`;
const MOTIVO_LARGO = `El motivo no puede pasar de ${MOTIVO_MAX} caracteres.`;
// SQLSTATE con los que approve_request y reject_request responden en español.
const CODIGOS_PROPIOS = new Set(['22023', 'P0002', '42501']);

type FilaAdmin = Fila & { requester_name: string | null; requester_email: string; resolved_at: string | null };
type ErrorBase = { message?: string; code?: string };

function traducir(error: ErrorBase): ErrorSolicitudes {
  if (import.meta.env.DEV) console.error(error);
  const mensaje = error.message ?? '';
  // Sesión vencida o inválida (PostgREST: «JWT expired», PGRST301/PGRST303): fallo de autenticación real.
  if (/JWT/i.test(mensaje) || error.code === 'PGRST301' || error.code === 'PGRST303') return new ErrorSolicitudes(MENSAJE_SESION);
  // Postgres sin permiso sobre la función o la tabla: hay sesión, pero no alcanza.
  if (/permission denied/i.test(mensaje)) return new ErrorSolicitudes(MENSAJE_PERMISO);
  // Postgres también usa 42501/22023 con textos propios en inglés: esos no se muestran.
  if (/row-level security|violates|invalid input/i.test(mensaje)) return new ErrorSolicitudes(MENSAJE_ACCION);
  // Mensajes propios en español; el estado crudo («en_prestamo») se muestra con su rótulo.
  if (error.code && CODIGOS_PROPIOS.has(error.code) && mensaje) return new ErrorSolicitudes(conRotulos(mensaje));
  return new ErrorSolicitudes(MENSAJE_ACCION);
}

async function llamar<T>(funcion: string, parametros: Record<string, unknown>): Promise<T> {
  let respuesta: { data: unknown; error: ErrorBase | null };
  try {
    respuesta = await supabase.rpc(funcion, parametros);
  } catch {
    throw new ErrorSolicitudes(MENSAJE_ACCION);
  }
  if (respuesta.error) throw traducir(respuesta.error);
  return respuesta.data as T;
}

/** Todas las solicitudes (CA-4.1), de la más antigua a la más reciente (cola por hora de envío). */
export async function listarSolicitudesAdmin(): Promise<SolicitudAdmin[]> {
  // Refresco: las pendientes cuyo inicio ya llegó pasan a «vencida». Si falla, se lista igual.
  try {
    await supabase.rpc('expire_requests');
  } catch {
    /* sin conexión: la consulta de abajo mostrará el error */
  }
  let respuesta: { data: FilaAdmin[] | null; error: unknown };
  try {
    respuesta = await supabase.from('admin_requests').select(COLUMNAS_ADMIN).order('created_at', { ascending: true });
  } catch {
    throw new ErrorSolicitudes(MENSAJE_ADMIN);
  }
  if (respuesta.error) {
    if (import.meta.env.DEV) console.error(respuesta.error);
    throw new ErrorSolicitudes(MENSAJE_ADMIN);
  }
  return (respuesta.data ?? []).map((f) => ({
    id: f.id,
    estado: f.status,
    inicio: f.start_at,
    fin: f.end_at,
    proposito: f.purpose,
    motivoRechazo: f.rejection_reason,
    creadaEn: f.created_at,
    resueltaEn: f.resolved_at,
    solicitante: f.requester_name,
    correo: f.requester_email,
    items: (f.items ?? []).map((i) => ({ productoId: i.product_id, nombre: i.product, cantidad: i.quantity })),
  }));
}

/**
 * Aprueba la solicitud completa (CA-4.2). Si su inicio ya pasó, la base la deja
 * «vencida» y lo devuelve sin error (CA-4.5). CA-4.7 llega como error en español.
 */
export async function aprobarSolicitud(id: number): Promise<ResultadoAprobacion> {
  const r = await llamar<{ ok: boolean; status: string } | null>('approve_request', { p_id: id });
  if (r?.ok) return { tipo: 'aprobada' };
  if (r?.status === 'vencida') return { tipo: 'vencida' };
  throw new ErrorSolicitudes(MENSAJE_ACCION);
}

/**
 * Rechaza la solicitud completa con motivo (5–500 caracteres) y libera sus unidades (CA-4.3).
 * El mínimo cuenta solo caracteres visibles, como la base (CA-8.6): un motivo de espacios,
 * tabuladores, saltos de línea o caracteres invisibles no llega a la base.
 */
export async function rechazarSolicitud(id: number, motivo: string): Promise<void> {
  const texto = motivo.trim();
  if (caracteresVisibles(texto) < MOTIVO_MIN) throw new ErrorSolicitudes(MOTIVO_CORTO);
  if ([...texto].length > MOTIVO_MAX) throw new ErrorSolicitudes(MOTIVO_LARGO);
  await llamar('reject_request', { p_id: id, p_reason: texto });
}
