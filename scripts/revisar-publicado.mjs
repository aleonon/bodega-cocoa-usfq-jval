#!/usr/bin/env node
// =====================================================================
//  revisar-publicado.mjs · Bodega COCOA 2.0 · CA-5.1 y CA-5.2
//  Lista de comprobación automática del sitio YA publicado en Render.
//  Solo descarga lo que cualquiera puede ver con el navegador: no necesita
//  credenciales ni dependencias (Node ≥ 22, que trae fetch).
//
//  Qué comprueba:
//    CA-5.1  /, /catalogo, /entrar y una ruta inventada devuelven index.html
//            (regla Rewrite /* → /index.html); los archivos de /assets siguen
//            sirviéndose como JS; el cliente apunta a https://*.supabase.co y no
//            hay URL locales fuera de los valores internos de las librerías.
//    CA-5.2  En TODO el JS publicado (también lo que se carga después):
//            ninguna clave secreta (sb_secret_… ni JWT con role service_role)
//            y ningún nombre de columna interna (cost_price, serial_number).
//
//  Coincidencias esperadas que NO son fallos (se explican en docs/despliegue.md):
//    - Los textos «service_role» y «sb_secret_» aparecen en las guardas que
//      RECHAZAN claves secretas (api/supabase.ts y la propia supabase-js).
//    - «localhost» aparece dentro de react-router y supabase-js como valor
//      interno; no son peticiones. La prueba real es la pestaña Network.
//
//  Uso:  node scripts/revisar-publicado.mjs https://<sitio>.onrender.com
//  Sale con código 0 si todo cumple; 1 si algo falla; 2 si falta la URL.
// =====================================================================

const base = process.argv[2]?.replace(/\/+$/, '');
if (!base || !/^https?:\/\/[^/]+$/.test(base)) {
  console.error('Uso: node scripts/revisar-publicado.mjs https://<sitio>.onrender.com');
  process.exit(2);
}

let fallos = 0;
const bien = (texto) => console.log(`✔ ${texto}`);
const mal = (texto) => { fallos += 1; console.log(`✘ ${texto}`); };
const nota = (texto) => console.log(`  · ${texto}`);

async function pedir(ruta) {
  let r;
  try {
    r = await fetch(base + ruta, { redirect: 'manual' });
  } catch (e) {
    console.error(`\n✘ No se pudo conectar con ${base}${ruta} (${e.cause?.code ?? e.message}). Revisa la URL y tu conexión.`);
    process.exit(1);
  }
  return {
    estado: r.status, tipo: r.headers.get('content-type') ?? '', destino: r.headers.get('location'), texto: await r.text(),
  };
}
const redirige = (r) => r.estado >= 300 && r.estado < 400;
const esIndex = (r) => r.estado === 200 && r.tipo.includes('text/html') && r.texto.includes('id="raiz"');

// ---------------------------------------------------------------- CA-5.1
console.log(`\nCA-5.1 · rutas del cliente en ${base}`);
const inicio = await pedir('/');
if (redirige(inicio)) {
  // Render pasa http → https (y un dominio propio puede pasar a www): no es un fallo de la regla.
  console.log(`✘ ${base}/ redirige (${inicio.estado}) a ${inicio.destino}. Vuelve a correr el script con esa URL.`);
  process.exit(1);
}
for (const ruta of ['/', '/catalogo', '/entrar', '/ruta-que-no-existe']) {
  const r = ruta === '/' ? inicio : await pedir(ruta);
  if (esIndex(r)) bien(`${ruta} → 200 con index.html`);
  else if (redirige(r)) mal(`${ruta} → ${r.estado} hacia ${r.destino}. La acción de la regla debe ser Rewrite, no Redirect.`);
  else mal(`${ruta} → ${r.estado} (${r.tipo || 'sin tipo'}). Falta la regla Rewrite /* → /index.html.`);
}
if (!esIndex(inicio)) {
  console.log('\nSin index.html no se puede revisar el código publicado.');
  process.exit(1);
}

