// CA-3.1 a CA-3.9 (salvo la concurrencia real de CA-3.6) y CA-4.1 a CA-4.7.
// Carrito, solicitudes y retención de inventario sobre el catálogo del profesor.
// Necesita data-private/catalogo_demo.sql (no está en git); sin él, se salta.
// PGlite es una sola conexión: aquí todo ocurre en secuencia. La concurrencia
// real se prueba con scripts/probar-concurrencia.mjs contra el proyecto real.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nuevaBase, como, debeFallar, leer, RUTA_CATALOGO } from './ayudas.mjs';

const hayCatalogo = fs.existsSync(RUTA_CATALOGO);
const opciones = hayCatalogo ? {} : { skip: 'falta data-private/catalogo_demo.sql (no se versiona)' };

// Productos del demo usados en las pruebas.
const TASCAM = 10;     // 3 unidades con serie
const OCULUS = 18;     // 1 unidad con serie
const ATOMOS_HDD = 3;  // 2 unidades con serie
const FOTOMETRO = 8;   // 2 unidades con serie
const INSTA360 = 15;   // 1 unidad con serie
const SOPORTES = 5;    // lote de 18 (Avenger Steel Baby Stand)
const SOFTBOX = 1;     // lote de 2
const KIT_Z90 = 1;     // 24 × 1 + 28 × 1
const KIT_GODOX = 3;   // 1×1, 2×2, 9×1, 21×3, 30×3
const KIT_IKAN = 5;    // 13×6, 14×3, 19×1 (tres filas: 3 en total)

const NO_DISPONIBLE = 'Ese equipo ya no está disponible en esas fechas.';
const SOLO_ADMIN = 'Solo un administrador de COCOA puede hacer esto.';
const EN_REVISION = 'Tu cuenta está en revisión; podrás solicitar cuando COCOA la habilite.';
const VENCIDO = 'Tu carrito venció. Vuelve a armarlo.';

// Fecha local de Ecuador (UTC−5, sin horario de verano) a n días de hoy.
const dia = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const t = (n, hhmm) => `${dia(n)}T${hhmm}:00-05:00`;
const W = [t(3, '10:00'), t(3, '12:00')];   // ventana principal
const W_CONTIGUA = [t(3, '12:00'), t(3, '14:00')];
const W_SOLAPA = [t(3, '11:00'), t(3, '13:00')];

let db;
let idAdmin, est1, est2, est3, est4, estPend;

// ------------------------------------------------------------ utilidades
async function crearUsuario(email) {
  return como(db, 'supabase_auth_admin', null, async () =>
    (await db.query(`insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id`,
      [email])).rows[0].id);
}
const filas = async (uid, sql, params = []) =>
  como(db, 'authenticated', uid, async () => (await db.query(sql, params)).rows);
const uno = async (uid, sql, params = []) => (await filas(uid, sql, params))[0]?.j;
const falla = (uid, sql, params = []) =>
  como(db, 'authenticated', uid, () => debeFallar(db.query(sql, params)));
const contar = async (sql, params = []) => (await db.query(sql, params)).rows[0].n;

const agregar = (uid, producto, kit, cantidad) =>
  uno(uid, 'select public.add_to_cart($1, $2, $3) j', [producto, kit, cantidad]);
const ventana = (uid, [ini, fin]) => uno(uid, 'select public.set_cart_window($1, $2) j', [ini, fin]);
const enviar = (uid, proposito = 'Proyecto de clase') =>
  uno(uid, 'select public.submit_request($1) j', [proposito]);
const carrito = (uid) => uno(uid, 'select public.get_cart() j');
async function vaciar(uid) {
  const c = (await carrito(uid)).cart;
  for (const i of c?.items ?? []) {
    await uno(uid, 'select public.remove_from_cart($1, $2) j', [i.product_id, i.kit_id]);
  }
}
async function pedir(uid, items, win, proposito) {
  await vaciar(uid);
  for (const [p, k, q] of items) await agregar(uid, p, k, q);
  await ventana(uid, win);
  return enviar(uid, proposito);
}
async function pedirFalla(uid, items, win) {
  await vaciar(uid);
  for (const [p, k, q] of items) await agregar(uid, p, k, q);
  await ventana(uid, win);
  return falla(uid, 'select public.submit_request($1)', ['Proyecto']);
}
const estado = async (id) => (await db.query('select status from public.requests where id = $1', [id])).rows[0].status;
const activas = async (id) => contar(`select (
    (select count(*) from public.asset_reservations where request_id = $1 and active)
  + (select coalesce(sum(quantity), 0) from public.stock_reservations where request_id = $1 and active))::int n`, [id]);
const totalSolicitudes = () => contar('select count(*)::int n from public.requests');
const libres = async (uid, producto, [ini, fin]) =>
  (await filas(uid, 'select * from public.get_availability($1, $2, $3)', [[producto], ini, fin]))[0].free_units;

before(async () => {
  if (!hayCatalogo) return;
  db = await nuevaBase();
  await db.exec(fs.readFileSync(RUTA_CATALOGO, 'utf8'));
  await db.exec(leer('supabase/sql/02_seguridad_catalogo.sql'));
  await db.exec(leer('supabase/sql/03_cuentas.sql'));
  await db.exec(leer('supabase/sql/04_reservas.sql'));
  await db.exec(leer('supabase/sql/04_reservas.sql')); // idempotente

  await db.query(`insert into public.admin_emails (email) values ('zz-prueba-admin@usfq.edu.ec')`);
  idAdmin = await crearUsuario('zz-prueba-admin@usfq.edu.ec');
  est1 = await crearUsuario('zz-est1@estud.usfq.edu.ec');
  est2 = await crearUsuario('zz-est2@estud.usfq.edu.ec');
  est3 = await crearUsuario('zz-est3@estud.usfq.edu.ec');
  est4 = await crearUsuario('zz-docente4@usfq.edu.ec');
  estPend = await crearUsuario('zz-pendiente@estud.usfq.edu.ec');
  await como(db, 'authenticated', idAdmin, async () => {
    for (const id of [est1, est2, est3, est4]) await db.query('select public.approve_account($1)', [id]);
  });
});

