// CA-9.1 a CA-9.5 (spec 02, RC2-01): el administrador edita fechas e ítems de una
// solicitud pendiente o aprobada. Reemplaza la prueba CA-4.4 del 04 («no existe
// forma de editar»). Necesita data-private/catalogo_demo.sql (no está en git);
// sin él, se salta. PGlite es una sola conexión: aquí no hay concurrencia real.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nuevaBase, como, debeFallar, leer, RUTA_CATALOGO } from './ayudas.mjs';

const hayCatalogo = fs.existsSync(RUTA_CATALOGO);
const opciones = hayCatalogo ? {} : { skip: 'falta data-private/catalogo_demo.sql (no se versiona)' };

// Productos del demo (los mismos que usa 04_reservas.test.mjs).
const TASCAM = 10;     // 3 unidades con serie
const OCULUS = 18;     // 1 unidad con serie
const FOTOMETRO = 8;   // 2 unidades con serie
const SOPORTES = 5;    // lote de 18
const SOFTBOX = 1;     // lote de 2
const KIT_Z90 = 1;     // 24 × 1 + 28 × 1

const NO_DISPONIBLE = 'Ese equipo ya no está disponible en esas fechas.';
const SOLO_ADMIN = 'Solo un administrador de COCOA puede hacer esto.';
const NO_EDITABLE = 'Esta solicitud ya no se puede editar.';

const dia = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const t = (n, hhmm) => `${dia(n)}T${hhmm}:00-05:00`;
const iso = (x) => new Date(x).toISOString();

let db;
let idAdmin, est1, est2, est3;
const nombres = {};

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

const SQL_EDITAR = 'select public.edit_request($1, $2, $3, $4::jsonb, $5) j';
const lista = (items) => JSON.stringify(items.map(([product_id, quantity]) => ({ product_id, quantity })));
const editar = (uid, id, [ini, fin], items, motivo = null) =>
  uno(uid, SQL_EDITAR, [id, ini, fin, lista(items), motivo]);
const editarFalla = (uid, id, [ini, fin], items, motivo = null) =>
  falla(uid, SQL_EDITAR, [id, ini, fin, lista(items), motivo]);
/** Igual que editarFalla, pero devuelve también el `detail` del error. */
async function editarError(uid, id, [ini, fin], items) {
  return como(db, 'authenticated', uid, async () => {
    try { await db.query(SQL_EDITAR, [id, ini, fin, lista(items), null]); } catch (e) {
      return { message: e.message, detail: e.detail };
    }
    throw new Error('La edición debía fallar y no falló');
  });
}

async function vaciar(uid) {
  const c = (await uno(uid, 'select public.get_cart() j')).cart;
  for (const i of c?.items ?? []) {
    await uno(uid, 'select public.remove_from_cart($1, $2) j', [i.product_id, i.kit_id]);
  }
}
async function pedir(uid, items, [ini, fin]) {
  await vaciar(uid);
  for (const [p, k, q] of items) await uno(uid, 'select public.add_to_cart($1, $2, $3) j', [p, k, q]);
  await uno(uid, 'select public.set_cart_window($1, $2) j', [ini, fin]);
  const r = await uno(uid, `select public.submit_request('Proyecto de clase') j`);
  assert.equal(r.ok, true, 'la solicitud de partida debía enviarse');
  return r.request_id;
}
async function pedirFalla(uid, items, [ini, fin]) {
  await vaciar(uid);
  for (const [p, k, q] of items) await uno(uid, 'select public.add_to_cart($1, $2, $3) j', [p, k, q]);
  await uno(uid, 'select public.set_cart_window($1, $2) j', [ini, fin]);
  return falla(uid, `select public.submit_request('Proyecto')`);
}

const solicitud = async (id) => (await db.query('select * from public.requests where id = $1', [id])).rows[0];
const items = async (id) => (await db.query(`select product_id, quantity from public.request_items
  where request_id = $1 order by product_id`, [id])).rows;
