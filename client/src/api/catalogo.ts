// Catálogo público (sin cuenta). ÚNICO archivo del cliente que consulta el catálogo.
// Solo lee las vistas del profesor (v_catalogo, v_kits), categories y product_images,
// y pide SOLO las columnas que se muestran. Nunca toca `assets` ni columnas internas.
import { supabase } from './supabase';

export type Producto = {
  id: number;
  nombre: string;
  slug: string;
  categoria: string | null;
  marca: string | null;
  imagenUrl: string | null;
  /** serialized_units + stock_units (unidades con serie disponibles + lotes). */
  unidades: number;
};

export type DetalleProducto = Producto & {
  descripcion: string | null;
  modelo: string | null;
  imagenes: string[];
};

export type Categoria = { id: number; nombre: string; slug: string };

export type ComponenteKit = {
  productoId: number;
  nombre: string;
  cantidad: number;
  slug: string | null;
};

export type Kit = {
  id: number;
  nombre: string;
  slug: string;
  descripcion: string | null;
  imagenUrl: string | null;
  componentes: ComponenteKit[];
};

/** Error con un mensaje apto para mostrar a la persona (sin detalles técnicos). */
export class ErrorCatalogo extends Error {
  readonly paraLaPersona = true;
}

const MENSAJE_ERROR = 'No pudimos cargar el catálogo. Revisa tu conexión e inténtalo de nuevo.';

const COLUMNAS_PRODUCTO = 'id, name, slug, category, vendor, image_url, serialized_units, stock_units';
const COLUMNAS_DETALLE = `${COLUMNAS_PRODUCTO}, description, model_number`;
const COLUMNAS_KIT = 'id, name, slug, description, image_url, items';
const MAX_IMAGENES = 3;

type FilaProducto = {
  id: number; name: string; slug: string; category: string | null; vendor: string | null; image_url: string | null;
  serialized_units: number | null; stock_units: number | null;
};
type FilaDetalle = FilaProducto & { description: string | null; model_number: string | null };
type FilaKit = {
  id: number; name: string; slug: string; description: string | null; image_url: string | null;
  items: { product_id: number; product: string; quantity: number }[] | null;
};

function comprobar<T>(respuesta: { data: T | null; error: unknown }): T {
  if (respuesta.error) {
    if (import.meta.env.DEV) console.error(respuesta.error);
    throw new ErrorCatalogo(MENSAJE_ERROR);
  }
  return respuesta.data as T;
}

const aProducto = (f: FilaProducto): Producto => ({
  id: f.id,
  nombre: f.name,
  slug: f.slug,
  categoria: f.category,
  marca: f.vendor,
  imagenUrl: f.image_url,
  unidades: (f.serialized_units ?? 0) + (f.stock_units ?? 0),
});

export async function listarProductos(): Promise<Producto[]> {
  const filas = comprobar<FilaProducto[]>(
    await supabase.from('v_catalogo').select(COLUMNAS_PRODUCTO).order('name'),
  );
  return filas.map(aProducto);
}

export async function listarCategorias(): Promise<Categoria[]> {
  const filas = comprobar<{ id: number; name: string; slug: string }[]>(
    await supabase.from('categories').select('id, name, slug').order('name'),
  );
  return filas.map((f) => ({ id: f.id, nombre: f.name, slug: f.slug }));
}

/** Devuelve null si no existe un producto con ese slug. */
export async function obtenerProducto(slug: string): Promise<DetalleProducto | null> {
  const fila = comprobar<FilaDetalle | null>(
    await supabase.from('v_catalogo').select(COLUMNAS_DETALLE).eq('slug', slug).maybeSingle(),
  );
  if (!fila) return null;

  const imagenes = comprobar<{ url: string }[]>(
    await supabase
      .from('product_images')
      .select('url')
      .eq('product_id', fila.id)
      .order('is_primary', { ascending: false })
      .order('sort_order')
      .limit(MAX_IMAGENES),
  );

  const base = aProducto(fila);
  return {
    ...base,
    descripcion: fila.description,
    modelo: fila.model_number,
    imagenes: imagenes.length > 0 ? imagenes.map((i) => i.url) : base.imagenUrl ? [base.imagenUrl] : [],
  };
}

