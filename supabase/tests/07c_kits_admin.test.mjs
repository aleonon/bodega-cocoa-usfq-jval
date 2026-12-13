// CA-11.1 a CA-11.4 · Kits desde el panel (07c): crear, editar, quitar componentes,
// archivar y restaurar. CA-11.3 usa 04 sin modificarlo. Necesita
// data-private/catalogo_demo.sql (no está en git); sin él, se salta. Correos de prueba.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nuevaBase, como, debeFallar, leer, RUTA_CATALOGO } from './ayudas.mjs';

const hayCatalogo = fs.existsSync(RUTA_CATALOGO);
const opciones = hayCatalogo ? {} : { skip: 'falta data-private/catalogo_demo.sql (no se versiona)' };

const SOPORTES = 5;    // lote de 18
const SOFTBOX = 1;     // lote de 2
const TASCAM = 10;     // 3 unidades con serie
const KIT_IKAN = 5;    // 13×6, 14×3, 19×1 (tres filas: 3 en total)
const SOLO_ADMIN = 'Solo un administrador de COCOA puede hacer esto.';
const CANTIDAD = 'La cantidad de cada equipo debe ser un número entero de 1 a 99.';
const NO_DISPONIBLE = 'Este kit ya no está disponible.';

const dia = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const t = (n, hhmm) => `${dia(n)}T${hhmm}:00-05:00`;

let db, admin, est;

async function crearUsuario(email) {
  return como(db, 'supabase_auth_admin', null, async () =>
    (await db.query(`insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id`,
      [email])).rows[0].id);
}
const j = async (uid, sql, params = []) =>
  como(db, 'authenticated', uid, async () => (await db.query(sql, params)).rows[0]?.j);
const falla = (uid, sql, params = []) =>
  como(db, 'authenticated', uid, () => debeFallar(db.query(sql, params)));
const guardar = (uid, id, nombre, desc, comps) =>
  j(uid, 'select public.admin_guardar_kit($1, $2, $3, $4::jsonb) j', [id, nombre, desc, JSON.stringify(comps)]);
const guardarFalla = (uid, id, nombre, desc, comps) =>
  falla(uid, 'select public.admin_guardar_kit($1, $2, $3, $4::jsonb)', [id, nombre, desc, JSON.stringify(comps)]);
const archivar = (uid, id, si) => j(uid, 'select public.admin_archivar_kit($1, $2) j', [id, si]);
const listar = (uid) => j(uid, 'select public.admin_listar_kits() j');
const componentes = async (id) => (await db.query(
  'select product_id::int, quantity from public.kit_items where kit_id = $1 order by product_id', [id])).rows;
const vKitsAnon = () => como(db, 'anon', null, async () =>
  (await db.query('select id::int, slug from public.v_kits order by id')).rows);
const auditoria = async (accion, id) => (await db.query(
  'select actor_id, details from public.audit_log where action = $1 and target_id = $2 order by id', [accion, String(id)])).rows;

before(async () => {
  if (!hayCatalogo) return;
  db = await nuevaBase();
  await db.exec(fs.readFileSync(RUTA_CATALOGO, 'utf8'));
  await db.exec(leer('supabase/sql/02_seguridad_catalogo.sql'));
  await db.exec(leer('supabase/sql/03_cuentas.sql'));
  await db.exec(leer('supabase/sql/04_reservas.sql'));
  const s07c = leer('supabase/sql/07c_kits_admin.sql');
  await db.exec(s07c);
  await db.exec(s07c); // idempotente
  await db.query(`insert into public.admin_emails (email) values ('zz-kits-admin@usfq.edu.ec')`);
  admin = await crearUsuario('zz-kits-admin@usfq.edu.ec');
  est = await crearUsuario('zz-kits-est@estud.usfq.edu.ec');
  await como(db, 'authenticated', admin, () => db.query('select public.approve_account($1)', [est]));
});

// ------------------------------------------------------------ CA-11.1 crear y editar
test('CA-11.1: crear un kit genera slug único sin tildes y aparece en v_kits', opciones, async () => {
  const a = await guardar(admin, null, '  Kit Entrevista Básica  ', 'Para entrevistas.', [
    { product_id: SOPORTES, quantity: 2 }, { product_id: SOFTBOX, quantity: 1 }]);
  assert.equal(a.slug, 'kit-entrevista-basica');
  const b = await guardar(admin, null, 'Kit entrevista básica', null, [{ product_id: SOPORTES, quantity: 1 }]);
  assert.equal(b.slug, 'kit-entrevista-basica-2');
  assert.ok(a.id > 5 && b.id === a.id + 1, 'los ids siguen a los del profesor');
  const largo = await guardar(admin, null, `${'a'.repeat(59)} b`, null, [{ product_id: SOPORTES, quantity: 1 }]);
  assert.equal(largo.slug, 'a'.repeat(59)); // el corte a 60 no deja guion al final
  assert.deepEqual(await componentes(a.id), [{ product_id: SOFTBOX, quantity: 1 }, { product_id: SOPORTES, quantity: 2 }]);
  const k = (await db.query('select name, description from public.kits where id = $1', [a.id])).rows[0];
  assert.deepEqual(k, { name: 'Kit Entrevista Básica', description: 'Para entrevistas.' });
  assert.ok((await vKitsAnon()).some((x) => x.id === a.id));
  const audit = await auditoria('kit_created', a.id);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actor_id, admin);
});

