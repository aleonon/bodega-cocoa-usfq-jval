const ORIGEN_FICTICIO = 'https://cocoa.invalid';

/**
 * Solo rutas internas: evita que ?volver= lleve a otro sitio (redirección abierta).
 * Rechaza barras invertidas, caracteres de control y rutas que, ya normalizadas,
 * empiezan por «//» (p. ej. «/..//evil.com» se normaliza a «//evil.com», que el
 * navegador trata como otro sitio) o cambian de origen. Si la rechaza, devuelve
 * `porDefecto` («/» salvo que quien llama pida otra cosa).
 */
export function rutaSegura(volver: string | null, porDefecto = '/'): string {
  // eslint-disable-next-line no-control-regex -- buscar caracteres de control es justo el objetivo
  if (!volver || !volver.startsWith('/') || volver.startsWith('//') || /[\u0000-\u001F\u007F\\]/.test(volver)) {
    return porDefecto;
  }
  try {
    const url = new URL(volver, ORIGEN_FICTICIO);
    const ruta = `${url.pathname}${url.search}${url.hash}`;
    if (url.origin !== ORIGEN_FICTICIO || ruta.startsWith('//') || ruta.includes('\\')) return porDefecto;
    return ruta;
  } catch {
    return porDefecto;
  }
}
