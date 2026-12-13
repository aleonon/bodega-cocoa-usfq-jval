// CA-10.3: el comprobante dibujado con jsPDF REAL (sin simulación). Se revisa el texto que
// queda dentro del PDF y los saltos de página; la apariencia se revisa a mano en un lector.
import type { jsPDF } from 'jspdf';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { armarComprobanteEntrega, type DatosComprobante } from '../utils/comprobanteEntrega';
import { descargarPdfEntrega, dibujarPdfEntrega } from '../utils/descargarPdfEntrega';

const datos = (cambios: Partial<DatosComprobante> = {}): DatosComprobante => ({
  id: 42, solicitante: 'Ana Pérez', correo: 'ana@estud.usfq.edu.ec',
  inicio: '2099-01-10T15:00:00Z', fin: '2099-01-10T17:00:00Z',
  items: [{ nombre: 'Tascam DR-40', cantidad: 2 }, { nombre: 'Trípode «Manfrotto»', cantidad: 1 }],
  entregadaPor: 'Admin COCOA', entregadaEn: '2099-01-10T19:05:00Z',
  ...cambios,
});
/** El PDF sin comprimir, como texto (jsPDF escribe un byte latin-1 por carácter en las fuentes estándar). */
const contenido = (doc: jsPDF) => doc.output();

// jsPDF real, salvo `save`: en Node (Vitest) escribiría el archivo en el disco. Se registra el
// nombre pedido. `save` se asigna en cada instancia, por eso se cambia tras construir.
const guardados = vi.hoisted(() => [] as string[]);
vi.mock('jspdf', async (original) => {
  const real = await original<typeof import('jspdf')>();
  class JsPdfSinDisco extends real.jsPDF {
    constructor(...args: ConstructorParameters<typeof real.jsPDF>) {
      super(...args);
      this.save = ((nombre: string) => { guardados.push(nombre); return this; }) as unknown as typeof this.save;
    }
  }
  return { ...real, jsPDF: JsPdfSinDisco, default: JsPdfSinDisco };
});

afterEach(() => { vi.restoreAllMocks(); guardados.length = 0; });

describe('dibujarPdfEntrega (jsPDF real)', () => {
  it('una página A4 con el encabezado, los datos, los equipos, la cantidad y las firmas', async () => {
    const doc = await dibujarPdfEntrega(armarComprobanteEntrega(datos()));
    expect(doc.getNumberOfPages()).toBe(1);
    const pagina = doc.internal.pageSize;
    expect([Math.round(pagina.getWidth()), Math.round(pagina.getHeight())]).toEqual([210, 297]);
    const pdf = contenido(doc);
    for (const texto of [
      'Bodega COCOA', 'Comprobante de entrega · Solicitud #42', 'Solicitante:', 'Ana Pérez',
      'ana@estud.usfq.edu.ec', 'Admin COCOA', 'Equipo', 'Cantidad', 'Tascam DR-40', 'Trípode «Manfrotto»',
      'Entrega · COCOA', 'Recibe · solicitante',
    ]) {
      expect(pdf, texto).toContain(`(${texto})`);
    }
    expect(pdf).toMatch(/\(10 ene\.? 2099, 14:05\)/);
    expect(pdf).toMatch(/\/Title \(Bodega COCOA · Comprobante de entrega · Solicitud #42\)/);
  });

  it('con muchos equipos salta de página y repite la cabecera de la tabla', async () => {
    const items = Array.from({ length: 80 }, (_, i) => ({ nombre: `Equipo de prueba ${i + 1}`, cantidad: i + 1 }));
    const doc = await dibujarPdfEntrega(armarComprobanteEntrega(datos({ items })));
    const paginas = doc.getNumberOfPages();
    expect(paginas).toBeGreaterThan(1);
    const pdf = contenido(doc);
    for (const i of items) expect(pdf).toContain(`(${i.nombre})`);
    expect(pdf.split('(Cantidad)').length - 1).toBe(paginas);
    // Las firmas salen una sola vez, después del último equipo.
    expect(pdf.split('(Entrega · COCOA)').length - 1).toBe(1);
    expect(pdf.indexOf('(Entrega · COCOA)')).toBeGreaterThan(pdf.indexOf('(Equipo de prueba 80)'));
  });

  it('un nombre largo se parte en varias líneas sin perder texto', async () => {
    const largo = 'Kit de iluminación LED bicolor con difusor, soportes, baterías y estuche rígido de transporte';
    const pdf = contenido(await dibujarPdfEntrega(armarComprobanteEntrega(datos({ items: [{ nombre: largo, cantidad: 1 }] }))));
    const partes = [...pdf.matchAll(/\(([^()]*)\) Tj/g)].map((m) => m[1]);
    expect(partes.join(' ')).toContain(largo.split(' ').slice(0, 4).join(' '));
    expect(partes.some((p) => p === largo)).toBe(false);
  });
});

describe('descargarPdfEntrega', () => {
  it('descarga con el nombre entrega-<código>-<fecha>.pdf', async () => {
    await descargarPdfEntrega(armarComprobanteEntrega(datos()));
    expect(guardados).toEqual(['entrega-0042-2099-01-10.pdf']);
  });
});