test('CA-11.1: editar cambia nombre y equipos, conserva el slug y suma repetidos', opciones, async () => {
  const { id } = await guardar(admin, null, 'Kit para editar', null, [{ product_id: SOPORTES, quantity: 1 }]);
  const r = await guardar(admin, id, 'Kit editado', 'Nueva descripción', [
    { product_id: SOPORTES, quantity: 2 }, { product_id: SOPORTES, quantity: 3 }, { product_id: TASCAM, quantity: 1 }]);
  assert.deepEqual(r, { id, slug: 'kit-para-editar' });
  assert.deepEqual(await componentes(id), [{ product_id: SOPORTES, quantity: 5 }, { product_id: TASCAM, quantity: 1 }]);
  const audit = await auditoria('kit_updated', id);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].details.antes.nombre, 'Kit para editar');
  assert.equal(audit[0].details.antes.componentes[0].source, 'admin'); // filas anteriores completas
  // La identidad avanzó: un insert sin id no choca con los ids max + 1.
  const libre = (await db.query(`insert into public.kits (name, slug) values ('zz', 'zz-identidad') returning id`)).rows[0].id;
  assert.ok(Number(libre) > id);
  await db.query('delete from public.kits where id = $1', [libre]);
});

test('CA-11.1: quitar un componente lo borra de kit_items', opciones, async () => {
  const { id } = await guardar(admin, null, 'Kit quitar', null, [
    { product_id: SOPORTES, quantity: 1 }, { product_id: TASCAM, quantity: 2 }]);
  await guardar(admin, id, 'Kit quitar', null, [{ product_id: TASCAM, quantity: 2 }]);
  assert.deepEqual(await componentes(id), [{ product_id: TASCAM, quantity: 2 }]);
});

test('CA-11.1: editar un kit del profesor agrupa sus filas por producto', opciones, async () => {
  const antes = await listar(admin);
  const ikan = antes.find((k) => k.id === KIT_IKAN);
  assert.deepEqual(ikan.componentes.map((c) => c.cantidad).sort(), [3, 3, 6]); // 19: tres filas de 1
  await guardar(admin, KIT_IKAN, ikan.nombre, ikan.descripcion,
    ikan.componentes.map((c) => ({ product_id: c.product_id, quantity: c.cantidad })));
  assert.equal((await componentes(KIT_IKAN)).length, 3);
});

// ------------------------------------------------------------ CA-11.4 validaciones
test('CA-11.4: cantidades inválidas, lista vacía, producto inexistente y nombre en blanco', opciones, async () => {
  for (const q of [0, -1, 1.5, 2.0001, '2', 100, 1e2, null]) {
    assert.equal(await guardarFalla(admin, null, 'Kit malo', null, [{ product_id: SOPORTES, quantity: q }]), CANTIDAD, `cantidad ${q}`);
  }
  assert.equal(await guardarFalla(admin, null, 'Kit malo', null,
    [{ product_id: SOPORTES, quantity: 60 }, { product_id: SOPORTES, quantity: 40 }]), CANTIDAD);
  assert.equal(await guardarFalla(admin, null, 'Kit malo', null, []), 'Agrega al menos un equipo al kit.');
  assert.equal(await guardarFalla(admin, null, 'Kit malo', null, [{ product_id: 999999, quantity: 1 }]),
    'Uno de los equipos ya no existe en el catálogo.');
  for (const p of ['x', -5, 1.5, 12345678901234567890]) {
    assert.equal(await guardarFalla(admin, null, 'Kit malo', null, [{ product_id: p, quantity: 1 }]),
      'Hay un equipo que no es válido.', `producto ${p}`);
  }
  assert.equal(await guardarFalla(admin, null, 'Kit malo', null, [{ product_id: 0, quantity: 1 }]),
    'Uno de los equipos ya no existe en el catálogo.');
  assert.equal(await guardarFalla(admin, null, ' \t ', null, [{ product_id: SOPORTES, quantity: 1 }]),
    'Escribe el nombre del kit.');
  assert.equal(await guardarFalla(admin, 999999, 'Kit', null, [{ product_id: SOPORTES, quantity: 1 }]),
    'No encontramos ese kit.');
  assert.equal((await db.query(`select count(*)::int n from public.kits where name = 'Kit malo'`)).rows[0].n, 0);
});

