// Dirección de arte v2 (DESIGN.md §2, §3 y §6): contraste de los pares nuevos y
// fuentes autoalojadas solo en su subconjunto latino. Complementa estilos.test.ts.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const src = path.resolve(import.meta.dirname, '..');
const tokensCss = fs.readFileSync(path.join(src, 'styles', 'tokens.css'), 'utf8');
const tokens = Object.fromEntries(
  [...tokensCss.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]!.trim()]),
);

const color = (nombre: string) => {
  const v = tokens[nombre];
  if (!v || !/^#[0-9a-f]{6}$/i.test(v)) throw new Error(`Token sin color hex: ${nombre}`);
  return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16));
};
const luminancia = (rgb: number[]) => {
  const c = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const contraste = (a: string, b: string) => {
  const [l1, l2] = [luminancia(color(a)), luminancia(color(b))].sort((x, y) => y - x);
  return (l1! + 0.05) / (l2! + 0.05);
};

describe('rojo COCOA sobre fondos oscuros: solo texto grande o gráficos (≥ 3:1)', () => {
  for (const fondo of ['color-black', 'color-coal']) {
    it(`color-red sobre ${fondo}`, () => {
      expect(contraste('color-red', fondo)).toBeGreaterThanOrEqual(3);
    });
  }
});

describe('texto normal de la dirección de arte v2 (≥ 4.5:1)', () => {
  const pares: [string, string][] = [
    // Botón primario negro y botón acento al pasar el puntero
    ['color-white', 'color-black'], ['color-white', 'color-red-deep'],
    // Neutros nuevos: etiquetas en grafito y fondo bruma
    ['color-graphite', 'color-white'], ['color-graphite', 'color-paper'],
    ['color-graphite', 'color-soft'], ['color-graphite', 'color-mist'],
    ['color-coal', 'color-mist'], ['color-muted', 'color-mist'], ['color-muted', 'color-soft'],
    // Detalles rojos sobre fondos claros
    ['color-red', 'color-paper'], ['color-red', 'color-mist'],
    // Pie en carbón: créditos en línea clara
    ['color-line', 'color-coal'],
  ];
  for (const [texto, fondo] of pares) {
    it(`${texto} sobre ${fondo}`, () => {
      expect(contraste(texto, fondo)).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe('fuentes autoalojadas', () => {
  const main = fs.readFileSync(path.join(src, 'main.tsx'), 'utf8');
  const importaciones = [...main.matchAll(/import\s+'(@fontsource\/[^']+)'/g)].map((m) => m[1]!);

  it('solo se importa el subconjunto latino (incluye ñ y tildes)', () => {
    expect(importaciones.length).toBeGreaterThan(0);
    for (const i of importaciones) expect(i).toMatch(/\/latin-\d{3}(-italic)?\.css$/);
  });

  it('la fuente editorial es Instrument Serif, sin University Roman ni Cormorant', () => {
    expect(tokens['font-editorial']).toMatch(/^"Instrument Serif"/);
    expect(tokensCss).not.toMatch(/University Roman"|Cormorant/);
  });

  it('ninguna fuente se pide a un CDN', () => {
    const archivos: string[] = [];
    const recorrer = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const ruta = path.join(dir, e.name);
        if (e.isDirectory()) { if (e.name !== 'pruebas') recorrer(ruta); }
        else if (/\.(css|tsx?)$/.test(e.name)) archivos.push(ruta);
      }
    };
    recorrer(src);
    for (const a of archivos) {
      expect(fs.readFileSync(a, 'utf8'), path.relative(src, a)).not.toMatch(/fonts\.(googleapis|gstatic)\.com|@import\s+url\(/);
    }
  });
});