// ------------------------------------------------------------ modelo y parámetros
test('orden catálogo → 02 → 03 → 04 → 04 carga y crea todas las tablas con RLS', opciones, async () => {
  const r = await db.query(`select c.relname, c.relrowsecurity from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = any($1) order by 1`,
  [['app_settings', 'carts', 'cart_items', 'requests', 'request_items', 'asset_reservations', 'stock_reservations']]);
  assert.equal(r.rows.length, 7);
  for (const f of r.rows) assert.equal(f.relrowsecurity, true, `${f.relname} sin RLS`);
});

test('app_settings: cart_minutes = 60; los SUPUESTO están desactivados; anon los lee', opciones, async () => {
  const r = await como(db, 'anon', null, async () =>
    (await db.query('select key, value, description from public.app_settings')).rows);
  const m = Object.fromEntries(r.map((x) => [x.key, x]));
  assert.equal(m.cart_minutes.value, 60);
  const supuestos = r.filter((x) => x.description.startsWith('SUPUESTO'));
  assert.deepEqual(supuestos.map((x) => x.key).sort(),
    ['blocked_dates', 'max_duration_days', 'pickup_weekdays', 'return_first_time', 'return_last_time']);
  for (const s of supuestos) assert.equal(s.value, null, `${s.key} debería estar desactivado`);
});

// ------------------------------------------------------------ CA-1.4
test('CA-1.4: una cuenta pendiente no usa el carrito y el carrito no cambia', opciones, async () => {
  assert.equal(await falla(estPend, 'select public.add_to_cart($1, null, 1)', [TASCAM]), EN_REVISION);
  assert.equal(await falla(estPend, 'select public.get_cart()'), EN_REVISION);
  assert.equal(await falla(estPend, `select public.submit_request('x')`), EN_REVISION);
  assert.equal(await falla(estPend, 'select * from public.get_availability($1, $2, $3)', [[TASCAM], ...W]), EN_REVISION);
  assert.equal(await contar('select count(*)::int n from public.carts where user_id = $1', [estPend]), 0);
});

// ------------------------------------------------------------ CA-3.1
test('CA-3.1: agrega 2 de 3 y no puede llegar a 4', opciones, async () => {
  const r = await agregar(est1, TASCAM, null, 2);
  assert.equal(r.cart.items[0].quantity, 2);
  assert.equal(r.cart.items[0].name, 'Grabadora portátil Tascam DR-05');
  assert.equal(await falla(est1, 'select public.add_to_cart($1, null, 2)', [TASCAM]),
    'Solo hay 3 unidades de este equipo.');
  assert.equal((await carrito(est1)).cart.items[0].quantity, 2);
  assert.equal(await falla(est1, 'select public.add_to_cart($1, null, 2)', [OCULUS]),
    'Solo hay 1 unidad de este equipo.');
  assert.equal(await falla(est1, 'select public.add_to_cart(null, $1, 3)', [KIT_GODOX]),
    'Solo hay 2 unidades de este kit.');
  assert.equal(await falla(est1, 'select public.add_to_cart($1, $2, 1)', [TASCAM, KIT_Z90]), 'Elige un equipo o un kit.');
  assert.equal(await falla(est1, 'select public.add_to_cart($1, null, 0)', [TASCAM]), 'La cantidad debe ser al menos 1.');
  assert.equal((await carrito(est1)).cart.items.length, 1);
});

test('agregar al carrito NO reserva', opciones, async () => {
  assert.equal(await contar('select count(*)::int n from public.asset_reservations'), 0);
  assert.equal(await contar('select count(*)::int n from public.stock_reservations'), 0);
  assert.equal(await libres(est2, TASCAM, W), 3);
});

// ------------------------------------------------------------ CA-3.2
test('CA-3.2: un carrito de más de 60 minutos se abre vacío con aviso', opciones, async () => {
  await agregar(est2, OCULUS, null, 1);
  const c = (await carrito(est2)).cart;
  assert.equal(new Date(c.expires_at) - new Date(c.created_at), 60 * 60_000);
  await db.query(`update public.carts set created_at = now() - interval '61 minutes',
                  expires_at = now() - interval '1 minute' where user_id = $1`, [est2]);
  assert.deepEqual(await carrito(est2), { cart: null, aviso: VENCIDO });
  assert.equal(await contar('select count(*)::int n from public.carts where user_id = $1', [est2]), 0);
  assert.deepEqual(await carrito(est2), { cart: null, aviso: null });
});

test('CA-3.2: agregar o enviar con el carrito vencido lo descarta con aviso', opciones, async () => {
  await agregar(est2, OCULUS, null, 1);
  await db.query(`update public.carts set created_at = now() - interval '2 hours',
                  expires_at = now() - interval '1 hour' where user_id = $1`, [est2]);
  const r = await agregar(est2, TASCAM, null, 1);
  assert.equal(r.aviso, VENCIDO);
  assert.deepEqual(r.cart.items.map((i) => i.product_id), [TASCAM]);

  await ventana(est2, W);
  await db.query(`update public.carts set created_at = now() - interval '2 hours',
                  expires_at = now() - interval '1 hour' where user_id = $1`, [est2]);
  const n = await totalSolicitudes();
  assert.deepEqual(await enviar(est2), { ok: false, request_id: null, aviso: VENCIDO });
  assert.equal(await totalSolicitudes(), n);
  assert.equal(await contar('select count(*)::int n from public.carts where user_id = $1', [est2]), 0);
});

