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

describe('texto normal de la dirección de arte v3 (≥ 4.5:1)', () => {
  const pares: [string, string][] = [
    // Botón principal negro, acento rojo y su hover
    ['color-white', 'color-black'], ['color-white', 'color-red'], ['color-white', 'color-red-deep'],
    // Neutros fríos: secundario gris 500 y gris 700 sobre blanco y gris 50
    ['color-gray-500', 'color-white'], ['color-gray-500', 'color-gray-50'],
    ['color-gray-700', 'color-white'], ['color-gray-700', 'color-gray-50'],
    ['color-coal', 'color-gray-50'],
    // Bandas de carbón: etiquetas blancas y ayudas en gris 200
    ['color-white', 'color-coal'], ['color-gray-200', 'color-coal'],
    // Rojo sobre blanco y gris 50 (enlaces, palabra en cursiva)
    ['color-red', 'color-white'], ['color-red', 'color-gray-50'],
    // Pie en carbón: créditos en línea clara
    ['color-line', 'color-coal'],
  ];
  for (const [texto, fondo] of pares) {
    it(`${texto} sobre ${fondo}`, () => {
      expect(contraste(texto, fondo)).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe('ronda 2B (≥ 4.5:1)', () => {
  it('frase de la banda y «COCOA»: blanco sobre rojo', () => {
    expect(contraste('color-white', 'color-red')).toBeGreaterThanOrEqual(4.5);
  });
  it('navegación en hover/foco: rojo sobre la píldora blanca opaca', () => {
    expect(tokens['nav-hover-bg']).toBe('var(--color-white)');
    expect(contraste('color-red', 'color-white')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('pie en carbón (≥ 4.5:1)', () => {
  it('lema y marca: blanco sobre carbón', () => {
    expect(contraste('color-white', 'color-coal')).toBeGreaterThanOrEqual(4.5);
  });
  it('créditos: gris 200 sobre carbón', () => {
    expect(contraste('color-gray-200', 'color-coal')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('contornos de control (≥ 3:1, WCAG 1.4.11)', () => {
  it('chip: gris 500 sobre blanco', () => {
    expect(contraste('color-gray-500', 'color-white')).toBeGreaterThanOrEqual(3);
  });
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
