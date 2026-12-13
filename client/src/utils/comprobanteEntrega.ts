// Contenido del comprobante de entrega en PDF (CA-10.3). Función pura: arma QUÉ dice el
// PDF; cómo se dibuja está en descargarPdfEntrega.ts (jsPDF, carga diferida). Solo usa
// datos que el administrador ya ve en admin_requests: nunca series ni costos.
import { fechaHoraEnvio, partesEcuador } from './fechas';

export type DatosComprobante = {
  id: number;
  solicitante: string | null;
  correo: string;
  inicio: string;
  fin: string;
  items: { nombre: string; cantidad: number }[];
  entregadaPor: string | null;
  entregadaEn: string | null;
};

export type ComprobanteEntrega = {
  nombreArchivo: string;
  titulo: string;
  subtitulo: string;
  /** Pares etiqueta / valor, en el orden en que se imprimen. */
  datos: [string, string][];
  columnas: [string, string];
  filas: [string, string][];
  /** Rótulos bajo cada línea de firma. */
  firmas: [string, string];
  pie: string;
};

const SIN_DATO = 'Sin registro';

/**
 * Deja el texto en caracteres que la fuente estándar del PDF (Helvetica, WinAnsi) sí
 * dibuja: rayas y comillas tipográficas pasan a su equivalente simple; lo que no tenga
 * equivalente (emojis, otros alfabetos) se cambia por «?» en vez de salir como basura.
 */
export function textoParaPdf(texto: string): string {
  return texto
    .normalize('NFC')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
    .replace(/[\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/g, '')
    .replace(/[^\n\u0020-\u007E\u00A1-\u00FF]/gu, '?');
}

/** Código corto de la solicitud para el nombre del archivo: «42» → «0042». */
export const codigoCorto = (id: number) => String(id).padStart(4, '0');

export function armarComprobanteEntrega(d: DatosComprobante): ComprobanteEntrega {
  const t = textoParaPdf;
  const fechaArchivo = d.entregadaEn ? partesEcuador(d.entregadaEn).fecha : 'sin-fecha';
  return {
    nombreArchivo: `entrega-${codigoCorto(d.id)}-${fechaArchivo}.pdf`,
    titulo: 'Bodega COCOA',
    subtitulo: `Comprobante de entrega · Solicitud #${d.id}`,
    datos: [
      ['Solicitante', t(d.solicitante?.trim() || 'Sin nombre')],
      ['Correo', t(d.correo)],
      ['Retiro', t(fechaHoraEnvio(d.inicio))],
      ['Devolución', t(fechaHoraEnvio(d.fin))],
      ['Entregado por', t(d.entregadaPor?.trim() || SIN_DATO)],
      ['Fecha y hora de entrega', d.entregadaEn ? t(fechaHoraEnvio(d.entregadaEn)) : SIN_DATO],
    ],
    columnas: ['Equipo', 'Cantidad'],
    filas: d.items.map((i) => [t(i.nombre), String(i.cantidad)]),
    firmas: ['Entrega · COCOA', 'Recibe · solicitante'],
    pie: 'Horas de Ecuador (America/Guayaquil), formato de 24 horas. Todos los equipos de esta lista se marcaron como entregados.',
  };
}