// ------------------------------------------------------------ CA-3.3
test('CA-3.3: fin posterior al inicio, inicio futuro y reglas de horario del PRD §4.3', opciones, async () => {
  const casos = [
    [[null, null], 'Elige la fecha y hora de inicio y de fin.'],
    [[t(3, '12:00'), t(3, '10:00')], 'La fecha de fin debe ser posterior a la de inicio.'],
    [[t(3, '10:00'), t(3, '10:00')], 'La fecha de fin debe ser posterior a la de inicio.'],
    [[t(-1, '10:00'), t(-1, '12:00')], 'El inicio debe ser en el futuro.'],
    [[t(3, '10:15'), t(3, '12:00')], 'Elige horas en intervalos de 30 minutos (por ejemplo, 10:00 o 10:30).'],
    [[t(3, '10:00'), t(3, '12:10')], 'Elige horas en intervalos de 30 minutos (por ejemplo, 10:00 o 10:30).'],
    [[t(3, '08:00'), t(3, '12:00')], 'Los retiros son de 08:30 a 17:00 (hora de Ecuador).'],
    [[t(3, '17:30'), t(4, '12:00')], 'Los retiros son de 08:30 a 17:00 (hora de Ecuador).'],
  ];
  for (const [[ini, fin], msg] of casos) {
    assert.equal(await falla(est1, 'select public.set_cart_window($1, $2)', [ini, fin]), msg, `${ini} – ${fin}`);
  }
  // Límites válidos: 08:30 y 17:00; la devolución no tiene horario (SUPUESTO).
  await ventana(est1, [t(3, '08:30'), t(3, '09:00')]);
  await ventana(est1, [t(3, '17:00'), t(4, '07:00')]);
  const r = await ventana(est1, W);
  assert.equal(new Date(r.cart.start_at).toISOString(), new Date(W[0]).toISOString());
});

test('CA-3.3: los parámetros SUPUESTO funcionan si se activan (y se vuelven a desactivar)', opciones, async () => {
  try {
    await db.query(`update public.app_settings set value = $1 where key = 'blocked_dates'`, [JSON.stringify([dia(3)])]);
    assert.equal(await falla(est1, 'select public.set_cart_window($1, $2)', W),
      'Ese día COCOA no atiende (feriado o día bloqueado).');
    await db.query(`update public.app_settings set value = '7' where key = 'max_duration_days'`);
    assert.equal(await falla(est1, 'select public.set_cart_window($1, $2)', [t(4, '10:00'), t(20, '10:00')]),
      'El préstamo no puede durar más de 7 días.');
  } finally {
    await db.query(`update public.app_settings set value = 'null'
                     where key in ('blocked_dates', 'max_duration_days')`);
  }
  await ventana(est1, W);
});

// ------------------------------------------------------------ CA-3.4
test('CA-3.4: disponibilidad por producto en la ventana', opciones, async () => {
  const r = await filas(est1, 'select * from public.get_availability($1, $2, $3)', [[SOPORTES, TASCAM, OCULUS], ...W]);
  assert.deepEqual(r, [
    { product_id: SOPORTES, total_units: 18, free_units: 18 },
    { product_id: TASCAM, total_units: 3, free_units: 3 },
    { product_id: OCULUS, total_units: 1, free_units: 1 },
  ]);
  assert.equal(await falla(est1, 'select * from public.get_availability($1, $2, $3)', [[TASCAM], W[1], W[0]]),
    'La fecha de fin debe ser posterior a la de inicio.');
});

// ------------------------------------------------------------ CA-3.5
let sol1; // est1: Tascam × 2 en W
test('CA-3.5: enviar crea «Pendiente de aprobación», retiene unidades y vacía el carrito', opciones, async () => {
  const r = await enviar(est1, '  Documental de clase  ');
  assert.equal(r.ok, true);
  assert.equal(r.status, 'pendiente');
  sol1 = r.request_id;
  const s = (await db.query('select * from public.requests where id = $1', [sol1])).rows[0];
  assert.equal(s.user_id, est1);
  assert.equal(s.purpose, 'Documental de clase');
  const res = (await db.query(`select asset_id, lower(during) ini, upper(during) fin, active,
      lower_inc(during) li, upper_inc(during) ui from public.asset_reservations where request_id = $1`, [sol1])).rows;
  assert.equal(res.length, 2);
  for (const x of res) {
    assert.equal(x.active, true);
    assert.equal(x.li, true);
    assert.equal(x.ui, false);
    assert.equal(x.ini.toISOString(), new Date(W[0]).toISOString());
  }
  assert.equal(await contar('select count(*)::int n from public.carts where user_id = $1', [est1]), 0);
  assert.equal(await contar(`select count(*)::int n from public.audit_log
    where action = 'request_submitted' and target_id = $1 and actor_id = $2`, [String(sol1), est1]), 1);
  assert.equal(await contar(`select count(*)::int n from public.email_outbox
    where kind = 'request_submitted' and to_role = 'administradores' and (payload->>'request_id')::bigint = $1`, [sol1]), 1);
  const mias = await filas(est1, 'select * from public.my_requests');
  assert.equal(mias.length, 1);
  assert.equal(mias[0].status_label, 'Pendiente de aprobación');
  assert.deepEqual(mias[0].items, [{ product_id: TASCAM, product: 'Grabadora portátil Tascam DR-05', quantity: 2 }]);
  assert.equal(await libres(est2, TASCAM, W), 1);
});

