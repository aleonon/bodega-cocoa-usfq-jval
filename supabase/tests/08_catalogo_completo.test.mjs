// Catálogo completo del profesor: limpieza (08a) + reemplazo de datos (08), generados por
// scripts/catalogo-completo/generar.mjs. Arma nuestra cadena completa sobre el demo,
// siembra datos de prueba y comprueba que el reemplazo conserva esquema, políticas,
// llaves y permisos, y que el flujo de reservas sigue funcionando con los ids nuevos.
// Necesita datos-profesor/ y data-private/ (no se versionan): sin ellos, se salta.
// Correos de prueba (zz-…), sin datos reales.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { nuevaBase, como, debeFallar, leer, raiz, RUTA_CATALOGO } from './ayudas.mjs';
import {
  CATALOGOS, TABLAS, URL_EJEMPLO, analizar, generarImportacion, generarLimpieza, partirSentencias,
} from '../../scripts/catalogo-completo/generar.mjs';

const RUTA_COMPLETO = path.join(raiz, 'datos-profesor', 'catalogo_completo_estudiantes', 'catalogo.sql');
const hayDatos = fs.existsSync(RUTA_COMPLETO) && fs.existsSync(RUTA_CATALOGO);
const opciones = hayDatos ? {} : { skip: 'faltan datos-profesor/ o data-private/ (no se versionan)' };

const URL_PRUEBA = 'https://prueba-local.supabase.co';
const COMPLETO = CATALOGOS['catalogo.project_url'].filas;
const DEMO = CATALOGOS['demo.project_url'].filas;
const CADENA = ['02_seguridad_catalogo', '03_cuentas', '04_reservas', '05_admin_unico', '06_editar_solicitud',
  '06b_entrega', '06c_notificaciones', '07_cuentas_admin', '07b_calificaciones', '07c_kits_admin'];

const dia = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const t = (n, hhmm) => `${dia(n)}T${hhmm}:00-05:00`;

let db, admin, est;
let sqlCompleto, sqlDemo;
let slugsDemo = [];

/** Script 08 listo para pegar, con la URL ya puesta. */
const conUrl = (script, url = URL_PRUEBA) => script.replace(`'${URL_EJEMPLO}', false)`, `'${url}', false)`);

async function crearUsuario(email) {
  return como(db, 'supabase_auth_admin', null, async () =>
    (await db.query(`insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id`,
      [email])).rows[0].id);
}
const uno = (uid, sql, params = []) =>
  como(db, 'authenticated', uid, async () => (await db.query(sql, params)).rows[0]?.j);
const contar = async (sql) => Number((await db.query(sql)).rows[0].n);
const conteos = async () => Object.fromEntries(await Promise.all(TABLAS.map(async (x) =>
  [x, await contar(`select count(*) n from public.${x}`)])));

/** Lo que el reemplazo NO debe cambiar: políticas, llaves, disparadores, permisos y RLS. */
async function firma() {
  const regs = `array[${TABLAS.map((x) => `'public.${x}'::regclass`).join(', ')}]`;
  const tablas = TABLAS.map((x) => `'${x}'`).join(', ');
  const q = async (sql) => (await db.query(sql)).rows.map((r) => Object.values(r).join(':'));
  return {
    politicas: await q(`select tablename, policyname, permissive, cmd, qual from pg_policies
      where schemaname = 'public' and tablename in (${tablas}) order by 1, 2`),
    llaves: await q(`select conrelid::regclass::text, conname, pg_get_constraintdef(oid) from pg_constraint
      where contype = 'f' and (conrelid = any (${regs}) or confrelid = any (${regs})) order by 1, 2`),
    disparadores: await q(`select tgrelid::regclass::text, tgname from pg_trigger
      where not tgisinternal and tgrelid = any (${regs}) order by 1, 2`),
    permisos: await q(`select grantee, table_name, column_name, privilege_type from information_schema.column_privileges
      where table_schema = 'public' and grantee in ('anon', 'authenticated')
        and table_name in (${tablas}, 'v_catalogo', 'v_kits') order by 1, 2, 3, 4`),
    rls: await q(`select relname, relrowsecurity from pg_class where oid = any (${regs}) order by 1`),
    vistas: await q(`select viewname, definition from pg_views where schemaname = 'public'
      and viewname in ('v_catalogo', 'v_kits', 'admin_requests', 'my_requests') order by 1`),
  };
}

