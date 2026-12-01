// PROVISIONAL: otra persona del equipo reemplaza este archivo. No agregar más.
export type ItemCarrito = { productoId?: number; kitId?: number; cantidad: number };

export type ResultadoCarrito = { ok: true } | { ok: false; mensaje: string };

export async function agregarAlCarrito(item: ItemCarrito): Promise<ResultadoCarrito> {
  void item;
  return { ok: false, mensaje: 'El carrito todavía no está disponible.' };
}