let sol2; // est2: Tascam × 1 en W (la tercera unidad)
test('otra unidad del mismo producto con el mismo horario sí se asigna', opciones, async () => {
  const r = await pedir(est2, [[TASCAM, null, 1]], W);
  assert.equal(r.ok, true);
  sol2 = r.request_id;
  const a = await contar(`select count(distinct asset_id)::int n from public.asset_reservations
                           where request_id in ($1, $2)`, [sol1, sol2]);
  assert.equal(a, 3);
  assert.equal(await libres(est3, TASCAM, W), 0);
});

test('solape rechazado: sin unidades libres no se crea nada y el mensaje nombra el equipo', opciones, async () => {
  const n = await totalSolicitudes();
  for (const win of [W, W_SOLAPA]) {
    const msg = await pedirFalla(est3, [[TASCAM, null, 1]], win);
    assert.equal(msg, `${NO_DISPONIBLE} Equipo: Grabadora portátil Tascam DR-05.`);
  }
  assert.equal(await totalSolicitudes(), n);
  // El carrito sigue intacto para que la persona cambie las fechas.
  assert.equal((await carrito(est3)).cart.items[0].product_id, TASCAM);
});

test('ventanas contiguas [a,b) y [b,c) no chocan', opciones, async () => {
  const r = await pedir(est3, [[TASCAM, null, 3]], W_CONTIGUA);
  assert.equal(r.ok, true);
  assert.equal(await activas(r.request_id), 3);
});

test('la restricción EXCLUDE rechaza un solape directo; una reserva inactiva no bloquea', opciones, async () => {
  const { asset_id: a, request_id: req } = (await db.query(
    'select asset_id, request_id from public.asset_reservations where request_id = $1 limit 1', [sol1])).rows[0];
  const msg = await debeFallar(db.query(`insert into public.asset_reservations (request_id, asset_id, during)
    values ($1, $2, tstzrange($3, $4, '[)'))`, [sol2, a, ...W_SOLAPA]));
  assert.match(msg, /asset_reservations_sin_solape/);
  await db.exec('begin');
  try {
    const r = await db.query(`insert into public.asset_reservations (request_id, asset_id, during, active)
      values ($1, $2, tstzrange($3, $4, '[)'), false) returning id`, [sol2, a, ...W_SOLAPA]);
    // La fila inactiva convive con la activa de la misma unidad en horario solapado.
    assert.equal(await contar(`select count(*)::int n from public.asset_reservations
      where id = $1 and asset_id = $2 and not active`, [r.rows[0].id, a]), 1);
    assert.ok(await contar(`select count(*)::int n from public.asset_reservations
      where asset_id = $1 and active and during && tstzrange($2, $3, '[)')`, [a, ...W_SOLAPA]) >= 1);
  } finally {
    await db.exec('rollback');
  }
  assert.equal(req, sol1);
});

// ------------------------------------------------------------ CA-3.7
test('CA-3.7: si un ítem no alcanza no se crea nada (todo o nada) y se nombra el equipo', opciones, async () => {
  const n = await totalSolicitudes();
  const msg = await pedirFalla(est4, [[OCULUS, null, 1], [TASCAM, null, 1]], W);
  assert.equal(msg, `${NO_DISPONIBLE} Equipo: Grabadora portátil Tascam DR-05.`);
  assert.equal(await totalSolicitudes(), n);
  assert.equal(await contar(`select count(*)::int n from public.asset_reservations ar
    join public.assets a on a.id = ar.asset_id where a.product_id = $1`, [OCULUS]), 0);
  assert.equal(await contar('select count(*)::int n from public.request_items where product_id = $1', [OCULUS]), 0);
  await vaciar(est4);
});

// ------------------------------------------------------------ CA-3.8
test('CA-3.8: un kit retiene sus componentes (producto × cantidad × kits)', opciones, async () => {
  const W5 = [t(5, '10:00'), t(5, '12:00')];
  const r = await pedir(est4, [[null, KIT_Z90, 1], [null, KIT_IKAN, 1]], W5);
  assert.equal(r.ok, true);
  const items = (await db.query(`select product_id, quantity from public.request_items
    where request_id = $1 order by product_id`, [r.request_id])).rows;
  assert.deepEqual(items, [
    { product_id: 13, quantity: 6 }, { product_id: 14, quantity: 3 },
    { product_id: 19, quantity: 3 }, // tres filas de 1 en kit_items
    { product_id: 24, quantity: 1 }, { product_id: 28, quantity: 1 },
  ]);
  assert.equal(await activas(r.request_id), 14);
});

test('CA-3.8: si falta un componente del kit, no se envía', opciones, async () => {
  const W5b = [t(5, '14:00'), t(5, '16:00')];
  const otra = await pedir(est1, [[SOFTBOX, null, 1]], W5b); // deja 1 de 2 Softbox
  assert.equal(otra.ok, true);
  const n = await totalSolicitudes();
  const msg = await pedirFalla(est2, [[null, KIT_GODOX, 2]], W5b);
  assert.equal(msg, `${NO_DISPONIBLE} Equipo: 2 x 23.6 x 35.4" Softbox.`);
  assert.equal(await totalSolicitudes(), n);
  const r = await pedir(est2, [[null, KIT_GODOX, 1]], W5b);
  assert.equal(r.ok, true);
  assert.equal(await activas(r.request_id), 1 + 2 + 1 + 3 + 3);
});