/** Unidades activas retenidas por la solicitud, por producto. */
async function retenidas(id) {
  const r = await db.query(`select product_id, sum(n)::int n from (
      select a.product_id, 1 n from public.asset_reservations ar join public.assets a on a.id = ar.asset_id
       where ar.request_id = $1 and ar.active
      union all
      select si.product_id, sr.quantity from public.stock_reservations sr
        join public.stock_items si on si.id = sr.stock_item_id
       where sr.request_id = $1 and sr.active) x group by 1 order by 1`, [id]);
  return Object.fromEntries(r.rows.map((x) => [x.product_id, x.n]));
}
/** Foto completa de una solicitud y de todo lo reservado, para comprobar «no cambió nada». */
const foto = async (id) => ({
  req: await solicitud(id),
  items: await items(id),
  activas: (await db.query(`select request_id, asset_id, lower(during) ini, upper(during) fin
    from public.asset_reservations where active order by 1, 2`)).rows,
  lotes: (await db.query(`select request_id, stock_item_id, quantity, lower(during) ini
    from public.stock_reservations where active order by 1, 2`)).rows,
  audit: await contar(`select count(*)::int n from public.audit_log where action = 'request_edited'`),
  outbox: await contar(`select count(*)::int n from public.email_outbox where kind = 'request_edited'`),
});
const libres = async (uid, producto, [ini, fin]) =>
  (await filas(uid, 'select * from public.get_availability($1, $2, $3)', [[producto], ini, fin]))[0].free_units;

before(async () => {
  if (!hayCatalogo) return;
  db = await nuevaBase();
  await db.exec(fs.readFileSync(RUTA_CATALOGO, 'utf8'));
  await db.exec(leer('supabase/sql/02_seguridad_catalogo.sql'));
  await db.exec(leer('supabase/sql/03_cuentas.sql'));
  await db.exec(leer('supabase/sql/04_reservas.sql'));
  await db.exec(leer('supabase/sql/06_editar_solicitud.sql'));
  await db.exec(leer('supabase/sql/06_editar_solicitud.sql')); // idempotente

  await db.query(`insert into public.admin_emails (email) values ('zz-prueba-admin@usfq.edu.ec')`);
  idAdmin = await crearUsuario('zz-prueba-admin@usfq.edu.ec');
  est1 = await crearUsuario('zz-est1@estud.usfq.edu.ec');
  est2 = await crearUsuario('zz-est2@estud.usfq.edu.ec');
  est3 = await crearUsuario('zz-est3@estud.usfq.edu.ec');
  await como(db, 'authenticated', idAdmin, async () => {
    for (const id of [est1, est2, est3]) await db.query('select public.approve_account($1)', [id]);
  });
  for (const r of (await db.query('select id, name from public.products')).rows) nombres[r.id] = r.name;
});

// ------------------------------------------------------------ carga y seguridad
test('06 sin el 04 nuevo se detiene con un mensaje claro', opciones, async () => {
  const otra = await nuevaBase();
  await otra.exec(fs.readFileSync(RUTA_CATALOGO, 'utf8'));
  await otra.exec(leer('supabase/sql/02_seguridad_catalogo.sql'));
  await otra.exec(leer('supabase/sql/03_cuentas.sql'));
  assert.match(await debeFallar(otra.exec(leer('supabase/sql/06_editar_solicitud.sql'))),
    /vuelve a pegarlo completo antes que este script/);
  await otra.close();
});

test('edit_request: SECURITY DEFINER con search_path vacío; authenticated la ejecuta, anon no', opciones, async () => {
  const r = (await db.query(`select p.prosecdef, p.proconfig,
      has_function_privilege('authenticated', p.oid, 'execute') auth,
      has_function_privilege('anon', p.oid, 'execute') anon,
      has_function_privilege('public', p.oid, 'execute') pub
    from pg_proc p where p.oid = 'public.edit_request(bigint, timestamptz, timestamptz, jsonb, text)'::regprocedure`)).rows[0];
  assert.deepEqual(r, { prosecdef: true, proconfig: ['search_path=""'], auth: true, anon: false, pub: false });
  const a = (await db.query(`select has_function_privilege('authenticated', 'private.asignar_unidades(bigint, tstzrange)', 'execute') auth,
    has_function_privilege('anon', 'private.asignar_unidades(bigint, tstzrange)', 'execute') anon`)).rows[0];
  assert.deepEqual(a, { auth: false, anon: false });
  await como(db, 'anon', null, async () => {
    assert.match(await debeFallar(db.query(SQL_EDITAR, [1, t(3, '10:00'), t(3, '12:00'), '[]', null])),
      /permission denied/);
  });
});

