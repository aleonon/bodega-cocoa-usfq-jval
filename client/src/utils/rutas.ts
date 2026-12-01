/** Solo rutas internas: evita que ?volver= lleve a otro sitio (redirección abierta). */
export function rutaSegura(volver: string | null): string {
  if (volver && volver.startsWith('/') && !volver.startsWith('//') && !volver.startsWith('/\\')) return volver;
  return '/catalogo';
}
