// Reglas de DESIGN.md comprobadas sobre el código: contraste de tokens y
// ningún color ni medida suelta fuera de tokens.css.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const src = path.resolve(import.meta.dirname, '..');
const tokensCss = fs.readFileSync(path.join(src, 'styles', 'tokens.css'), 'utf8');
const tokens = Object.fromEntries(
  [...tokensCss.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]!.trim()]),
);

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminancia = ([r, g, b]: number[]) => {
  const c = [r!, g!, b!].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const contraste = (a: number[], b: number[]) => {
  const [l1, l2] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (l1! + 0.05) / (l2! + 0.05);
};
const color = (nombre: string) => {
  const v = tokens[nombre];
  if (!v || !/^#[0-9a-f]{6}$/i.test(v)) throw new Error(`Token sin color hex: ${nombre}`);
  return rgb(v);
};

describe('contraste de los tokens (≥ 4.5:1 en texto)', () => {
  const pares: [string, string][] = [
    ['color-coal', 'color-white'], ['color-black', 'color-white'], ['color-red', 'color-white'],
    ['color-muted', 'color-white'], ['color-muted', 'color-paper'], ['color-coal', 'color-paper'],
    ['color-coal', 'color-soft'], ['color-white', 'color-coal'], ['color-white', 'color-red'],
    ['color-success', 'color-success-bg'], ['color-info', 'color-info-bg'],
    ['color-warning', 'color-warning-bg'], ['color-error', 'color-error-bg'],
    ['color-neutral', 'color-neutral-bg'],
  ];
  for (const [texto, fondo] of pares) {
    it(`${texto} sobre ${fondo}`, () => {
      expect(contraste(color(texto), color(fondo))).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('el anillo de foco contrasta ≥ 3:1 con el blanco', () => {
    expect(contraste(rgb(tokens['focus-ring']!), color('color-white'))).toBeGreaterThanOrEqual(3);
  });

  it('carbón sobre vidrio (blanco al 68 %) se lee incluso sobre fondo negro', () => {
    const alfa = Number(tokens['glass-surface']!.match(/rgba\(255,\s*255,\s*255,\s*([\d.]+)\)/)![1]);
    const compuesto = [0, 0, 0].map((negro) => Math.round(255 * alfa + negro * (1 - alfa)));
    expect(contraste(color('color-coal'), compuesto)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('sin valores sueltos fuera de tokens.css', () => {
  const archivos: string[] = [];
  const recorrer = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const ruta = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'pruebas') recorrer(ruta); }
      else if (/\.(css|tsx?)$/.test(e.name) && e.name !== 'tokens.css') archivos.push(ruta);
    }
  };
  recorrer(src);

  // Única excepción: la consulta @supports del patrón glass de DESIGN.md §5, en base.css.
  const limpiar = (t: string, archivo: string) =>
    archivo.endsWith('base.css') ? t.replace(/@supports not \(\(backdrop-filter: blur\(1px\)\) or\s*\(-webkit-backdrop-filter: blur\(1px\)\)\)/, '') : t;

  for (const archivo of archivos) {
    it(path.relative(src, archivo), () => {
      const texto = limpiar(fs.readFileSync(archivo, 'utf8'), archivo);
      expect(texto, 'color hexadecimal suelto').not.toMatch(/#[0-9a-f]{3,8}\b(?![\w-])/i);
      expect(texto, 'rgb()/hsl() suelto').not.toMatch(/\b(rgba?|hsla?)\(/);
      expect(texto, 'medida en px suelta').not.toMatch(/\d(\.\d+)?px\b/);
    });
  }

  it('tokens.css se importa una sola vez', () => {
    const importa = /(import\s+['"][^'"]*tokens\.css['"])|(@import[^;]*tokens\.css)/;
    const importaciones = archivos.filter((a) => importa.test(fs.readFileSync(a, 'utf8')));
    expect(importaciones.map((a) => path.relative(src, a))).toEqual(['main.tsx']);
  });
});
