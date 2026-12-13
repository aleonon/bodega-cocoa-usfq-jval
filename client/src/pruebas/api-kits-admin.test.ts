// api/kitsAdmin.ts contra un Supabase simulado: RPC, parámetros, búsqueda y errores.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const llamadas: { tabla?: string; select?: string; filtros: string[]; rpc?: [string, unknown] }[] = [];
let respuesta: { data?: unknown; error: unknown } = { data: [], error: null };

vi.mock('../api/supabase', () => ({
  supabase: {
    from(tabla: string) {
      const l: (typeof llamadas)[number] = { tabla, filtros: [] };
      llamadas.push(l);
      const cadena = {
        select(c: string) { l.select = c; return cadena; },
        ilike(c: string, v: string) { l.filtros.push(`${c}~${v}`); return cadena; },
        order(c: string) { l.filtros.push(`order:${c}`); return cadena; },
        limit(n: number) { l.filtros.push(`limit:${n}`); return cadena; },
        then: (ok: (r: unknown) => unknown) => Promise.resolve(respuesta).then(ok),
      };
      return cadena;
    },
    rpc: vi.fn(async (f: string, p?: unknown) => { llamadas.push({ filtros: [], rpc: [f, p] }); return respuesta; }),
  },
}));

const api = await import('../api/kitsAdmin');

beforeEach(() => {
  llamadas.length = 0;
  respuesta = { data: [], error: null };
});

describe('api/kitsAdmin', () => {
  it('lista con admin_listar_kits y no expone campos de tienda', async () => {
    respuesta = { error: null, data: [{ id: 1, nombre: 'Kit', slug: 'kit', descripcion: null, image_url: null, archivado: false,
      archivado_el: null, discount_pct: 10, componentes: [{ product_id: 5, producto: 'Soporte', cantidad: 2 }] }] };
    const [k] = await api.listarKitsAdmin();
    expect(llamadas[0]!.rpc).toEqual(['admin_listar_kits', undefined]);
    expect(k).toEqual({ id: 1, nombre: 'Kit', slug: 'kit', descripcion: null, imagenUrl: null, archivado: false,
      archivadoEl: null, componentes: [{ productId: 5, producto: 'Soporte', cantidad: 2 }] });
  });

  it('guardar manda nombre y descripción sin espacios sobrantes y la lista product_id × quantity', async () => {
    respuesta = { error: null, data: { id: 7, slug: 'kit-x' } };
    expect(await api.guardarKit(null, '  Kit X ', '   ', [{ productId: 5, cantidad: 3 }])).toEqual({ id: 7, slug: 'kit-x' });
    expect(llamadas[0]!.rpc).toEqual(['admin_guardar_kit',
      { p_id: null, p_nombre: 'Kit X', p_descripcion: null, p_componentes: [{ product_id: 5, quantity: 3 }] }]);
  });

  it('archivar y restaurar llaman a admin_archivar_kit', async () => {
    respuesta = { error: null, data: null };
    await api.archivarKit(3, true);
    await api.archivarKit(3, false);
    expect(llamadas.map((l) => l.rpc)).toEqual([['admin_archivar_kit', { p_id: 3, p_archivar: true }],
      ['admin_archivar_kit', { p_id: 3, p_archivar: false }]]);
  });

  it('los mensajes de 07c llegan tal cual con su campo; los técnicos no', async () => {
    respuesta = { data: null, error: { code: '22023', message: 'La cantidad de cada equipo debe ser un número entero de 1 a 99.' } };
    await expect(api.guardarKit(null, 'K', '', [])).rejects.toMatchObject({ campo: 'componentes',
      message: 'La cantidad de cada equipo debe ser un número entero de 1 a 99.' });
    respuesta = { data: null, error: { code: '22023', message: 'Escribe el nombre del kit.' } };
    await expect(api.guardarKit(null, 'K', '', [])).rejects.toMatchObject({ campo: 'nombre' });
    respuesta = { data: null, error: { code: '42501', message: 'Solo un administrador de COCOA puede hacer esto.' } };
    await expect(api.archivarKit(1, true)).rejects.toThrow('No tienes permiso para esta acción.');
    respuesta = { data: null, error: { code: '22P02', message: 'invalid input syntax for type bigint' } };
    await expect(api.archivarKit(1, true)).rejects.toThrow('No pudimos completar esta acción.');
  });

  it('buscar lee v_catalogo con el texto escapado y no consulta si está vacío', async () => {
    respuesta = { error: null, data: [{ id: 10, name: 'Tascam', category: 'Audio' }] };
    expect(await api.buscarEquipos('  ta%s_c,am ')).toEqual([{ id: 10, nombre: 'Tascam', categoria: 'Audio' }]);
    expect(llamadas[0]).toEqual({ tabla: 'v_catalogo', select: 'id, name, category',
      filtros: ['name~%ta s c am%', 'order:name', 'limit:8'] });
    expect(await api.buscarEquipos('  ')).toEqual([]);
    expect(llamadas).toHaveLength(1);
  });
});
