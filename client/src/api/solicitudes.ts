// Solicitudes de la persona con sesión. Lee SOLO la vista my_requests, que filtra por
// auth.uid() y respeta RLS (security_invoker): nunca ve solicitudes de otras personas,
// ni unidades concretas, series o costos.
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
