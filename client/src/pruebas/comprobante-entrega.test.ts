// CA-10.3: contenido del comprobante de entrega (función pura). No prueba la apariencia del PDF.
import { describe, expect, it } from 'vitest';
import { armarComprobanteEntrega, codigoCorto, textoParaPdf, type DatosComprobante } from '../utils/comprobanteEntrega';

// Retiro 10:00–12:00 del 10 de enero de 2099 (hora de Ecuador); entrega a las 14:05.
const datos = (cambios: Partial<DatosComprobante> = {}): DatosComprobante => ({
  id: 42, solicitante: 'Ana Pérez', correo: 'ana@estud.usfq.edu.ec',
  inicio: '2099-01-10T15:00:00Z', fin: '2099-01-10T17:00:00Z',
  items: [{ nombre: 'Tascam DR-40', cantidad: 2 }, { nombre: 'Trípode', cantidad: 1 }],
  entregadaPor: 'Admin COCOA', entregadaEn: '2099-01-10T19:05:00Z',
  ...cambios,
});

describe('armarComprobanteEntrega', () => {
  it('nombre de archivo entrega-<código corto>-<fecha de la entrega en Ecuador>.pdf', () => {
    expect(armarComprobanteEntrega(datos()).nombreArchivo).toBe('entrega-0042-2099-01-10.pdf');
    // 02:30 UTC del 11 todavía es el 10 en Ecuador (UTC−5).
    expect(armarComprobanteEntrega(datos({ entregadaEn: '2099-01-11T02:30:00Z' })).nombreArchivo)
      .toBe('entrega-0042-2099-01-10.pdf');
    expect(armarComprobanteEntrega(datos({ id: 123456 })).nombreArchivo).toBe('entrega-123456-2099-01-10.pdf');
    expect(codigoCorto(7)).toBe('0007');
  });

  it('encabezado de Bodega COCOA y los datos en orden: solicitante, correo, ventana, administrador y hora (24 h)', () => {
    const c = armarComprobanteEntrega(datos());
    expect(c.titulo).toBe('Bodega COCOA');
    expect(c.subtitulo).toBe('Comprobante de entrega · Solicitud #42');
    expect(c.datos.map(([etiqueta]) => etiqueta)).toEqual([
      'Solicitante', 'Correo', 'Retiro', 'Devolución', 'Entregado por', 'Fecha y hora de entrega',
    ]);
    const valor = Object.fromEntries(c.datos);
    expect(valor.Solicitante).toBe('Ana Pérez');
    expect(valor.Correo).toBe('ana@estud.usfq.edu.ec');
    expect(valor.Retiro).toMatch(/^10 ene\.? 2099, 10:00$/);
    expect(valor['Devolución']).toMatch(/^10 ene\.? 2099, 12:00$/);
    expect(valor['Entregado por']).toBe('Admin COCOA');
    expect(valor['Fecha y hora de entrega']).toMatch(/^10 ene\.? 2099, 14:05$/);
    expect(c.pie).toMatch(/America\/Guayaquil/);
  });

  it('una fila por equipo marcado con su cantidad, y dos líneas de firma', () => {
    const c = armarComprobanteEntrega(datos());
    expect(c.columnas).toEqual(['Equipo', 'Cantidad']);
    expect(c.filas).toEqual([['Tascam DR-40', '2'], ['Trípode', '1']]);
    expect(c.firmas).toHaveLength(2);
    expect(c.firmas).toEqual(['Entrega · COCOA', 'Recibe · solicitante']);
  });

  it('sin series ni costos: solo usa los datos que recibe', () => {
    const texto = JSON.stringify(armarComprobanteEntrega(datos()));
    expect(texto).not.toMatch(/serie|serial|costo|cost|precio|\$/i);
  });

  it('sin nombre o sin datos de entrega no inventa nada', () => {
    const c = armarComprobanteEntrega(datos({ solicitante: '  ', entregadaPor: null, entregadaEn: null }));
    const valor = Object.fromEntries(c.datos);
    expect(valor.Solicitante).toBe('Sin nombre');
    expect(valor['Entregado por']).toBe('Sin registro');
    expect(valor['Fecha y hora de entrega']).toBe('Sin registro');
    expect(c.nombreArchivo).toBe('entrega-0042-sin-fecha.pdf');
  });

  it('los nombres pasan por textoParaPdf', () => {
    const c = armarComprobanteEntrega(datos({ items: [{ nombre: 'Cámara “Pro” – 4K…', cantidad: 1 }] }));
    expect(c.filas[0]![0]).toBe('Cámara "Pro" - 4K...');
  });
});

describe('textoParaPdf (fuente estándar del PDF)', () => {
  it('conserva tildes, eñe, comillas latinas, punto medio y grados', () => {
    expect(textoParaPdf('Niño «Señal» · 360° ÁÉÍÓÚ áéíóú ü')).toBe('Niño «Señal» · 360° ÁÉÍÓÚ áéíóú ü');
  });
  it('cambia rayas y comillas tipográficas por las simples y quita los invisibles', () => {
    expect(textoParaPdf('a—b – c ‘d’ “e”')).toBe('a-b - c ' + "'d'" + ' "e"');
    expect(textoParaPdf('Ana@ZW@Pérez'.replace(/@ZW@/, String.fromCodePoint(0x200b)))).toBe('AnaPérez');
    expect(textoParaPdf('a' + String.fromCodePoint(0xa0) + 'b')).toBe('a b');
  });
  it('lo que la fuente no puede dibujar sale como «?»', () => {
    expect(textoParaPdf('Kit 🎥 東京')).toBe('Kit ? ??');
  });
  it('compone las tildes separadas (NFD) antes de revisar', () => {
    expect(textoParaPdf('Pe' + String.fromCodePoint(0x301) + 'rez')).toBe('Pérez');
  });
});