test('CA-11.4: un estudiante y anon no pueden usar las funciones de kits', opciones, async () => {
  assert.equal(await guardarFalla(est, null, 'Kit', null, [{ product_id: SOPORTES, quantity: 1 }]), SOLO_ADMIN);
  assert.equal(await falla(est, 'select public.admin_archivar_kit(1, true)'), SOLO_ADMIN);
  assert.equal(await falla(est, 'select public.admin_listar_kits()'), SOLO_ADMIN);
  for (const sql of ['select public.admin_listar_kits()', 'select public.admin_archivar_kit(1, true)',
    `select public.admin_guardar_kit(null, 'Kit', null, '[{"product_id": 5, "quantity": 1}]'::jsonb)`]) {
    const m = await como(db, 'anon', null, () => debeFallar(db.query(sql)));
    assert.match(m, /permission denied/);
  }
  // Nadie escribe directo en las tablas del catálogo ni en el archivado.
  assert.match(await falla(admin, `insert into public.kit_archive (kit_id) values (1)`), /permission denied/);
  assert.match(await falla(admin, `update public.kits set name = 'x' where id = 1`), /permission denied/);
});

test('CA-11.4: la lista del administrador no trae campos de tienda', opciones, async () => {
  const lista = await listar(admin);
  assert.ok(lista.length >= 5);
  for (const k of lista) {
    for (const campo of ['discount_pct', 'legacy_carts_count', 'available_count']) assert.equal(k[campo], undefined);
  }
});

// ------------------------------------------------------------ CA-11.2 archivar
test('CA-11.2: archivar oculta el kit de v_kits, lo saca de los carritos y no se puede pedir', opciones, async () => {
  const { id } = await guardar(admin, null, 'Kit para archivar', null, [{ product_id: SOPORTES, quantity: 1 }]);
  await j(est, 'select public.add_to_cart(null, $1, 1) j', [id]);
  await archivar(admin, id, true);

  assert.equal((await vKitsAnon()).some((x) => x.id === id), false);
  const vistoEst = await como(db, 'authenticated', est, async () =>
    (await db.query('select id from public.v_kits where id = $1', [id])).rows);
  assert.equal(vistoEst.length, 0);
  assert.equal((await db.query('select count(*)::int n from public.cart_items where kit_id = $1', [id])).rows[0].n, 0);
  assert.equal(await falla(est, 'select public.add_to_cart(null, $1, 1)', [id]), NO_DISPONIBLE);
  assert.equal((await listar(admin)).find((k) => k.id === id).archivado, true);
  assert.equal(await falla(admin, 'select public.admin_archivar_kit($1, true)', [id]), 'Ese kit ya estaba archivado.');
  assert.equal((await auditoria('kit_archived', id))[0].details.quitado_de_carritos, 1);

  await archivar(admin, id, false);
  assert.ok((await vKitsAnon()).some((x) => x.id === id));
  await j(est, 'select public.add_to_cart(null, $1, 1) j', [id]);
  await j(est, 'select public.remove_from_cart(null, $1) j', [id]);
  assert.equal((await auditoria('kit_restored', id)).length, 1);
});

// ------------------------------------------------------------ CA-11.3 solicitudes previas
test('CA-11.3: editar o archivar un kit no cambia las solicitudes ya enviadas', opciones, async () => {
  const { id } = await guardar(admin, null, 'Kit con solicitud', null, [
    { product_id: SOPORTES, quantity: 2 }, { product_id: TASCAM, quantity: 1 }]);
  await j(est, 'select public.add_to_cart(null, $1, 1) j', [id]);
  await j(est, 'select public.set_cart_window($1, $2) j', [t(4, '10:00'), t(4, '12:00')]);
  const enviada = await j(est, 'select public.submit_request($1) j', ['Proyecto de clase']);
  const reqId = enviada.request_id ?? enviada.id;
  assert.ok(reqId, `submit_request devolvió ${JSON.stringify(enviada)}`);
  const items = async () => (await db.query(
    'select product_id::int, quantity from public.request_items where request_id = $1 order by product_id', [reqId])).rows;
  const antes = await items();
  assert.deepEqual(antes, [{ product_id: SOPORTES, quantity: 2 }, { product_id: TASCAM, quantity: 1 }]);

  await guardar(admin, id, 'Kit con solicitud', null, [{ product_id: SOFTBOX, quantity: 1 }]);
  assert.deepEqual(await items(), antes);
  await archivar(admin, id, true);
  assert.deepEqual(await items(), antes);
  const st = (await db.query('select status from public.requests where id = $1', [reqId])).rows[0].status;
  assert.equal(st, 'pendiente');
});