// En el catálogo completo un kit puede traer el mismo producto en varias filas (una por
// unidad concreta, asset_id). Se suman en una sola línea, como hacen submit_request (04)
// y la lista del panel (07c). Así no se repiten líneas ni claves de React.
const aKit = (f: FilaKit, slugs: Map<number, string> = new Map()): Kit => {
  const porProducto = new Map<number, Kit['componentes'][number]>();
  for (const i of f.items ?? []) {
    const previo = porProducto.get(i.product_id);
    if (previo) previo.cantidad += i.quantity;
    else porProducto.set(i.product_id, {
      productoId: i.product_id, nombre: i.product, cantidad: i.quantity, slug: slugs.get(i.product_id) ?? null,
    });
  }
  return {
    id: f.id,
    nombre: f.name,
    slug: f.slug,
    descripcion: f.description,
    imagenUrl: f.image_url,
    componentes: [...porProducto.values()],
  };
};

export async function listarKits(): Promise<Kit[]> {
  const filas = comprobar<FilaKit[]>(await supabase.from('v_kits').select(COLUMNAS_KIT).order('name'));
  return filas.map((f) => aKit(f));
}

/** Devuelve null si no existe un kit con ese slug. */
export async function obtenerKit(slug: string): Promise<Kit | null> {
  const fila = comprobar<FilaKit | null>(
    await supabase.from('v_kits').select(COLUMNAS_KIT).eq('slug', slug).maybeSingle(),
  );
  if (!fila) return null;

  const ids = [...new Set((fila.items ?? []).map((i) => i.product_id))];
  const slugs = new Map<number, string>();
  if (ids.length > 0) {
    const filas = comprobar<{ id: number; slug: string }[]>(
      await supabase.from('v_catalogo').select('id, slug').in('id', ids),
    );
    for (const p of filas) slugs.set(p.id, p.slug);
  }
  return aKit(fila, slugs);
}

// ---------------------------------------------------------------------
// Disponibilidad por fechas (CA-6.3). get_availability solo la ejecuta
// `authenticated` con cuenta habilitada (04_reservas.sql: exigir_habilitado y
// GRANT solo a authenticated). Sin sesión la interfaz ni siquiera la llama.
// ---------------------------------------------------------------------

export type MotivoErrorDisponibilidad = 'sesion' | 'cuenta' | 'otro';

/** Error de disponibilidad con el motivo, para mostrar el aviso adecuado. */
export class ErrorDisponibilidad extends ErrorCatalogo {
  constructor(mensaje: string, readonly motivo: MotivoErrorDisponibilidad) {
    super(mensaje);
  }
}

const MENSAJE_DISPONIBILIDAD = 'No pudimos consultar la disponibilidad. Revisa tu conexión e inténtalo de nuevo.';

/**
 * Unidades libres por producto en la ventana [desde, hasta). UNA sola llamada para
 * todos los ids (la función acepta hasta 200). Devuelve productoId → unidades libres.
 */
export async function consultarDisponibilidad(ids: number[], desde: string, hasta: string): Promise<Map<number, number>> {
  // get_availability acepta hasta 200 ids por llamada: con un catálogo más grande se
  // reparte en tandas (sigue siendo UNA consulta por rango desde la interfaz).
  const TANDA = 200;
  if (ids.length > TANDA) {
    const total = new Map<number, number>();
    for (let i = 0; i < ids.length; i += TANDA) {
      for (const [id, libres] of await consultarDisponibilidad(ids.slice(i, i + TANDA), desde, hasta)) total.set(id, libres);
    }
    return total;
  }
  let respuesta: { data: { product_id: number; free_units: number }[] | null; error: { message?: string; code?: string } | null };
  try {
    respuesta = await supabase.rpc('get_availability', { p_product_ids: ids, p_start: desde, p_end: hasta });
  } catch {
    throw new ErrorDisponibilidad(MENSAJE_DISPONIBILIDAD, 'otro');
  }
  if (respuesta.error) {
    const { message = '', code } = respuesta.error;
    if (import.meta.env.DEV) console.error(respuesta.error);
    // Solo una sesión vencida o ausente pide iniciar sesión; un «permission denied»
    // con sesión activa (p. ej. un GRANT que falta) es un error del sistema.
    if (/JWT|Necesitas iniciar sesión/i.test(message)) {
      throw new ErrorDisponibilidad('Inicia sesión para ver la disponibilidad por fechas.', 'sesion');
    }
    // Mensajes propios de exigir_habilitado (cuenta pendiente, sin verificar, no habilitada).
    if (code === '42501' && /^Tu cuenta|^Verifica tu correo/.test(message)) throw new ErrorDisponibilidad(message, 'cuenta');
    if (code === '22023' && message && !/invalid input|violates/i.test(message)) throw new ErrorDisponibilidad(message, 'otro');
    throw new ErrorDisponibilidad(MENSAJE_DISPONIBILIDAD, 'otro');
  }
  return new Map((respuesta.data ?? []).map((f) => [f.product_id, f.free_units]));
}