// Descarga el JS de entrada y, siguiendo sus import(), todos los demás.
// Vite los nombra como assets/X.js (index.html y lista de precarga) o ./X.js dentro
// de import(), con comillas dobles, simples o invertidas.
const nombre = /(?:assets\/|["'`]\.\/)([A-Za-z0-9._-]+\.js)/g;
const pendientes = new Set([...inicio.texto.matchAll(nombre)].map((m) => m[1]));
const archivos = new Map();
while (pendientes.size > 0) {
  const [archivo] = pendientes;
  pendientes.delete(archivo);
  if (archivos.has(archivo)) continue;
  const r = await pedir(`/assets/${archivo}`);
  if (r.estado !== 200 || !/javascript/.test(r.tipo)) {
    mal(`/assets/${archivo} → ${r.estado} (${r.tipo || 'sin tipo'}): los archivos deben servirse como JS, no reescribirse.`);
    archivos.set(archivo, '');
    continue;
  }
  archivos.set(archivo, r.texto);
  for (const m of r.texto.matchAll(nombre)) if (!archivos.has(m[1])) pendientes.add(m[1]);
}
const codigo = [...archivos.values()].join('\n');
bien(`${archivos.size} archivos JS descargados (incluidos los que se cargan después)`);

if (/https:\/\/[a-z0-9-]+\.supabase\.co(?![a-z0-9.-])/.test(codigo)) bien('el cliente apunta a https://<ref>.supabase.co');
else mal('no aparece ninguna URL https://<ref>.supabase.co: revisa VITE_SUPABASE_URL en Render.');
if (/http:\/\/[a-z0-9-]+\.supabase\.co(?![a-z0-9.-])/.test(codigo)) mal('la URL de Supabase usa http://: debe ser https://.');
// Valores internos conocidos: «http://localhost» (base de URL de react-router) y
// «http://localhost:9999» (valor por defecto de supabase-js, que se reemplaza con la URL real).
const LOCALES_INTERNAS = new Set(['http://localhost', 'http://localhost:9999']);
const locales = [...codigo.matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?/g)]
  .map((m) => m[0]).filter((u) => !LOCALES_INTERNAS.has(u));
if (locales.length > 0) mal(`URL locales en el código publicado: ${[...new Set(locales)].join(', ')}. Revisa VITE_SUPABASE_URL.`);
else bien('ninguna URL local fuera de los valores internos de las librerías');
const menciones = codigo.match(/localhost/g)?.length ?? 0;
nota(`«localhost» aparece ${menciones} veces como valor interno de react-router y supabase-js; no son peticiones.`);
nota('Confírmalo en el navegador: DevTools → Network, filtra por «localhost»: debe quedar vacío.');

// ---------------------------------------------------------------- CA-5.2
console.log('\nCA-5.2 · claves y datos internos en el código publicado');
const secretas = codigo.match(/sb_secret_[A-Za-z0-9_-]{20,}/g) ?? [];
if (secretas.length === 0) bien('ninguna clave sb_secret_…');
else mal(`${secretas.length} clave(s) sb_secret_… publicadas. Rótala YA en Supabase y cambia la variable en Render.`);

const jwts = codigo.match(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) ?? [];
const roles = jwts.map((t) => {
  try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()).role ?? 'sin rol'; } catch { return 'ilegible'; }
});
if (roles.includes('service_role')) mal('hay un JWT con role service_role publicado. Rótalo YA en Supabase y cambia la variable en Render.');
else bien(`ningún JWT service_role (JWT encontrados: ${roles.length ? roles.join(', ') : 'ninguno; se usa la clave publishable'})`);

const internas = codigo.match(/cost_price|serial_number/g) ?? [];
if (internas.length === 0) bien('ningún cost_price ni serial_number');
else mal(`aparecen columnas internas (${[...new Set(internas)].join(', ')}) en el código publicado.`);
nota('«service_role» y «sb_secret_» aparecen como texto en las guardas que rechazan claves secretas: es lo esperado.');

console.log(fallos === 0 ? '\n✔ Todo cumple.\n' : `\n✘ ${fallos} comprobación(es) fallaron.\n`);
process.exit(fallos === 0 ? 0 : 1);