before(async () => {
  if (!hayDatos) return;
  sqlCompleto = fs.readFileSync(RUTA_COMPLETO, 'utf8');
  sqlDemo = fs.readFileSync(RUTA_CATALOGO, 'utf8');
  db = await nuevaBase();
  await db.exec(sqlDemo);
  for (const s of CADENA) await db.exec(leer(`supabase/sql/${s}.sql`));
  await db.query(`insert into public.admin_emails (email) values ('zz-cat-admin@usfq.edu.ec')`);
  admin = await crearUsuario('zz-cat-admin@usfq.edu.ec');
  est = await crearUsuario('zz-cat-est@estud.usfq.edu.ec');
  await como(db, 'authenticated', admin, () => db.query('select public.approve_account($1)', [est]));
});

// ------------------------------------------------------------ generador (sin base)

test('el generador copia los INSERT, descarta DROP/CREATE/políticas/grants y no lleva la URL del demo', opciones, () => {
  for (const [sql, filas] of [[sqlCompleto, COMPLETO], [sqlDemo, DEMO]]) {
    const { esperado } = analizar(sql);
    assert.deepEqual(esperado.filas, filas);
    const salida = generarImportacion(sql);
    const sentencias = partirSentencias(salida).map((s) => s.toLowerCase().replace(/\s+/g, ' '));
    for (const s of sentencias) {
      assert.ok(!/^(drop|truncate|create (table|view|policy|index)|grant|revoke|alter)\b/.test(s), `sentencia prohibida: ${s.slice(0, 80)}`);
      assert.ok(!/\bcascade\b/.test(s.slice(0, 200)) || s.startsWith('insert'), `CASCADE en: ${s.slice(0, 80)}`);
    }
    assert.ok(!/create policy|lectura publica"/i.test(salida.replace(/^--.*$/gm, '')));
    // La única URL es la de ejemplo (el demo trae la de un proyecto real).
    const urls = [...salida.matchAll(/set_config\('[a-z_.]+', '([^']*)'/g)].map((m) => m[1]);
    assert.deepEqual(urls, [URL_EJEMPLO]);
  }
  // Una sentencia desconocida detiene el generador.
  assert.throws(() => generarImportacion(`${sqlDemo}\nalter table public.assets add column x int;`), /no reconozco/);
  assert.throws(() => generarImportacion(sqlDemo.replace('-- products (30 filas)', '-- products (31 filas)')), /30 filas/);
  // Solo se copia la forma exacta: nada de E'…', ON CONFLICT, SELECT, $…$ ni UPDATE/setval con añadidos.
  const ataques = [
    "insert into public.categories (id, name, slug) values (997, E'x\\'', 'y'); grant all on public.assets to anon; --');",
    "insert into public.categories (id, name, slug) select 1, email, 'z' from auth.users;",
    "insert into public.categories (id, name, slug) values (998, 'a', 'b') on conflict (id) do update set name = 'x';",
    "insert into public.categories (id, name, slug) values (999, 'a', lower('B'));",
    "insert into public.categories (id, name, slug) values (999, 'a', 'b'), (1000, 'c');",
    "insert into public.categories (id, name, a$q$) values (999, 'a', 'b'); grant all on public.assets to anon; select $q$;",
    "update public.kits set image_url = 'x', published_on_web = (select true) where image_path is not null;",
    "select setval(pg_get_serial_sequence('public.kits', 'id'), coalesce((select max(id) from public.kits), 0) + 1, false), (select count(*) from public.profiles);",
  ];
  for (const a of ataques) {
    assert.throws(() => generarImportacion(sqlDemo.replace('\ncommit;', `\n${a}\ncommit;`)), Error, a.slice(0, 60));
  }
  // Partir respeta comillas con ; y '' dentro, y $$.
  assert.deepEqual(partirSentencias(`select 'a;b''c'; do $$ begin null; end $$;\n-- fin\n`),
    [`select 'a;b''c'`, 'do $$ begin null; end $$']);
});

// ------------------------------------------------------------ reemplazo en la base

test('con datos de prueba el 08 aborta; tras 08a reemplaza los datos y conserva toda la seguridad', opciones, async () => {
  // Siembra: una solicitud aprobada, un carrito con un equipo y un kit archivado.
  await uno(est, 'select public.add_to_cart($1, null, $2) j', [10, 1]);
  await uno(est, 'select public.set_cart_window($1, $2) j', [t(3, '10:00'), t(3, '12:00')]);
  const r = await como(db, 'authenticated', est, async () =>
    (await db.query(`select public.submit_request('Prueba') j`)).rows[0].j);
  assert.equal(r.ok, true);
  assert.equal((await uno(admin, 'select public.approve_request($1) j', [r.request_id])).ok, true);
  await uno(est, 'select public.add_to_cart($1, null, $2) j', [5, 1]);
  await uno(admin, 'select public.admin_archivar_kit($1, $2) j', [1, true]);
  for (const x of ['cart_items', 'request_items', 'asset_reservations', 'kit_archive']) {
    assert.ok(await contar(`select count(*) n from public.${x}`) > 0, `${x} sembrada`);
  }

  const antes = await firma();
  assert.equal(antes.politicas.length, 8, '7 «lectura publica» + «kits: ocultar archivados»');
  assert.equal(antes.llaves.filter((l) => !l.startsWith('kit_items') && !l.startsWith('products')
    && !l.startsWith('assets') && !l.startsWith('stock_items') && !l.startsWith('product_images')).length, 6,
  'las 5 de 04 más kit_archive');
  const perfiles = await contar('select count(*) n from public.profiles');
  const auditoria = await contar('select count(*) n from public.audit_log');
  const importacion = generarImportacion(sqlCompleto);
  slugsDemo = (await db.query('select slug from public.products')).rows.map((x) => x.slug);

  // Sin URL puesta: aborta sin cambiar nada.
  assert.match(await debeFallar(db.exec(importacion)), /Pon tu Project URL/);
  await db.exec('rollback');
  // Con datos de prueba: aborta y pide 08a.
  const msg = await debeFallar(db.exec(conUrl(importacion)));
  await db.exec('rollback');
  assert.match(msg, /cart_items, request_items, asset_reservations, kit_archive.*08a_limpiar_pruebas/);
  assert.deepEqual(await conteos(), DEMO);

  await db.exec(generarLimpieza());
  for (const x of ['carts', 'cart_items', 'requests', 'request_items', 'asset_reservations', 'stock_reservations', 'kit_archive']) {
    assert.equal(await contar(`select count(*) n from public.${x}`), 0, `${x} vacía`);
  }
  await db.exec(conUrl(importacion));

  assert.deepEqual(await conteos(), COMPLETO);
  assert.deepEqual(await firma(), antes, 'políticas, llaves, disparadores, permisos, RLS y vistas intactos');
  assert.equal(await contar('select count(*) n from public.profiles'), perfiles, 'cuentas intactas');
  assert.equal(await contar('select count(*) n from public.audit_log'), auditoria, 'audit_log intacto');
  assert.equal(await contar(`select count(*) n from public.product_images where url not like '${URL_PRUEBA}/storage/v1/object/public/catalogo/%'`), 0);

  // Secuencias: el siguiente id de cada tabla queda después del máximo.
  for (const x of TABLAS) {
    const s = (await db.query(`select (select max(id) from public.${x}) m, last_value, is_called
      from public.${x}_id_seq`)).rows[0];
    const siguiente = Number(s.last_value) + (s.is_called ? 1 : 0);
    assert.equal(siguiente, Number(s.m) + 1, `secuencia de ${x}`);
  }

  // anon: sin costos ni series; las vistas responden con los casos raros del catálogo.
  await como(db, 'anon', null, async () => {
    assert.match(await debeFallar(db.query('select cost_price from public.assets limit 1')), /permission denied/);
    assert.match(await debeFallar(db.query('select serial_number from public.assets limit 1')), /permission denied/);
    const v = (await db.query(`select count(*)::int n, count(*) filter (where category is null)::int sin_cat,
      count(*) filter (where image_url is null)::int sin_foto from public.v_catalogo`)).rows[0];
    assert.deepEqual(v, { n: 508, sin_cat: 289, sin_foto: 298 });
    const k = (await db.query(`select count(*)::int n, count(*) filter (where jsonb_array_length(items) = 0)::int vacios
      from public.v_kits`)).rows[0];
    assert.deepEqual(k, { n: 81, vacios: 4 });
  });
});

test('con el catálogo nuevo una solicitud sobre una unidad nueva se crea, aprueba, entrega y devuelve', opciones, async () => {
  // Un equipo con serie que no existía en el demo (por slug) y con unidades disponibles.
  assert.equal(slugsDemo.length, 30);
  const p = Number((await db.query(`select a.product_id from public.assets a join public.products pr on pr.id = a.product_id
    where a.status = 'disponible' and pr.slug <> all ($1) group by a.product_id order by a.product_id limit 1`,
  [slugsDemo])).rows[0].product_id);
  await uno(est, 'select public.add_to_cart($1, null, $2) j', [p, 1]);
  await uno(est, 'select public.set_cart_window($1, $2) j', [t(4, '10:00'), t(4, '12:00')]);
  const r = await como(db, 'authenticated', est, async () =>
    (await db.query(`select public.submit_request('Prueba catálogo nuevo') j`)).rows[0].j);
  assert.equal(r.ok, true);
  const unidad = Number((await db.query('select asset_id from public.asset_reservations where request_id = $1', [r.request_id])).rows[0].asset_id);
  assert.equal(Number((await db.query('select product_id from public.assets where id = $1', [unidad])).rows[0].product_id), p,
    'la unidad reservada es del equipo nuevo');
  assert.equal((await uno(admin, 'select public.approve_request($1) j', [r.request_id])).ok, true);
  const marcados = JSON.stringify([{ product_id: p, quantity: 1 }]);
  assert.equal((await uno(admin, 'select public.deliver_request($1, $2::jsonb) j', [r.request_id, marcados])).status, 'en_prestamo');
  assert.equal((await uno(admin, 'select public.return_request($1, $2::jsonb) j', [r.request_id, marcados])).status, 'devuelta');
});

test('crear un kit con el RPC de admin no choca con los ids del profesor', opciones, async () => {
  const k = await uno(admin, 'select public.admin_guardar_kit(null, $1, null, $2::jsonb) j',
    ['Kit de prueba zz', JSON.stringify([{ product_id: 1, quantity: 1 }])]);
  assert.equal(k.id, 82);
  const ki = Number((await db.query('select max(id) m from public.kit_items')).rows[0].m);
  assert.equal(ki, 579);
  // Y la identidad sigue: un insert sin id (como harían otras herramientas) no choca.
  await db.query(`insert into public.categories (name, slug) values ('zz prueba', 'zz-prueba')`);
  assert.equal(await contar(`select id n from public.categories where slug = 'zz-prueba'`), 18);
  await db.query(`delete from public.categories where slug = 'zz-prueba'`);
});

test('marcha atrás: 08a + el 08 regenerado con el demo vuelve a los 30 productos sin tocar la seguridad', opciones, async () => {
  const antes = await firma();
  await db.exec(generarLimpieza());
  await db.exec(conUrl(generarImportacion(sqlDemo)));
  assert.deepEqual(await conteos(), DEMO);
  assert.deepEqual(await firma(), antes);
  // Las fotos usan la URL puesta, no la del proyecto que trae el archivo del demo.
  assert.equal(await contar(`select count(*) n from public.kits
    where image_path is not null and image_url not like '${URL_PRUEBA}/storage/v1/object/public/catalogo/%'`), 0);
});

test('si anon pudiera leer cost_price, el 08 se deshace entero', opciones, async () => {
  const antes = await conteos();
  await db.exec('grant select (cost_price) on public.assets to anon');
  try {
    await db.exec(generarLimpieza());
    const msg = await debeFallar(db.exec(conUrl(generarImportacion(sqlCompleto))));
    await db.exec('rollback');
    assert.match(msg, /anon podría leer assets\.cost_price/);
    assert.deepEqual(await conteos(), antes, 'no cambió nada');
  } finally {
    await db.exec('revoke select (cost_price) on public.assets from anon');
  }
});

test('si authenticated pudiera leer las notas de los lotes, el 08 se deshace entero', opciones, async () => {
  const antes = await conteos();
  await db.exec('grant select (notes) on public.stock_items to authenticated');
  try {
    const msg = await debeFallar(db.exec(conUrl(generarImportacion(sqlCompleto))));
    await db.exec('rollback');
    assert.match(msg, /authenticated podría leer stock_items\.notes/);
    assert.deepEqual(await conteos(), antes);
  } finally {
    await db.exec('revoke select (notes) on public.stock_items from authenticated');
  }
});

test('si v_kits no tiene las columnas esperadas, el 08 no entra', opciones, async () => {
  const base = db;
  db = await nuevaBase();
  try {
    await db.exec(sqlDemo);
    for (const s of ['02_seguridad_catalogo', '03_cuentas', '04_reservas', '07c_kits_admin']) await db.exec(leer(`supabase/sql/${s}.sql`));
    await db.exec(`create or replace view public.v_kits with (security_invoker = true) as
      select k.id, k.name, k.slug, k.description, k.image_url, k.available_count, '[]'::jsonb as items, 1 as extra
        from public.kits k`);
    const msg = await debeFallar(db.exec(conUrl(generarImportacion(sqlCompleto))));
    await db.exec('rollback');
    assert.match(msg, /v_kits no tiene las columnas esperadas/);
    assert.deepEqual(await conteos(), DEMO);
  } finally {
    db = base;
  }
});
