// Dibuja y descarga el comprobante de entrega (CA-10.3). jsPDF se importa de forma
// diferida: solo lo baja el navegador del administrador cuando genera un PDF, y no
// pesa en el paquete inicial. El contenido lo arma armarComprobanteEntrega (pura).
import type { ComprobanteEntrega } from './comprobanteEntrega';

// A4 en milímetros.
const ANCHO = 210;
const ALTO = 297;
const MARGEN = 20;
const UTIL = ANCHO - 2 * MARGEN;
const COL_CANTIDAD = 30;
const LINEA = 6;
// Colores de tokens.css en RGB (jsPDF no lee CSS): --color-coal y --color-muted.
const CARBON: [number, number, number] = [30, 30, 30];
const GRIS: [number, number, number] = [102, 99, 93];

/** Dibuja el comprobante y devuelve el documento de jsPDF, sin descargarlo (se prueba aparte). */
export async function dibujarPdfEntrega(c: ComprobanteEntrega) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setProperties({ title: `${c.titulo} · ${c.subtitulo}`, creator: 'Bodega COCOA' });
  doc.setTextColor(...CARBON);
  doc.setDrawColor(...CARBON);

  let y = MARGEN + 4;
  const saltoSiHaceFalta = (alto: number) => {
    if (y + alto > ALTO - MARGEN) {
      doc.addPage();
      y = MARGEN + 4;
    }
  };

  // Encabezado
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text(c.titulo, MARGEN, y);
  y += 8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.text(c.subtitulo, MARGEN, y);
  y += 4;
  doc.setLineWidth(0.6);
  doc.line(MARGEN, y, ANCHO - MARGEN, y);
  y += 9;

  // Datos de la entrega
  doc.setFontSize(11);
  for (const [etiqueta, valor] of c.datos) {
    const lineas: string[] = doc.splitTextToSize(valor, UTIL - 55);
    saltoSiHaceFalta(lineas.length * LINEA);
    doc.setFont('helvetica', 'bold');
    doc.text(`${etiqueta}:`, MARGEN, y);
    doc.setFont('helvetica', 'normal');
    doc.text(lineas, MARGEN + 55, y);
    y += lineas.length * LINEA;
  }
  y += 4;

  // Tabla de equipos
  const cabecera = () => {
    doc.setFont('helvetica', 'bold');
    doc.text(c.columnas[0], MARGEN, y);
    doc.text(c.columnas[1], ANCHO - MARGEN, y, { align: 'right' });
    y += 2;
    doc.setLineWidth(0.3);
    doc.line(MARGEN, y, ANCHO - MARGEN, y);
    y += LINEA;
    doc.setFont('helvetica', 'normal');
  };
  saltoSiHaceFalta(3 * LINEA);
  cabecera();
  for (const [equipo, cantidad] of c.filas) {
    const lineas: string[] = doc.splitTextToSize(equipo, UTIL - COL_CANTIDAD);
    if (y + lineas.length * LINEA > ALTO - MARGEN) {
      doc.addPage();
      y = MARGEN + 4;
      cabecera();
    }
    doc.text(lineas, MARGEN, y);
    doc.text(cantidad, ANCHO - MARGEN, y, { align: 'right' });
    y += lineas.length * LINEA;
  }
  doc.setLineWidth(0.3);
  doc.line(MARGEN, y - LINEA + 2, ANCHO - MARGEN, y - LINEA + 2);

  // Firmas: dos líneas lado a lado.
  y += 26;
  saltoSiHaceFalta(30);
  const anchoFirma = (UTIL - 20) / 2;
  doc.setLineWidth(0.3);
  c.firmas.forEach((rotulo, i) => {
    const x = MARGEN + i * (anchoFirma + 20);
    doc.line(x, y, x + anchoFirma, y);
    doc.setFontSize(10);
    doc.text(rotulo, x, y + 5);
  });
  y += 16;

  // Pie
  doc.setFontSize(9);
  doc.setTextColor(...GRIS);
  const pie: string[] = doc.splitTextToSize(c.pie, UTIL);
  saltoSiHaceFalta(pie.length * 5);
  doc.text(pie, MARGEN, y);
  return doc;
}

/** Dibuja el comprobante y lo descarga con su nombre (entrega-<código>-<fecha>.pdf). */
export async function descargarPdfEntrega(c: ComprobanteEntrega): Promise<void> {
  const doc = await dibujarPdfEntrega(c);
  doc.save(c.nombreArchivo);
}
