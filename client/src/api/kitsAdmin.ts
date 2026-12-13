// Kits desde el panel del administrador (CA-11.1 a CA-11.4). Solo las RPC de
// 07c_kits_admin.sql, que validan el rol dentro de la base, y la vista pública v_catalogo
// para buscar equipos. Sin campos de tienda (descuento, carritos históricos, disponibles).
import { supabase } from './supabase';

export type ComponenteKit = { productId: number; producto: string; cantidad: number };

export type KitAdmin = {
  id: number;
  nombre: string;
  slug: string;
  descripcion: string | null;
  imagenUrl: string | null;
  archivado: boolean;
  archivadoEl: string | null;
  componentes: ComponenteKit[];
};

export type EquipoBuscado = { id: number; nombre: string; categoria: string | null };

/** Error con un mensaje apto para mostrar a la persona (sin detalles técnicos). */
export class ErrorKitsAdmin extends Error {
  readonly paraLaPersona = true;
  /** Campo del formulario al que se refiere, si se sabe. */
  readonly campo: 'nombre' | 'descripcion' | 'componentes' | null;
  constructor(mensaje: string, campo: ErrorKitsAdmin['campo'] = null) {
    super(mensaje);
    this.campo = campo;
  }
}

export const NOMBRE_MAX = 120;
export const DESCRIPCION_MAX = 2000;
export const CANTIDAD_MAX = 99;

const MENSAJE_LISTA = 'No pudimos cargar los kits. Revisa tu conexión e inténtalo de nuevo.';
const MENSAJE_ACCION = 'No pudimos completar esta acción. Revisa tu conexión e inténtalo de nuevo.';
const MENSAJE_BUSCAR = 'No pudimos buscar equipos. Revisa tu conexión e inténtalo de nuevo.';
const CODIGOS_PROPIOS = new Set(['22023', 'P0002']);

type ErrorBase = { message?: string; code?: string };
type FilaKit = {
  id: number; nombre: string; slug: string; descripcion: string | null; image_url: string | null;
  archivado: boolean; archivado_el: string | null;
  componentes: { product_id: number; producto: string; cantidad: number }[] | null;
};

function registrar(error: unknown) {
  if (import.meta.env.DEV) console.error(error);
}

function campoDe(mensaje: string): ErrorKitsAdmin['campo'] {
  if (/nombre/i.test(mensaje)) return 'nombre';
  if (/descripción/i.test(mensaje)) return 'descripcion';
  if (/equipo|cantidad/i.test(mensaje)) return 'componentes';
  return null;
}

function traducir(error: ErrorBase, porDefecto: string): ErrorKitsAdmin {
  registrar(error);
  const mensaje = error.message ?? '';
  if (mensaje.startsWith('Necesitas iniciar sesión')) return new ErrorKitsAdmin('Tu sesión venció. Vuelve a entrar.');
  if (error.code === '42501' || /permission denied|Solo un administrador/i.test(mensaje)) {
    return new ErrorKitsAdmin('No tienes permiso para esta acción.');
  }
  // Mensajes propios de 07c (en español). Los de Postgres en inglés no se muestran.
  if (error.code && CODIGOS_PROPIOS.has(error.code) && mensaje && !/invalid input|violates/i.test(mensaje)) {
    return new ErrorKitsAdmin(mensaje, campoDe(mensaje));
  }
  return new ErrorKitsAdmin(porDefecto);
}

async function rpc<T>(funcion: string, parametros: Record<string, unknown> | undefined, porDefecto: string): Promise<T> {
  let respuesta: { data: unknown; error: ErrorBase | null };
  try {
    respuesta = parametros ? await supabase.rpc(funcion, parametros) : await supabase.rpc(funcion);
  } catch (e) {
    registrar(e);
    throw new ErrorKitsAdmin(porDefecto);
  }
  if (respuesta.error) throw traducir(respuesta.error, porDefecto);
  return respuesta.data as T;
}

/** Todos los kits, también los archivados (primero los activos, por nombre). */
export async function listarKitsAdmin(): Promise<KitAdmin[]> {
  const filas = (await rpc<FilaKit[] | null>('admin_listar_kits', undefined, MENSAJE_LISTA)) ?? [];
  return filas.map((f) => ({
    id: f.id,
    nombre: f.nombre,
    slug: f.slug,
    descripcion: f.descripcion,
    imagenUrl: f.image_url,
    archivado: f.archivado,
    archivadoEl: f.archivado_el,
    componentes: (f.componentes ?? []).map((c) => ({ productId: c.product_id, producto: c.producto, cantidad: c.cantidad })),
  }));
}

/** Crea (id null) o actualiza un kit con su lista de equipos. Devuelve id y slug. */
export async function guardarKit(
  id: number | null, nombre: string, descripcion: string, componentes: { productId: number; cantidad: number }[],
): Promise<{ id: number; slug: string }> {
  const texto = descripcion.trim();
  return rpc<{ id: number; slug: string }>('admin_guardar_kit', {
    p_id: id,
    p_nombre: nombre.trim(),
    p_descripcion: texto === '' ? null : texto,
    p_componentes: componentes.map((c) => ({ product_id: c.productId, quantity: c.cantidad })),
  }, MENSAJE_ACCION);
}

/** Archiva (true) o restaura (false) un kit. */
export async function archivarKit(id: number, archivar: boolean): Promise<void> {
  await rpc<null>('admin_archivar_kit', { p_id: id, p_archivar: archivar }, MENSAJE_ACCION);
}

/** Busca equipos del catálogo por nombre (máximo 8 resultados). */
export async function buscarEquipos(texto: string): Promise<EquipoBuscado[]> {
  // Comodines de LIKE y separadores del filtro de PostgREST fuera: se buscan como texto.
  const limpio = texto.trim().replace(/[%_\\,()*]/g, ' ').replace(/\s+/g, ' ').slice(0, 60);
  if (limpio === '') return [];
  let respuesta: { data: { id: number; name: string; category: string | null }[] | null; error: ErrorBase | null };
  try {
    respuesta = await supabase.from('v_catalogo').select('id, name, category')
      .ilike('name', `%${limpio}%`).order('name').limit(8);
  } catch (e) {
    registrar(e);
    throw new ErrorKitsAdmin(MENSAJE_BUSCAR);
  }
  if (respuesta.error) throw traducir(respuesta.error, MENSAJE_BUSCAR);
  return (respuesta.data ?? []).map((f) => ({ id: f.id, nombre: f.name, categoria: f.category }));
}