// ------------------------------------------------------------ CA-9.1
test('CA-9.1: cambiar solo las fechas mueve las unidades a la nueva ventana', opciones, async () => {
  const W = [t(3, '10:00'), t(3, '12:00')];
  const W2 = [t(4, '14:00'), t(4, '16:30')];
  const id = await pedir(est1, [[TASCAM, null, 2]], W);
  assert.equal(await libres(est2, TASCAM, W), 1);

  const r = await editar(idAdmin, id, W2, [[TASCAM, 2]]);
  assert.equal(r.ok, true);
  assert.equal(r.status, 'pendiente');
  assert.equal(iso(r.start_at), iso(W2[0]));
  assert.deepEqual(r.items, [{ product_id: TASCAM, product: nombres[TASCAM], quantity: 2 }]);

  const s = await solicitud(id);
  assert.equal(iso(s.start_at), iso(W2[0]));
  assert.equal(iso(s.end_at), iso(W2[1]));
  assert.equal(s.status, 'pendiente');
  const res = (await db.query(`select lower(during) ini, upper(during) fin from public.asset_reservations
    where request_id = $1 and active`, [id])).rows;
  assert.equal(res.length, 2);
  for (const x of res) { assert.equal(iso(x.ini), iso(W2[0])); assert.equal(iso(x.fin), iso(W2[1])); }
  assert.equal(await libres(est2, TASCAM, W), 3);
  assert.equal(await libres(est2, TASCAM, W2), 1);
  // La vista del administrador y la de la persona muestran lo nuevo.
  const v = await filas(idAdmin, 'select start_at, items from public.admin_requests where id = $1', [id]);
  assert.equal(iso(v[0].start_at), iso(W2[0]));
  const m = await filas(est1, 'select start_at from public.my_requests where id = $1', [id]);
  assert.equal(iso(m[0].start_at), iso(W2[0]));
});

test('CA-9.1: agregar, quitar y cambiar cantidades en la misma ventana', opciones, async () => {
  const W = [t(5, '09:00'), t(5, '11:00')];
  const id = await pedir(est1, [[TASCAM, null, 1], [FOTOMETRO, null, 1]], W);
  const antes = (await db.query('select asset_id from public.asset_reservations where request_id = $1', [id])).rows;

  // Sube Tascam a 3 (incluye la unidad que ya tenía), quita el fotómetro, agrega el Oculus.
  const r = await editar(idAdmin, id, W, [[TASCAM, 3], [OCULUS, 1]]);
  assert.equal(r.ok, true);
  assert.deepEqual(await items(id), [{ product_id: TASCAM, quantity: 3 }, { product_id: OCULUS, quantity: 1 }]);
  assert.deepEqual(await retenidas(id), { [TASCAM]: 3, [OCULUS]: 1 });
  assert.equal(await libres(est2, FOTOMETRO, W), 2);
  assert.equal(antes.length, 2);

  // Baja la cantidad: retiene solo lo nuevo.
  await editar(idAdmin, id, W, [[TASCAM, 1], [OCULUS, 1]]);
  assert.deepEqual(await retenidas(id), { [TASCAM]: 1, [OCULUS]: 1 });
  // Un producto repetido en la lista se suma.
  await editar(idAdmin, id, W, [[TASCAM, 1], [TASCAM, 1], [OCULUS, 1]]);
  assert.deepEqual(await items(id), [{ product_id: TASCAM, quantity: 2 }, { product_id: OCULUS, quantity: 1 }]);
  // Sin reservas huérfanas ni inactivas de esta solicitud.
  assert.equal(await contar('select count(*)::int n from public.asset_reservations where request_id = $1 and not active', [id]), 0);
});

test('CA-9.1: una solicitud que vino de un kit se edita como sus componentes', opciones, async () => {
  const W = [t(5, '13:00'), t(5, '15:00')];
  const id = await pedir(est2, [[null, KIT_Z90, 1]], W);
  const antes = await items(id);
  assert.equal(antes.length, 2);
  await editar(idAdmin, id, W, [[antes[0].product_id, 1]]);
  assert.deepEqual(await items(id), [{ product_id: antes[0].product_id, quantity: 1 }]);
  assert.deepEqual(await retenidas(id), { [antes[0].product_id]: 1 });
});