// ------------------------------------------------------------ CA-3.9
test('CA-3.9: un lote de 18 no acepta solicitudes solapadas que sumen más de 18', opciones, async () => {
  const W6 = [t(6, '10:00'), t(6, '12:00')];
  assert.equal((await pedir(est1, [[SOPORTES, null, 10]], W6)).ok, true);
  assert.equal((await pedir(est2, [[SOPORTES, null, 8]], W6)).ok, true);
  assert.equal(await libres(est3, SOPORTES, W6), 0);
  const msg = await pedirFalla(est3, [[SOPORTES, null, 1]], [t(6, '11:00'), t(6, '13:00')]);
  assert.equal(msg, `${NO_DISPONIBLE} Equipo: Avenger Steel Baby Stand.`);
  // Contiguo: sí cabe.
  assert.equal((await pedir(est3, [[SOPORTES, null, 18]], [t(6, '12:00'), t(6, '14:00')])).ok, true);
  const suma = await contar(`select coalesce(sum(quantity), 0)::int n from public.stock_reservations
    where active and during && tstzrange($1, $2, '[)')`, W6);
  assert.equal(suma, 18);
});

test('solo se reservan unidades «disponible»', opciones, async () => {
  const W8 = [t(8, '10:00'), t(8, '12:00')];
  const id = (await db.query('select min(id) id from public.assets where product_id = $1', [ATOMOS_HDD])).rows[0].id;
  // El carrito se arma con las 2 unidades; luego una pasa a mantenimiento.
  await vaciar(est3);
  await agregar(est3, ATOMOS_HDD, null, 2);
  await ventana(est3, W8);
  await db.query(`update public.assets set status = 'mantenimiento' where id = $1`, [id]);
  try {
    assert.equal(await libres(est3, ATOMOS_HDD, W8), 1);
    const msg = await falla(est3, 'select public.submit_request(null)');
    assert.equal(msg, `${NO_DISPONIBLE} Equipo: Atomos Disco duro Mastercaddy 4k.`);
    assert.equal(await falla(est3, 'select public.add_to_cart($1, null, 1)', [ATOMOS_HDD]),
      'Solo hay 1 unidad de este equipo.');
    const r = await pedir(est3, [[ATOMOS_HDD, null, 1]], W8);
    const asignada = (await db.query('select asset_id from public.asset_reservations where request_id = $1',
      [r.request_id])).rows[0].asset_id;
    assert.notEqual(asignada, id);
    await como(db, 'authenticated', idAdmin, () => db.query(`select public.reject_request($1, 'Prueba de estado')`, [r.request_id]));
  } finally {
    await db.query(`update public.assets set status = 'disponible' where id = $1`, [id]);
  }
});

// ------------------------------------------------------------ acceso
test('CA-4.1: el administrador ve solicitante, fechas e ítems en admin_requests', opciones, async () => {
  const r = await filas(idAdmin, 'select * from public.admin_requests where id = $1', [sol1]);
  assert.equal(r.length, 1);
  assert.equal(r[0].requester_email, 'zz-est1@estud.usfq.edu.ec');
  assert.equal(r[0].status_label, 'Pendiente de aprobación');
  assert.equal(new Date(r[0].start_at).toISOString(), new Date(W[0]).toISOString());
  assert.equal(new Date(r[0].end_at).toISOString(), new Date(W[1]).toISOString());
  assert.deepEqual(r[0].items, [{ product_id: TASCAM, product: 'Grabadora portátil Tascam DR-05', quantity: 2 }]);
  assert.ok((await filas(idAdmin, 'select count(*)::int n from public.admin_requests'))[0].n >= 8);
  assert.equal((await filas(est1, 'select count(*)::int n from public.admin_requests'))[0].n, 0);
});

test('cada persona ve solo lo suyo (solicitudes, ítems, reservas, carrito)', opciones, async () => {
  for (const tabla of ['requests', 'my_requests']) {
    const r = await filas(est2, `select * from public.${tabla}`);
    assert.ok(r.length > 0);
    if (tabla === 'requests') for (const x of r) assert.equal(x.user_id, est2);
  }
  const ajenas = await filas(est2, `select count(*)::int n from public.asset_reservations ar
    join public.requests r on r.id = ar.request_id where r.user_id <> $1`, [est2]);
  assert.equal(ajenas[0].n, 0);
  assert.equal((await filas(est2, 'select count(*)::int n from public.request_items where request_id = $1', [sol1]))[0].n, 0);
  await agregar(est1, OCULUS, null, 1);
  assert.equal((await filas(est2, 'select count(*)::int n from public.carts where user_id = $1', [est1]))[0].n, 0);
  assert.equal((await filas(idAdmin, 'select count(*)::int n from public.carts where user_id = $1', [est1]))[0].n, 1);
  await vaciar(est1);
});

test('anon no lee las tablas nuevas ni ejecuta las funciones', opciones, async () => {
  await como(db, 'anon', null, async () => {
    for (const tb of ['carts', 'cart_items', 'requests', 'request_items', 'asset_reservations',
      'stock_reservations', 'admin_requests', 'my_requests']) {
      assert.match(await debeFallar(db.query(`select * from public.${tb}`)), /permission denied/, tb);
    }
    assert.match(await debeFallar(db.query('select public.add_to_cart(1, null, 1)')), /permission denied/);
    assert.match(await debeFallar(db.query('select public.expire_requests()')), /permission denied/);
  });
});

// ------------------------------------------------------------ CA-4.6 y escrituras directas
test('CA-4.6: un estudiante no aprueba ni rechaza', opciones, async () => {
  assert.equal(await falla(est1, 'select public.approve_request($1)', [sol1]), SOLO_ADMIN);
  assert.equal(await falla(est1, `select public.reject_request($1, 'motivo largo')`, [sol2]), SOLO_ADMIN);
  assert.equal(await estado(sol1), 'pendiente');
  assert.equal(await estado(sol2), 'pendiente');
});

