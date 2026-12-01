// api/catalogo.ts contra un cliente de Supabase simulado: qué tablas y columnas pide
// y cómo transforma las filas (aunque la base devolviera columnas de más).
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Consulta = { tabla: string; columnas: string; filtros: string[] };
const consultas: Consulta[] = [];
let respuestas: Record<string, { data: unknown; error: unknown }> = {};

vi.mock('../api/supabase', () => ({
  supabase: {
    from(tabla: string) {
      const consulta: Consulta = { tabla, columnas: '', filtros: [] };
      consultas.push(consulta);
      const respuesta = () => Promise.resolve(respuestas[tabla] ?? { data: [], error: null });
      const cadena = {
        select(columnas: string) { consulta.columnas = columnas; return cadena; },
        eq(c: string, v: unknown) { consulta.filtros.push(`${c}=${String(v)}`); return cadena; },
        in(c: string, v: unknown[]) { consulta.filtros.push(`${c} in ${v.join(',')}`); return cadena; },
        order() { return cadena; },
        limit() { return cadena; },
        maybeSingle: () => respuesta().then((r) => ({ ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data })),
        then: (ok: (r: unknown) => unknown, mal: (e: unknown) => unknown) => respuesta().then(ok, mal),
      };
      return cadena;
    },
  },
}));

const api = await import('../api/catalogo');

beforeEach(() => {
  consultas.length = 0;
  respuestas = {};
});

describe('api/catalogo.ts', () => {
  it('listarProductos pide solo las columnas necesarias de v_catalogo y suma las unidades', async () => {
    respuestas.v_catalogo = { error: null, data: [{
      id: 2, name: 'Tascam DR-40', slug: 'tascam-dr-40', category: 'Grabadoras y Mezcladoras', vendor: 'TASCAM',
      image_url: null, serialized_units: 7, stock_units: 2,
      cost_price: 999, serial_number: 'X123', // columnas que NO deben llegar a los datos
    }] };
    const [p] = await api.listarProductos();
    expect(consultas).toEqual([{ tabla: 'v_catalogo', filtros: [],
      columnas: 'id, name, slug, category, vendor, image_url, serialized_units, stock_units' }]);
    expect(p).toEqual({ id: 2, nombre: 'Tascam DR-40', slug: 'tascam-dr-40', categoria: 'Grabadoras y Mezcladoras',
      marca: 'TASCAM', imagenUrl: null, unidades: 9 });
    expect(JSON.stringify(p)).not.toMatch(/999|X123/);
  });

  it('obtenerKit usa de items solo producto y cantidad y busca los slugs de sus productos', async () => {
    respuestas.v_kits = { error: null, data: [{
      id: 1, name: 'KIT', slug: 'kit', description: null, image_url: null, available_count: 3,
      items: [{ product_id: 5, product: 'Cámara', asset_id: null, quantity: 2 }],
    }] };
    respuestas.v_catalogo = { error: null, data: [{ id: 5, slug: 'camara' }] };
    const kit = await api.obtenerKit('kit');
    expect(consultas.map((c) => [c.tabla, c.columnas, c.filtros])).toEqual([
      ['v_kits', 'id, name, slug, description, image_url, items', ['slug=kit']],
      ['v_catalogo', 'id, slug', ['id in 5']],
    ]);
    expect(kit).toEqual({ id: 1, nombre: 'KIT', slug: 'kit', descripcion: null, imagenUrl: null,
      componentes: [{ productoId: 5, nombre: 'Cámara', cantidad: 2, slug: 'camara' }] });
  });

  it('obtenerProducto pide hasta 3 imágenes de product_images (solo url) y devuelve null si no existe', async () => {
    respuestas.v_catalogo = { error: null, data: [{ id: 2, name: 'A', slug: 'a', category: null, vendor: null,
      image_url: 'u0', serialized_units: 1, stock_units: 0, description: 'd', model_number: 'm' }] };
    respuestas.product_images = { error: null, data: [{ url: 'u1' }, { url: 'u2' }] };
    const p = await api.obtenerProducto('a');
    expect(consultas[1]).toEqual({ tabla: 'product_images', columnas: 'url', filtros: ['product_id=2'] });
    expect(p?.imagenes).toEqual(['u1', 'u2']);

    respuestas.v_catalogo = { error: null, data: [] };
    expect(await api.obtenerProducto('no-existe')).toBeNull();
  });

  it('nunca consulta la tabla assets', async () => {
    await api.listarProductos(); await api.listarCategorias(); await api.listarKits();
    await api.obtenerProducto('x'); await api.obtenerKit('x');
    expect(consultas.map((c) => c.tabla)).not.toContain('assets');
  });

  it('un error de Supabase se convierte en un mensaje en español, sin el detalle técnico', async () => {
    respuestas.v_catalogo = { data: null, error: { message: 'permission denied for table assets', code: '42501' } };
    const error = await api.listarProductos().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(api.ErrorCatalogo);
    expect((error as Error).message).toBe('No pudimos cargar el catálogo. Revisa tu conexión e inténtalo de nuevo.');
  });
});