// ------------------------------------------------------------ CA-9.2
test('CA-9.2: si un equipo no cabe no cambia nada (todo o nada) y el mensaje lo nombra', opciones, async () => {
  const W = [t(6, '10:00'), t(6, '12:00')];
  const ocupa = await pedir(est2, [[OCULUS, null, 1]], W);       // el único Oculus
  const id = await pedir(est1, [[TASCAM, null, 1]], [t(6, '14:00'), t(6, '16:00')]);
  const antes = await foto(id);

  // Agrega el Oculus (ocupado) y cambia la ventana y la cantidad de Tascam a la vez.
  const e = await editarError(idAdmin, id, W, [[TASCAM, 2], [OCULUS, 1]]);
  assert.equal(e.message, `${NO_DISPONIBLE} Equipo: ${nombres[OCULUS]}.`);
  assert.equal(e.detail, `product_id=${OCULUS}`);
  assert.deepEqual(await foto(id), antes);

  // Pedir más unidades de las que existen también nombra el equipo y no cambia nada.
  assert.equal(await editarFalla(idAdmin, id, [t(6, '14:00'), t(6, '16:00')], [[TASCAM, 4]]),
    `${NO_DISPONIBLE} Equipo: ${nombres[TASCAM]}.`);
  assert.deepEqual(await foto(id), antes);
  assert.equal((await solicitud(ocupa)).status, 'pendiente');
});

test('CA-9.2: ventanas contiguas [a,b) y [b,c) no chocan; un solape sí', opciones, async () => {
  const D = 7;
  await pedir(est2, [[TASCAM, null, 3]], [t(D, '12:00'), t(D, '14:00')]);
  const id = await pedir(est1, [[TASCAM, null, 3]], [t(D + 1, '10:00'), t(D + 1, '12:00')]);
  const r = await editar(idAdmin, id, [t(D, '10:00'), t(D, '12:00')], [[TASCAM, 3]]);
  assert.equal(r.ok, true);
  assert.deepEqual(await retenidas(id), { [TASCAM]: 3 });
  assert.equal(await editarFalla(idAdmin, id, [t(D, '11:00'), t(D, '13:00')], [[TASCAM, 3]]),
    `${NO_DISPONIBLE} Equipo: ${nombres[TASCAM]}.`);
  assert.equal(iso((await solicitud(id)).start_at), iso(t(D, '10:00')));
});

// ------------------------------------------------------------ CA-9.1 estado
test('CA-9.1: editar una aprobada la deja aprobada (sin tocar quién la aprobó)', opciones, async () => {
  const W = [t(9, '10:00'), t(9, '12:00')];
  const id = await pedir(est3, [[FOTOMETRO, null, 1]], W);
  assert.equal((await uno(idAdmin, 'select public.approve_request($1) j', [id])).ok, true);
  const antes = await solicitud(id);
  const r = await editar(idAdmin, id, [t(9, '13:00'), t(9, '15:00')], [[FOTOMETRO, 2]]);
  assert.equal(r.status, 'aprobada');
  const s = await solicitud(id);
  assert.equal(s.status, 'aprobada');
  assert.equal(s.resolved_by, antes.resolved_by);
  assert.equal(iso(s.resolved_at), iso(antes.resolved_at));
  assert.deepEqual(await retenidas(id), { [FOTOMETRO]: 2 });
  const v = await filas(est3, 'select status_label from public.my_requests where id = $1', [id]);
  assert.equal(v[0].status_label, 'Aprobada');
});

// ------------------------------------------------------------ CA-9.4
test('CA-9.4: en préstamo, devuelta, rechazada, cancelada o vencida no se editan', opciones, async () => {
  const W = [t(10, '10:00'), t(10, '12:00')];
  for (const estado of ['en_prestamo', 'devuelta', 'cancelada', 'rechazada', 'vencida']) {
    const id = await pedir(est1, [[SOFTBOX, null, 1]], W);
    if (estado === 'rechazada') {
      await uno(idAdmin, `select public.reject_request($1, 'Prueba de estado') j`, [id]);
    } else {
      // Entrega, devolución y cancelación aún no existen (A4): se simula como dueño de la base.
      await db.query('update public.requests set status = $2 where id = $1', [id, estado]);
    }
    const antes = await foto(id);
    assert.equal(await editarFalla(idAdmin, id, [t(10, '13:00'), t(10, '15:00')], [[SOFTBOX, 1]]),
      NO_EDITABLE, estado);
    assert.deepEqual(await foto(id), antes, estado);
    // Se libera para la siguiente vuelta.
    await db.query('update public.stock_reservations set active = false where request_id = $1', [id]);
  }
  // Una pendiente cuyo inicio ya llegó se vence al intentar editarla.
  const id = await pedir(est1, [[SOFTBOX, null, 1]], W);
  await db.query(`update public.requests set start_at = now() - interval '1 hour' where id = $1`, [id]);
  assert.equal(await editarFalla(idAdmin, id, W, [[SOFTBOX, 2]]), NO_EDITABLE);
  assert.equal(await editarFalla(idAdmin, 999999, W, [[SOFTBOX, 1]]), 'No encontramos esa solicitud.');
});