test('nadie hace UPDATE, INSERT ni DELETE directo de solicitudes, reservas ni carrito', opciones, async () => {
  for (const uid of [est1, idAdmin]) {
    await como(db, 'authenticated', uid, async () => {
      const sentencias = [
        [`update public.requests set status = 'aprobada' where id = $1`, [sol1]],
        [`update public.asset_reservations set active = false where request_id = $1`, [sol1]],
        [`update public.stock_reservations set active = false`, []],
        [`delete from public.requests where id = $1`, [sol1]],
        [`insert into public.requests (user_id, start_at, end_at) values ($1, now() + interval '1 day', now() + interval '2 days')`, [uid]],
        [`insert into public.carts (user_id, expires_at) values ($1, now() + interval '1 hour')`, [uid]],
        [`update public.app_settings set value = '5' where key = 'cart_minutes'`, []],
      ];
      for (const [sql, p] of sentencias) assert.match(await debeFallar(db.query(sql, p)), /permission denied/, sql);
    });
  }
  assert.equal(await estado(sol1), 'pendiente');
});

test('segunda y tercera barrera: RLS y el trigger bloquean el UPDATE aunque hubiera GRANT de más', opciones, async () => {
  await db.exec('grant update on public.requests, public.asset_reservations to authenticated');
  try {
    // Con GRANT de más pero sin política de UPDATE, RLS no deja tocar ninguna fila.
    const n = await como(db, 'authenticated', est1, async () =>
      (await db.query(`update public.requests set status = 'aprobada' where id = $1`, [sol1])).affectedRows);
    assert.equal(n, 0);
  } finally {
    await db.exec('revoke update on public.requests, public.asset_reservations from authenticated');
  }
  // Con GRANT y además una política permisiva, el trigger sigue bloqueando.
  await db.exec(`grant update on public.requests, public.asset_reservations to authenticated;
    create policy "prueba: update" on public.requests for update to authenticated using (true);
    create policy "prueba: update" on public.asset_reservations for update to authenticated using (true);`);
  try {
    for (const sql of [`update public.requests set status = 'aprobada' where id = $1`,
      `update public.asset_reservations set active = false where request_id = $1`]) {
      assert.equal(await falla(est1, sql, [sol1]),
        'Las solicitudes y reservas solo cambian mediante las funciones de COCOA.');
    }
  } finally {
    await db.exec(`revoke update on public.requests, public.asset_reservations from authenticated;
      drop policy "prueba: update" on public.requests;
      drop policy "prueba: update" on public.asset_reservations;`);
  }
  assert.equal(await estado(sol1), 'pendiente');
});

// ------------------------------------------------------------ CA-4.2
test('CA-4.2: aprobar una pendiente con inicio futuro → aprobada, con audit_log y aviso', opciones, async () => {
  const r = await uno(idAdmin, 'select public.approve_request($1) j', [sol1]);
  assert.deepEqual(r, { ok: true, status: 'aprobada', message: null });
  const s = (await db.query('select * from public.requests where id = $1', [sol1])).rows[0];
  assert.equal(s.status, 'aprobada');
  assert.equal(s.resolved_by, idAdmin);
  assert.ok(s.resolved_at);
  assert.equal(await activas(sol1), 2);
  assert.equal(await contar(`select count(*)::int n from public.audit_log
    where action = 'request_approved' and target_id = $1 and actor_id = $2`, [String(sol1), idAdmin]), 1);
  assert.equal(await contar(`select count(*)::int n from public.email_outbox
    where kind = 'request_approved' and to_email = 'zz-est1@estud.usfq.edu.ec'`), 1);
  assert.equal(await falla(idAdmin, 'select public.approve_request($1)', [sol1]),
    'La solicitud está «aprobada» y no se puede aprobar.');
  assert.equal(await falla(idAdmin, 'select public.approve_request($1)', [999999]), 'No encontramos esa solicitud.');
});

// ------------------------------------------------------------ CA-4.3
test('CA-4.3: rechazar con motivo libera las unidades y otro estudiante puede reservarlas', opciones, async () => {
  for (const m of [null, '', '    ', 'abc']) {
    assert.equal(await falla(idAdmin, 'select public.reject_request($1, $2)', [sol2, m]),
      'Escribe un motivo de al menos 5 caracteres.');
  }
  const r = await uno(idAdmin, `select public.reject_request($1, '  Equipo reservado para clase  ') j`, [sol2]);
  assert.deepEqual(r, { ok: true, status: 'rechazada', message: null });
  const s = (await db.query('select * from public.requests where id = $1', [sol2])).rows[0];
  assert.equal(s.status, 'rechazada');
  assert.equal(s.rejection_reason, 'Equipo reservado para clase');
  assert.equal(await activas(sol2), 0);
  assert.equal(await contar(`select count(*)::int n from public.email_outbox
    where kind = 'request_rejected' and to_email = 'zz-est2@estud.usfq.edu.ec'`), 1);
  assert.equal(await contar(`select count(*)::int n from public.audit_log
    where action = 'request_rejected' and target_id = $1`, [String(sol2)]), 1);
  const visto = await filas(est2, 'select status_label, rejection_reason from public.my_requests where id = $1', [sol2]);
  assert.deepEqual(visto, [{ status_label: 'Rechazada', rejection_reason: 'Equipo reservado para clase' }]);
  // La unidad liberada se puede volver a reservar en la misma ventana.
  const otra = await pedir(est3, [[TASCAM, null, 1]], W);
  assert.equal(otra.ok, true);
  assert.equal(await falla(idAdmin, `select public.reject_request($1, 'otra vez no')`, [sol2]),
    'La solicitud está «rechazada» y no se puede rechazar.');
  assert.equal(await falla(idAdmin, `select public.reject_request($1, 'aprobada ya')`, [sol1]),
    'La solicitud está «aprobada» y no se puede rechazar.');
});

