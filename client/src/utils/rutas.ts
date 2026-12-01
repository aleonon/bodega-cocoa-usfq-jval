const ORIGEN_FICTICIO = 'https://cocoa.invalid';

/**
 * Solo rutas internas: evita que ?volver= lleve a otro sitio (redirección abierta).
 * Rechaza «//», barras invertidas y caracteres de control (p. ej. «/\t/evil.com», que
 * el navegador interpreta como «//evil.com») y comprueba que el origen no cambie.
 */
export function rutaSegura(volver: string | null): string {
  // eslint-disable-next-line no-control-regex -- buscar caracteres de control es justo el objetivo
  if (!volver || !volver.startsWith('/') || /[\u0000-\u001F\u007F\\]/.test(volver)) return '/catalogo';
  try {
    const url = new URL(volver, ORIGEN_FICTICIO);
    if (url.origin !== ORIGEN_FICTICIO) return '/catalogo';
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '/catalogo';
  }
}