// ------------------------------------------------------------ CA-9.5 (reemplaza CA-4.4)
test('CA-9.5: un estudiante no puede editar (ni la suya) y recibe error de permiso', opciones, async () => {
  const W = [t(11, '10:00'), t(11, '12:00')];
  const id = await pedir(est1, [[TASCAM, null, 1]], W);
  const antes = await foto(id);
  assert.equal(await editarFalla(est1, id, W, [[TASCAM, 3]]), SOLO_ADMIN);
  assert.equal(await editarFalla(est2, id, [t(12, '10:00'), t(12, '12:00')], [[TASCAM, 1]]), SOLO_ADMIN);
  assert.deepEqual(await foto(id), antes);
});

test('CA-9.5: no hay función para cancelar ni otra vía de edición; las tablas siguen sin escritura', opciones, async () => {
  const r = await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute')
    order by 1`);
  const funciones = r.rows.map((x) => x.proname).filter((x) => /request|cart|availab|cancel/.test(x));
  assert.deepEqual(funciones, ['add_to_cart', 'approve_request', 'edit_request', 'expire_requests',
    'get_availability', 'get_cart', 'reject_request', 'remove_from_cart', 'set_cart_window', 'submit_request']);
  for (const tb of ['requests', 'request_items', 'asset_reservations', 'stock_reservations']) {
    for (const priv of ['INSERT', 'UPDATE', 'DELETE']) {
      const p = await db.query('select has_table_privilege($1, $2, $3) ok', ['authenticated', `public.${tb}`, priv]);
      assert.equal(p.rows[0].ok, false, `${priv} en ${tb}`);
    }
  }
  const id = await pedir(est2, [[FOTOMETRO, null, 1]], [t(11, '13:00'), t(11, '15:00')]);
  for (const sql of [`update public.requests set status = 'cancelada' where id = $1`,
    `update public.request_items set quantity = 2 where request_id = $1`,
    `delete from public.asset_reservations where request_id = $1`]) {
    assert.match(await falla(est2, sql, [id]), /permission denied/, sql);
  }
  assert.equal((await solicitud(id)).status, 'pendiente');
});

// ------------------------------------------------------------ liberar
test('lo que la edición deja de usar queda libre y otro estudiante puede reservarlo', opciones, async () => {
  const W = [t(13, '10:00'), t(13, '12:00')];
  const id = await pedir(est1, [[TASCAM, null, 3]], W);
  assert.equal(await pedirFalla(est2, [[TASCAM, null, 1]], W), `${NO_DISPONIBLE} Equipo: ${nombres[TASCAM]}.`);
  await editar(idAdmin, id, W, [[TASCAM, 1]]);
  const otra = await pedir(est2, [[TASCAM, null, 2]], W);
  assert.deepEqual(await retenidas(otra), { [TASCAM]: 2 });
  // Moverla de fecha también libera la ventana vieja.
  await editar(idAdmin, id, [t(14, '10:00'), t(14, '12:00')], [[TASCAM, 1]]);
  assert.deepEqual(await retenidas(await pedir(est3, [[TASCAM, null, 1]], W)), { [TASCAM]: 1 });
  // Nunca dos reservas activas solapadas de la misma unidad.
  assert.equal(await contar(`select count(*)::int n from public.asset_reservations a
    join public.asset_reservations b on a.asset_id = b.asset_id and a.id < b.id
    where a.active and b.active and a.during && b.during`), 0);
});

// ------------------------------------------------------------ lotes
test('lotes por cantidad: la edición respeta el total del lote en la ventana', opciones, async () => {
  const W = [t(15, '10:00'), t(15, '12:00')];
  const a = await pedir(est1, [[SOPORTES, null, 10]], W);
  const b = await pedir(est2, [[SOPORTES, null, 8]], W);
  const antes = await foto(a);
  assert.equal(await editarFalla(idAdmin, a, W, [[SOPORTES, 11]]), `${NO_DISPONIBLE} Equipo: ${nombres[SOPORTES]}.`);
  assert.deepEqual(await foto(a), antes);
  await editar(idAdmin, a, W, [[SOPORTES, 6]]);
  assert.deepEqual(await retenidas(a), { [SOPORTES]: 6 });
  assert.equal(await libres(est3, SOPORTES, W), 4);
  await editar(idAdmin, b, W, [[SOPORTES, 12]]);
  assert.equal(await libres(est3, SOPORTES, W), 0);
  // Dentro del mismo lote: subir la cantidad de su propia reserva cuenta lo que ella misma soltaba.
  await editar(idAdmin, b, W, [[SOPORTES, 11]]);
  await editar(idAdmin, b, W, [[SOPORTES, 12]]);
  const suma = await contar(`select coalesce(sum(quantity), 0)::int n from public.stock_reservations
    where active and during && tstzrange($1, $2, '[)')`, W);
  assert.equal(suma, 18);
});

// ------------------------------------------------------------ CA-9.1 y CA-9.3: historial y aviso
test('CA-9.1 y CA-9.3: audit_log guarda qué había y qué quedó; email_outbox avisa al solicitante', opciones, async () => {
  const W = [t(16, '10:00'), t(16, '12:00')];
  const W2 = [t(17, '10:00'), t(17, '12:00')];
  const id = await pedir(est3, [[TASCAM, null, 1], [FOTOMETRO, null, 1]], W);
  await editar(idAdmin, id, W2, [[TASCAM, 2], [OCULUS, 1]], '  Cambio pedido por el docente  ');

  const log = (await db.query(`select * from public.audit_log where action = 'request_edited'
    and target_id = $1`, [String(id)])).rows;
  assert.equal(log.length, 1);
  assert.equal(log[0].actor_id, idAdmin);
  assert.equal(log[0].target_table, 'requests');
  const d = log[0].details;
  assert.equal(d.estado, 'pendiente');
  assert.equal(d.motivo, 'Cambio pedido por el docente');
  assert.equal(iso(d.antes.start_at), iso(W[0]));
  assert.equal(iso(d.despues.start_at), iso(W2[0]));
  assert.deepEqual(d.antes.items.map((i) => [i.product_id, i.quantity]), [[FOTOMETRO, 1], [TASCAM, 1]]);
  assert.deepEqual(d.despues.items.map((i) => [i.product_id, i.quantity]), [[TASCAM, 2], [OCULUS, 1]]);
  assert.equal(d.antes.asset_ids.length, 2);
  assert.equal(d.despues.asset_ids.length, 3);

  const correo = (await db.query(`select * from public.email_outbox where kind = 'request_edited'
    and (payload->>'request_id')::bigint = $1`, [id])).rows;
  assert.equal(correo.length, 1);
  assert.equal(correo[0].to_email, 'zz-est3@estud.usfq.edu.ec');
  const p = correo[0].payload;
  assert.equal(p.motivo, 'Cambio pedido por el docente');
  assert.equal(p.cambios.fechas, true);
  assert.deepEqual(p.cambios.agregados, [{ product_id: OCULUS, product: nombres[OCULUS], quantity: 1 }]);
  assert.deepEqual(p.cambios.quitados, [{ product_id: FOTOMETRO, product: nombres[FOTOMETRO], quantity: 1 }]);
  assert.deepEqual(p.cambios.cantidades, [{ product_id: TASCAM, product: nombres[TASCAM], antes: 1, despues: 2 }]);
  // El aviso a la persona no lleva unidades concretas.
  assert.equal(p.antes.asset_ids, undefined);
  assert.equal(p.despues.stock, undefined);
  // El estudiante no ve el historial (RLS: solo administradores) ni la cola de avisos.
  assert.equal((await filas(est3, `select count(*)::int n from public.audit_log
    where action = 'request_edited'`))[0].n, 0);
  assert.match(await falla(est3, 'select * from public.email_outbox'), /permission denied/);
});

// ------------------------------------------------------------ validaciones
test('validaciones: lista, cantidades, equipo, ventana (mismas reglas que set_cart_window), motivo y sin cambios', opciones, async () => {
  const W = [t(18, '10:00'), t(18, '12:00')];
  const id = await pedir(est1, [[TASCAM, null, 1]], W);
  const antes = await foto(id);
  const ed = (win, its, motivo = null) => editarFalla(idAdmin, id, win, its, motivo);
  assert.equal(await ed(W, []), 'Agrega al menos un equipo a la solicitud.');
  assert.equal(await falla(idAdmin, SQL_EDITAR, [id, ...W, null, null]), 'Agrega al menos un equipo a la solicitud.');
  assert.equal(await falla(idAdmin, SQL_EDITAR, [id, ...W, '{"product_id": 10}', null]), 'Agrega al menos un equipo a la solicitud.');
  assert.equal(await falla(idAdmin, SQL_EDITAR, [id, ...W, '[{"product_id": "10", "quantity": 1}]', null]),
    'Cada equipo necesita un producto y una cantidad entera.');
  assert.equal(await falla(idAdmin, SQL_EDITAR, [id, ...W, '[{"product_id": 10, "quantity": 1.5}]', null]),
    'Cada equipo necesita un producto y una cantidad entera.');
  assert.equal(await ed(W, [[TASCAM, 0]]), 'La cantidad debe ser al menos 1.');
  assert.equal(await ed(W, [[TASCAM, -2]]), 'La cantidad debe ser al menos 1.');
  assert.equal(await ed(W, [[TASCAM, 1001]]), 'La cantidad es demasiado grande.');
  assert.equal(await ed(W, [[TASCAM, 600], [TASCAM, 600]]), 'La cantidad es demasiado grande.');
  assert.equal(await ed(W, [[987654, 1]]), 'No encontramos ese equipo.');
  assert.equal(await ed(W, [[TASCAM, 1]], 'x'.repeat(501)), 'El motivo no puede pasar de 500 caracteres.');
  assert.equal(await ed(W, [[TASCAM, 1]]), 'No hay cambios para guardar.');
  const casos = [
    [[null, null], 'Elige la fecha y hora de inicio y de fin.'],
    [[t(18, '12:00'), t(18, '10:00')], 'La fecha de fin debe ser posterior a la de inicio.'],
    [[t(-1, '10:00'), t(-1, '12:00')], 'El inicio debe ser en el futuro.'],
    [[t(18, '10:15'), t(18, '12:00')], 'Elige horas en intervalos de 30 minutos (por ejemplo, 10:00 o 10:30).'],
    [[t(18, '08:00'), t(18, '12:00')], 'Los retiros son de 08:30 a 17:00 (hora de Ecuador).'],
  ];
  for (const [win, msg] of casos) assert.equal(await ed(win, [[TASCAM, 1]]), msg, String(win));
  assert.deepEqual(await foto(id), antes);
});

// ------------------------------------------------------------ submit_request sigue igual
test('submit_request, con la asignación compartida, sigue siendo todo o nada', opciones, async () => {
  const W = [t(19, '10:00'), t(19, '12:00')];
  await pedir(est1, [[OCULUS, null, 1]], W);
  const n = await contar('select count(*)::int n from public.requests');
  assert.equal(await pedirFalla(est2, [[TASCAM, null, 1], [OCULUS, null, 1]], W),
    `${NO_DISPONIBLE} Equipo: ${nombres[OCULUS]}.`);
  assert.equal(await contar('select count(*)::int n from public.requests'), n);
});

// ------------------------------------------------------------ idempotencia
test('volver a pegar 04 y luego 06 no pierde datos ni permisos de edit_request', opciones, async () => {
  const W = [t(20, '10:00'), t(20, '12:00')];
  const id = await pedir(est1, [[TASCAM, null, 1]], W);
  const antes = await foto(id);
  await db.exec(leer('supabase/sql/04_reservas.sql'));
  await db.exec(leer('supabase/sql/06_editar_solicitud.sql'));
  assert.deepEqual(await foto(id), antes);
  const ok = (await db.query(`select has_function_privilege('authenticated',
    'public.edit_request(bigint, timestamptz, timestamptz, jsonb, text)', 'execute') a`)).rows[0].a;
  assert.equal(ok, true);
  assert.equal((await editar(idAdmin, id, W, [[TASCAM, 2]])).ok, true);
});