// ------------------------------------------------------------ CA-4.4
test('CA-4.4: no existe forma de editar ítems ni fechas de una solicitud', opciones, async () => {
  const r = await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute')
    order by 1`);
  const funciones = r.rows.map((x) => x.proname).filter((x) => /request|cart|availab/.test(x));
  assert.deepEqual(funciones, ['add_to_cart', 'approve_request', 'expire_requests', 'get_availability',
    'get_cart', 'reject_request', 'remove_from_cart', 'set_cart_window', 'submit_request']);
  for (const tb of ['requests', 'request_items', 'asset_reservations', 'stock_reservations']) {
    for (const priv of ['INSERT', 'UPDATE', 'DELETE']) {
      const p = await db.query('select has_table_privilege($1, $2, $3) ok', ['authenticated', `public.${tb}`, priv]);
      assert.equal(p.rows[0].ok, false, `${priv} en ${tb}`);
    }
  }
});

// ------------------------------------------------------------ CA-4.5 y vencimiento perezoso
const W7 = [t(7, '10:00'), t(7, '12:00')];
async function pendienteEnElPasado(uid, producto) {
  const r = await pedir(uid, [[producto, null, 1]], W7);
  // Simula que pasó el tiempo: el inicio ya llegó (solo el dueño de la base puede).
  await db.query(`update public.requests set start_at = now() - interval '1 hour' where id = $1`, [r.request_id]);
  return r.request_id;
}

test('CA-4.5: aprobar una pendiente cuyo inicio ya pasó falla y la deja vencida', opciones, async () => {
  const id = await pendienteEnElPasado(est1, FOTOMETRO);
  const r = await uno(idAdmin, 'select public.approve_request($1) j', [id]);
  assert.deepEqual(r, { ok: false, status: 'vencida',
    message: 'La solicitud venció: su inicio ya pasó y no se puede aprobar.' });
  assert.equal(await estado(id), 'vencida');
  assert.equal(await activas(id), 0);
  assert.equal(await contar(`select count(*)::int n from public.audit_log
    where action = 'request_expired' and target_id = $1`, [String(id)]), 1);
  assert.equal(await falla(idAdmin, `select public.reject_request($1, 'ya venció')`, [id]),
    'La solicitud está «vencida» y no se puede rechazar.');
});

test('expire_requests se ejecuta de forma perezosa desde get_availability, submit_request y a demanda', opciones, async () => {
  const a = await pendienteEnElPasado(est2, FOTOMETRO);
  await libres(est3, FOTOMETRO, W7);
  assert.equal(await estado(a), 'vencida');

  const b = await pendienteEnElPasado(est2, FOTOMETRO);
  await pedir(est3, [[OCULUS, null, 1]], W7);
  assert.equal(await estado(b), 'vencida');

  const c = await pendienteEnElPasado(est2, FOTOMETRO);
  assert.equal(await uno(est4, 'select public.expire_requests() j'), 1);
  assert.equal(await estado(c), 'vencida');
  assert.equal(await activas(c), 0);
  // Las aprobadas no vencen.
  await db.query(`update public.requests set start_at = now() - interval '1 hour' where id = $1`, [sol1]);
  await uno(est4, 'select public.expire_requests() j');
  assert.equal(await estado(sol1), 'aprobada');
});

// ------------------------------------------------------------ CA-4.7
test('CA-4.7: si una unidad deja de estar disponible, aprobar falla con mensaje claro', opciones, async () => {
  const r = await pedir(est4, [[ATOMOS_HDD, null, 1]], [t(9, '10:00'), t(9, '12:00')]);
  const asset = (await db.query('select asset_id from public.asset_reservations where request_id = $1',
    [r.request_id])).rows[0].asset_id;
  await db.query(`update public.assets set status = 'mantenimiento' where id = $1`, [asset]);
  try {
    assert.equal(await falla(idAdmin, 'select public.approve_request($1)', [r.request_id]),
      'No se puede aprobar: «Atomos Disco duro Mastercaddy 4k» ya no está disponible (mantenimiento o baja). Rechaza la solicitud con un motivo.');
    assert.equal(await estado(r.request_id), 'pendiente');
    await uno(idAdmin, `select public.reject_request($1, 'Unidad en mantenimiento') j`, [r.request_id]);
    assert.equal(await estado(r.request_id), 'rechazada');
  } finally {
    await db.query(`update public.assets set status = 'disponible' where id = $1`, [asset]);
  }
});

test('CA-4.7: si un lote se redujo y lo reservado ya no cabe, aprobar falla', opciones, async () => {
  const r = await pedir(est4, [[SOFTBOX, null, 2]], [t(9, '10:00'), t(9, '12:00')]);
  await db.query('update public.stock_items set quantity = 1 where product_id = $1', [SOFTBOX]);
  try {
    assert.match(await falla(idAdmin, 'select public.approve_request($1)', [r.request_id]),
      /^No se puede aprobar: «2 x 23\.6 x 35\.4" Softbox» ya no está disponible/);
  } finally {
    await db.query('update public.stock_items set quantity = 2 where product_id = $1', [SOFTBOX]);
  }
  assert.equal((await uno(idAdmin, 'select public.approve_request($1) j', [r.request_id])).ok, true);
});

test('CA-4.2 con lotes: aprobar compara el pico simultáneo, no la suma de reservas que no coinciden', opciones, async () => {
  // Lote de 2. M ocupa 10:00–16:00; A (10:00–11:00) y B (14:00–16:00) no coinciden
  // entre sí: nunca hay más de 2 a la vez, así que M debe poder aprobarse.
  const M = await pedir(est1, [[SOFTBOX, null, 1]], [t(12, '10:00'), t(12, '16:00')]);
  const A = await pedir(est2, [[SOFTBOX, null, 1]], [t(12, '10:00'), t(12, '11:00')]);
  const B = await pedir(est3, [[SOFTBOX, null, 1]], [t(12, '14:00'), t(12, '16:00')]);
  for (const x of [M, A, B]) assert.equal(x.ok, true);
  assert.deepEqual(await uno(idAdmin, 'select public.approve_request($1) j', [M.request_id]),
    { ok: true, status: 'aprobada', message: null });
  assert.equal((await uno(idAdmin, 'select public.approve_request($1) j', [A.request_id])).ok, true);
});

// ------------------------------------------------------------ seguridad de funciones
test('toda función SECURITY DEFINER tiene search_path vacío', opciones, async () => {
  const r = await db.query(`select n.nspname || '.' || p.proname f, p.proconfig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.prosecdef and n.nspname in ('public', 'private')`);
  assert.ok(r.rows.length >= 15);
  for (const x of r.rows) assert.deepEqual(x.proconfig, ['search_path=""'], x.f);
});

test('el cliente no ejecuta ninguna función de private salvo is_admin e is_enabled', opciones, async () => {
  const r = await db.query(`select p.proname,
      has_function_privilege('authenticated', p.oid, 'execute') auth,
      has_function_privilege('anon', p.oid, 'execute') anon
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private'`);
  for (const f of r.rows) {
    assert.equal(f.anon, false, `anon ejecuta private.${f.proname}`);
    assert.equal(f.auth, ['is_admin', 'is_enabled'].includes(f.proname), `authenticated y private.${f.proname}`);
  }
});

