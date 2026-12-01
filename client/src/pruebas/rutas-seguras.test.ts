import { describe, expect, it } from 'vitest';
import { rutaSegura } from '../utils/rutas';

describe('rutaSegura (?volver=)', () => {
  it('acepta rutas internas con búsqueda', () => {
    expect(rutaSegura('/catalogo/tascam-dr-40')).toBe('/catalogo/tascam-dr-40');
    expect(rutaSegura('/catalogo?q=tascam')).toBe('/catalogo?q=tascam');
  });
  it('rechaza todo lo que pueda salir del sitio', () => {
    for (const v of [null, '', 'https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example',
      '/\n/evil.example', '/\r/evil.example', 'javascript:alert(1)', 'catalogo']) {
      expect(rutaSegura(v), String(v)).toBe('/catalogo');
    }
  });
});