// ------------------------------------------------------------ idempotencia y orden
test('repetir el 04 no pierde datos, parámetros editados ni permisos', opciones, async () => {
  const conteo = async () => (await db.query(`select
      (select count(*) from public.requests)::int r, (select count(*) from public.request_items)::int ri,
      (select count(*) from public.asset_reservations where active)::int ar,
      (select count(*) from public.stock_reservations where active)::int sr,
      (select count(*) from public.carts)::int c`)).rows[0];
  const antes = await conteo();
  await db.query(`update public.app_settings set value = '45' where key = 'cart_minutes'`);
  await db.exec(leer('supabase/sql/04_reservas.sql'));
  assert.deepEqual(await conteo(), antes);
  assert.equal((await db.query(`select value from public.app_settings where key = 'cart_minutes'`)).rows[0].value, 45);
  await db.query(`update public.app_settings set value = '60' where key = 'cart_minutes'`);
  const g = await db.query(`select privilege_type from information_schema.role_table_grants
    where grantee = 'authenticated' and table_schema = 'public' and table_name = 'requests'`);
  assert.deepEqual(g.rows.map((x) => x.privilege_type), ['SELECT']);
  assert.equal(await estado(sol1), 'aprobada');
});

test('si se pierden las llaves foráneas al catálogo, el 04 las recrea', opciones, async () => {
  await db.exec(`alter table public.asset_reservations drop constraint asset_reservations_asset_id_fkey;
                 alter table public.cart_items drop constraint cart_items_product_id_fkey;
                 alter table public.stock_reservations drop constraint stock_reservations_stock_item_id_fkey`);
  await db.exec(leer('supabase/sql/04_reservas.sql'));
  const r = await db.query(`select conname, convalidated from pg_constraint
    where contype = 'f' and conname = any($1) order by 1`, [[
    'asset_reservations_asset_id_fkey', 'cart_items_kit_id_fkey', 'cart_items_product_id_fkey',
    'request_items_product_id_fkey', 'stock_reservations_stock_item_id_fkey']]);
  assert.equal(r.rows.length, 5);
  for (const x of r.rows) assert.equal(x.convalidated, true, x.conname);
});

test('volver a ejecutar 03 y 02 después del 04 no rompe las reservas', opciones, async () => {
  await db.exec(leer('supabase/sql/03_cuentas.sql'));
  await db.exec(leer('supabase/sql/02_seguridad_catalogo.sql'));
  const c = await db.query(`select pg_get_constraintdef(oid) d from pg_constraint
    where conname = 'email_outbox_kind_check'`);
  assert.match(c.rows[0].d, /request_submitted/);
  assert.equal((await filas(idAdmin, 'select count(*)::int n from public.admin_requests where id = $1', [sol1]))[0].n, 1);
  assert.equal(await libres(est1, TASCAM, [t(30, '10:00'), t(30, '12:00')]), 3);
});

// Va al final: añade un lote a un producto con serie en esta base temporal de
// PGlite (nunca en la real) para probar el caso mixto que el demo no trae.
test('producto con serie y lote: asigna primero las unidades con serie y luego el lote', opciones, async () => {
  await db.query(`insert into public.stock_items (product_id, name, quantity) values ($1, 'Lote de prueba', 2)`, [INSTA360]);
  const W10 = [t(10, '10:00'), t(10, '12:00')];
  const r = await pedir(est1, [[INSTA360, null, 3]], W10);
  assert.equal(r.ok, true);
  assert.equal(await contar('select count(*)::int n from public.asset_reservations where request_id = $1', [r.request_id]), 1);
  assert.equal(await contar('select sum(quantity)::int n from public.stock_reservations where request_id = $1', [r.request_id]), 2);
  const msg = await pedirFalla(est2, [[INSTA360, null, 1]], W10);
  assert.equal(msg, `${NO_DISPONIBLE} Equipo: Insta360 X3 360° Camera.`);
});
