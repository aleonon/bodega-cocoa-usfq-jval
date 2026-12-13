// CA-10.1 a CA-10.5 (spec 02, RC2-02): entrega con checklist (`aprobada` → `en_prestamo`)
// y devolución (`en_prestamo` → `devuelta`). Necesita data-private/catalogo_demo.sql (no
// está en git); sin él, se salta. PGlite es una sola conexión: aquí no hay concurrencia real.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nuevaBase, como, debeFallar, leer, RUTA_CATALOGO } from './ayudas.mjs';

const hayCatalogo = fs.existsSync(RUTA_CATALOGO);
const opciones = hayCatalogo ? {} : { skip: 'falta data-private/catalogo_demo.sql (no se versiona)' };

// Productos del demo (los mismos que usan 04 y 06).
const TASCAM = 10;     // 3 unidades con serie
const OCULUS = 18;     // 1 unidad con serie
const SOPORTES = 5;    // lote de 18
const SOFTBOX = 1;     // lote de 2

const NO_DISPONIBLE = 'Ese equipo ya no está disponible en esas fechas.';
const SOLO_ADMIN = 'Solo un administrador de COCOA puede hacer esto.';
const FALTA_ENTREGA = 'Marca todos los equipos antes de confirmar la entrega.';
const FALTA_DEVOLUCION = 'Marca todos los equipos antes de confirmar la devolución.';
const NO_COINCIDE = 'La lista marcada no coincide con los equipos de la solicitud. Recarga e inténtalo de nuevo.';
const NO_EDITABLE = 'Esta solicitud ya no se puede editar.';

const dia = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const t = (n, hhmm) => `${dia(n)}T${hhmm}:00-05:00`;

let db;
let idAdmin, est1, est2, est3;

// ------------------------------------------------------------ utilidades
async function crearUsuario(email) {
  return como(db, 'supabase_auth_admin', null, async () =>
    (await db.query(`insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id`,
      [email])).rows[0].id);
}
const filas = async (uid, sql, params = []) =>
  como(db, 'authenticated', uid, async () => (await db.query(sql, params)).rows);
const uno = async (uid, sql, params = []) => (await filas(uid, sql, params))[0]?.j;
const contar = async (sql, params = []) => (await db.query(sql, params)).rows[0].n;
/** Error de una llamada que debe fallar: mensaje y SQLSTATE. */
async function error(rol, uid, sql, params = []) {
  return como(db, rol, uid, async () => {
    try { await db.query(sql, params); } catch (e) { return { message: e.message, code: e.code }; }
    throw new Error('La consulta debía fallar y no falló');
  });
}

const entregar = (uid, id, marcados) => uno(uid, 'select public.deliver_request($1, $2) j', [id, marcados]);
const recibir = (uid, id, marcados) => uno(uid, 'select public.return_request($1, $2) j', [id, marcados]);
const entregarError = (uid, id, marcados) =>
  error('authenticated', uid, 'select public.deliver_request($1, $2)', [id, marcados]);
const recibirError = (uid, id, marcados) =>
  error('authenticated', uid, 'select public.return_request($1, $2)', [id, marcados]);

async function vaciar(uid) {
  const c = (await uno(uid, 'select public.get_cart() j')).cart;
  for (const i of c?.items ?? []) {
    await uno(uid, 'select public.remove_from_cart($1, $2) j', [i.product_id, i.kit_id]);
  }
}
async function enviar(uid, items, [ini, fin]) {
  await vaciar(uid);
  for (const [p, q] of items) await uno(uid, 'select public.add_to_cart($1, null, $2) j', [p, q]);
  await uno(uid, 'select public.set_cart_window($1, $2) j', [ini, fin]);
  return como(db, 'authenticated', uid, async () =>
    (await db.query(`select public.submit_request('Proyecto de clase') j`)).rows[0].j);
}
async function pedir(uid, items, win) {
  const r = await enviar(uid, items, win);
  assert.equal(r.ok, true, 'la solicitud de partida debía enviarse');
  return r.request_id;
}
async function pedirFalla(uid, items, [ini, fin]) {
  await vaciar(uid);
  for (const [p, q] of items) await uno(uid, 'select public.add_to_cart($1, null, $2) j', [p, q]);
  await uno(uid, 'select public.set_cart_window($1, $2) j', [ini, fin]);
  return como(db, 'authenticated', uid, () => debeFallar(db.query(`select public.submit_request('Proyecto')`)));
}
async function aprobada(uid, items, win) {
  const id = await pedir(uid, items, win);
  const r = await uno(idAdmin, 'select public.approve_request($1) j', [id]);
  assert.equal(r.ok, true, 'la solicitud de partida debía aprobarse');
  return id;
}

const solicitud = async (id) => (await db.query('select * from public.requests where id = $1', [id])).rows[0];
const productos = async (id) => (await db.query(
  'select product_id from public.request_items where request_id = $1 order by product_id', [id])).rows
  .map((x) => Number(x.product_id));
const activas = async (id) => contar(`select (
    (select count(*) from public.asset_reservations where request_id = $1 and active)
  + (select coalesce(sum(quantity), 0) from public.stock_reservations where request_id = $1 and active))::int n`, [id]);
/** Foto de lo que una llamada fallida no debe cambiar. */
const foto = async (id) => ({
  req: await solicitud(id),
  activas: await activas(id),
  audit: await contar(`select count(*)::int n from public.audit_log
    where action in ('request_delivered', 'request_returned')`),
  outbox: await contar(`select count(*)::int n from public.email_outbox where kind = 'request_delivered'`),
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
  await db.exec(leer('supabase/sql/06b_entrega.sql'));
  await db.exec(leer('supabase/sql/06b_entrega.sql')); // idempotente

  await db.query(`insert into public.admin_emails (email) values ('zz-prueba-admin@usfq.edu.ec')`);
  idAdmin = await crearUsuario('zz-prueba-admin@usfq.edu.ec');
  await db.query(`update public.profiles set full_name = 'Admin de Prueba' where id = $1`, [idAdmin]);
  est1 = await crearUsuario('zz-est1@estud.usfq.edu.ec');
  est2 = await crearUsuario('zz-est2@estud.usfq.edu.ec');
  est3 = await crearUsuario('zz-est3@estud.usfq.edu.ec');
  await como(db, 'authenticated', idAdmin, async () => {
    for (const id of [est1, est2, est3]) await db.query('select public.approve_account($1)', [id]);
  });
});

// ------------------------------------------------------------ carga
test('06b se detiene sin el 04 nuevo y no cambia nada', opciones, async () => {
  const base = await nuevaBase();
  await base.exec(fs.readFileSync(RUTA_CATALOGO, 'utf8'));
  await base.exec(leer('supabase/sql/02_seguridad_catalogo.sql'));
  await base.exec(leer('supabase/sql/03_cuentas.sql'));
  const msg = await debeFallar(base.exec(leer('supabase/sql/06b_entrega.sql')));
  assert.match(msg, /Falta 04_reservas\.sql/);
  await base.exec('rollback');
  const f = await base.query(`select count(*)::int n from pg_proc where proname in ('deliver_request', 'return_request')`);
  assert.equal(f.rows[0].n, 0);
});

test('volver a pegar el 04 después del 06b conserva las funciones, las columnas y el aviso', opciones, async () => {
  await db.exec(leer('supabase/sql/04_reservas.sql'));
  const f = await db.query(`select count(*)::int n from pg_proc where proname in ('deliver_request', 'return_request')`);
  assert.equal(f.rows[0].n, 2);
  const c = await db.query(`select pg_get_constraintdef(oid) d from pg_constraint where conname = 'email_outbox_kind_check'`);
  assert.match(c.rows[0].d, /request_delivered/);
  assert.match(c.rows[0].d, /request_edited/);
});

test('las vistas conservan sus columnas y agregan las de entrega y devolución al final', opciones, async () => {
  const columnas = async (vista) => (await db.query(`select column_name from information_schema.columns
    where table_schema = 'public' and table_name = $1 order by ordinal_position`, [vista])).rows.map((x) => x.column_name);
  assert.deepEqual(await columnas('admin_requests'), [
    'id', 'status', 'status_label', 'user_id', 'requester_name', 'requester_email', 'start_at', 'end_at',
    'purpose', 'rejection_reason', 'created_at', 'resolved_by', 'resolved_at', 'items',
    'delivered_by', 'delivered_by_name', 'delivered_at', 'returned_by', 'returned_by_name', 'returned_at']);
  // La persona ve cuándo, no quién (no se exponen datos de otra cuenta).
  assert.deepEqual(await columnas('my_requests'), [
    'id', 'status', 'status_label', 'start_at', 'end_at', 'purpose', 'rejection_reason', 'created_at',
    'resolved_at', 'items', 'delivered_at', 'returned_at']);
});

// ------------------------------------------------------------ CA-10.2
test('CA-10.2: entrega completa → en préstamo, con quién y cuándo, historial y aviso', opciones, async () => {
  const id = await aprobada(est1, [[TASCAM, 1], [SOPORTES, 2]], [t(3, '10:00'), t(3, '12:00')]);
  const auditAntes = await contar(`select count(*)::int n from public.audit_log where action = 'request_delivered'`);

  const r = await entregar(idAdmin, id, [TASCAM, SOPORTES]);
  assert.equal(r.ok, true);
  assert.equal(r.status, 'en_prestamo');
  assert.equal(r.delivered_by, idAdmin);
  assert.equal(r.delivered_by_name, 'Admin de Prueba');
  assert.ok(Math.abs(new Date(r.delivered_at).getTime() - Date.now()) < 60_000);

  const s = await solicitud(id);
  assert.equal(s.status, 'en_prestamo');
  assert.equal(s.delivered_by, idAdmin);
  assert.ok(s.delivered_at);
  assert.equal(s.returned_at, null);
  // Las unidades siguen retenidas mientras está en préstamo.
  assert.equal(await activas(id), 3);

  const v = await filas(idAdmin, `select status_label, delivered_by, delivered_by_name, delivered_at,
    returned_by, returned_at from public.admin_requests where id = $1`, [id]);
  assert.equal(v[0].status_label, 'En préstamo');
  assert.equal(v[0].delivered_by, idAdmin);
  assert.equal(v[0].delivered_by_name, 'Admin de Prueba');
  assert.ok(v[0].delivered_at);
  assert.equal(v[0].returned_by, null);
  const m = await filas(est1, 'select status_label, delivered_at, returned_at from public.my_requests where id = $1', [id]);
  assert.equal(m[0].status_label, 'En préstamo');
  assert.ok(m[0].delivered_at);
  assert.equal(m[0].returned_at, null);

  // audit_log
  assert.equal(await contar(`select count(*)::int n from public.audit_log where action = 'request_delivered'`), auditAntes + 1);
  const a = (await db.query(`select actor_id, target_table, target_id, details from public.audit_log
    where action = 'request_delivered' and target_id = $1`, [String(id)])).rows[0];
  assert.equal(a.actor_id, idAdmin);
  assert.equal(a.target_table, 'requests');
  assert.equal(a.details.desde, 'aprobada');
  assert.equal(a.details.hacia, 'en_prestamo');
  assert.equal(a.details.antes_del_inicio, true);
  assert.deepEqual(a.details.items.map((i) => i.product_id).sort((x, y) => x - y), [SOPORTES, TASCAM]);

  // Aviso a la persona, sin unidades concretas ni series.
  const o = (await db.query(`select to_email, to_role, payload from public.email_outbox
    where kind = 'request_delivered' and (payload->>'request_id')::bigint = $1`, [id])).rows;
  assert.equal(o.length, 1);
  assert.equal(o[0].to_email, 'zz-est1@estud.usfq.edu.ec');
  assert.equal(o[0].to_role, null);
  assert.ok(!JSON.stringify(o[0].payload).match(/asset|serial|stock_item|cost/i));

  // Ya no se edita (CA-9.4) ni se vuelve a entregar.
  const e = await como(db, 'authenticated', idAdmin, () => debeFallar(db.query(
    'select public.edit_request($1, $2, $3, $4::jsonb, null)',
    [id, t(4, '10:00'), t(4, '12:00'), JSON.stringify([{ product_id: TASCAM, quantity: 1 }])])));
  assert.equal(e, NO_EDITABLE);
  assert.equal((await entregarError(idAdmin, id, [TASCAM, SOPORTES])).message,
    'La solicitud está «en_prestamo» y no se puede entregar.');
});

test('CA-10.2: con un ítem sin marcar no se entrega y no cambia nada', opciones, async () => {
  const id = await aprobada(est2, [[TASCAM, 1], [SOFTBOX, 1], [OCULUS, 1]], [t(5, '10:00'), t(5, '12:00')]);
  const antes = await foto(id);

  for (const marcados of [[TASCAM, SOFTBOX], [], null, [OCULUS]]) {
    const r = await entregarError(idAdmin, id, marcados);
    assert.equal(r.message, FALTA_ENTREGA, JSON.stringify(marcados));
    assert.equal(r.code, '22023');
  }
  // Un producto que no es de la solicitud, o un nulo, tampoco pasa.
  for (const marcados of [[TASCAM, SOFTBOX, OCULUS, SOPORTES], [TASCAM, SOFTBOX, OCULUS, null]]) {
    assert.equal((await entregarError(idAdmin, id, marcados)).message, NO_COINCIDE, JSON.stringify(marcados));
  }
  assert.deepEqual(await foto(id), antes);

  // Con todos marcados (en cualquier orden, con repetidos) sí se entrega.
  const r = await entregar(idAdmin, id, [OCULUS, TASCAM, SOFTBOX, TASCAM]);
  assert.equal(r.status, 'en_prestamo');
});

test('estado de origen incorrecto: falla con un mensaje claro y no cambia nada', opciones, async () => {
  const W = [t(7, '10:00'), t(7, '12:00')];
  const pendiente = await pedir(est3, [[SOPORTES, 1]], W);
  const rechazada = await pedir(est3, [[SOPORTES, 1]], W);
  await uno(idAdmin, `select public.reject_request($1, 'Sin unidades ese día') j`, [rechazada]);
  const aprob = await aprobada(est3, [[SOPORTES, 1]], W);

  for (const [id, estado] of [[pendiente, 'pendiente'], [rechazada, 'rechazada']]) {
    const antes = await foto(id);
    const r = await entregarError(idAdmin, id, await productos(id));
    assert.equal(r.message, `La solicitud está «${estado}» y no se puede entregar.`);
    assert.equal(r.code, '22023');
    assert.equal((await recibirError(idAdmin, id, await productos(id))).message,
      `La solicitud está «${estado}» y no se puede recibir.`);
    assert.deepEqual(await foto(id), antes);
  }
  // Una aprobada todavía no se puede recibir (primero se entrega).
  assert.equal((await recibirError(idAdmin, aprob, [SOPORTES])).message,
    'La solicitud está «aprobada» y no se puede recibir.');
  // Cancelada y vencida (puestas a mano: no hay RPC que las produzca con estas fechas).
  for (const estado of ['cancelada', 'vencida']) {
    const id = await pedir(est3, [[SOPORTES, 1]], W);
    await db.query('update public.requests set status = $2 where id = $1', [id, estado]);
    assert.equal((await entregarError(idAdmin, id, [SOPORTES])).message,
      `La solicitud está «${estado}» y no se puede entregar.`);
  }
  // Una devuelta no se vuelve a entregar ni a recibir.
  await entregar(idAdmin, aprob, [SOPORTES]);
  await recibir(idAdmin, aprob, [SOPORTES]);
  assert.equal((await entregarError(idAdmin, aprob, [SOPORTES])).message,
    'La solicitud está «devuelta» y no se puede entregar.');
  assert.equal((await recibirError(idAdmin, aprob, [SOPORTES])).message,
    'La solicitud está «devuelta» y no se puede recibir.');
  // Una solicitud que no existe.
  const r = await entregarError(idAdmin, 999_999, [SOPORTES]);
  assert.equal(r.message, 'No encontramos esa solicitud.');
  assert.equal(r.code, 'P0002');
});

test('la entrega funciona con la ventana ya iniciada, y una solicitud en préstamo no vence', opciones, async () => {
  const W = [t(9, '10:00'), t(9, '12:00')];
  const id = await aprobada(est1, [[OCULUS, 1]], W);
  // Simula que el retiro empezó hace una hora (como postgres: el cliente no puede).
  await db.query(`update public.requests set start_at = now() - interval '1 hour', end_at = now() + interval '3 hours'
    where id = $1`, [id]);
  await db.query(`update public.asset_reservations
    set during = tstzrange(now() - interval '1 hour', now() + interval '3 hours', '[)') where request_id = $1`, [id]);

  const r = await entregar(idAdmin, id, [OCULUS]);
  assert.equal(r.status, 'en_prestamo');
  const a = (await db.query(`select details from public.audit_log
    where action = 'request_delivered' and target_id = $1`, [String(id)])).rows[0];
  assert.equal(a.details.antes_del_inicio, false);

  // Los refrescos que vencen pendientes no tocan una en préstamo.
  await uno(est2, 'select public.expire_requests() j');
  await uno(idAdmin, 'select public.expire_requests() j');
  await libres(est2, OCULUS, [t(9, '10:00'), t(9, '12:00')]);
  assert.equal((await solicitud(id)).status, 'en_prestamo');
  assert.equal(await activas(id), 1);
  // Y la unidad sigue ocupada mientras dura la ventana.
  const ahora = await db.query(`select (now() + interval '1 hour') a, (now() + interval '2 hours') b`);
  assert.equal(await libres(est2, OCULUS, [ahora.rows[0].a, ahora.rows[0].b]), 0);
});

// ------------------------------------------------------------ CA-10.4
test('CA-10.4: la devolución libera las unidades y otra persona puede reservarlas', opciones, async () => {
  const W = [t(11, '10:00'), t(11, '12:00')];
  const id = await aprobada(est1, [[TASCAM, 3], [SOFTBOX, 2]], W);
  await entregar(idAdmin, id, [TASCAM, SOFTBOX]);

  // Mientras está en préstamo, nadie más las consigue.
  assert.match(await pedirFalla(est2, [[TASCAM, 1]], W), new RegExp(NO_DISPONIBLE));
  assert.match(await pedirFalla(est2, [[SOFTBOX, 1]], W), new RegExp(NO_DISPONIBLE));
  assert.equal(await libres(est2, TASCAM, W), 0);

  // Checklist incompleto: no se recibe.
  const antes = await foto(id);
  assert.equal((await recibirError(idAdmin, id, [TASCAM])).message, FALTA_DEVOLUCION);
  assert.deepEqual(await foto(id), antes);

  const auditAntes = await contar(`select count(*)::int n from public.audit_log where action = 'request_returned'`);
  const r = await recibir(idAdmin, id, [SOFTBOX, TASCAM]);
  assert.equal(r.ok, true);
  assert.equal(r.status, 'devuelta');
  assert.equal(r.returned_by, idAdmin);
  assert.equal(r.returned_by_name, 'Admin de Prueba');

  const s = await solicitud(id);
  assert.equal(s.status, 'devuelta');
  assert.equal(s.returned_by, idAdmin);
  assert.ok(s.returned_at);
  assert.equal(s.delivered_by, idAdmin, 'la entrega queda registrada');
  assert.equal(await activas(id), 0);
  assert.equal(await libres(est2, TASCAM, W), 3);

  const v = await filas(idAdmin, `select status_label, returned_by, returned_by_name, returned_at
    from public.admin_requests where id = $1`, [id]);
  assert.equal(v[0].status_label, 'Devuelta');
  assert.equal(v[0].returned_by_name, 'Admin de Prueba');
  const m = await filas(est1, 'select status_label, delivered_at, returned_at from public.my_requests where id = $1', [id]);
  assert.equal(m[0].status_label, 'Devuelta');
  assert.ok(m[0].delivered_at && m[0].returned_at);

  // audit_log
  assert.equal(await contar(`select count(*)::int n from public.audit_log where action = 'request_returned'`), auditAntes + 1);
  const a = (await db.query(`select actor_id, details from public.audit_log
    where action = 'request_returned' and target_id = $1`, [String(id)])).rows[0];
  assert.equal(a.actor_id, idAdmin);
  assert.equal(a.details.desde, 'en_prestamo');
  assert.equal(a.details.hacia, 'devuelta');
  assert.equal(a.details.unidades_liberadas, 5);

  // Otra persona reserva las mismas unidades en la misma ventana.
  const otra = await pedir(est2, [[TASCAM, 3], [SOFTBOX, 2]], W);
  assert.equal(await activas(otra), 5);
  const ok = await uno(idAdmin, 'select public.approve_request($1) j', [otra]);
  assert.equal(ok.ok, true);
});

// ------------------------------------------------------------ CA-10.5
test('CA-10.5: un estudiante recibe error de permiso y no cambia nada', opciones, async () => {
  const W = [t(13, '10:00'), t(13, '12:00')];
  const id = await aprobada(est1, [[SOPORTES, 1]], W);
  const antes = await foto(id);
  for (const uid of [est1, est2]) {
    const r = await entregarError(uid, id, [SOPORTES]);
    assert.equal(r.message, SOLO_ADMIN);
    assert.equal(r.code, '42501');
  }
  assert.deepEqual(await foto(id), antes);

  await entregar(idAdmin, id, [SOPORTES]);
  const antes2 = await foto(id);
  const r = await recibirError(est1, id, [SOPORTES]);
  assert.equal(r.message, SOLO_ADMIN);
  assert.equal(r.code, '42501');
  assert.deepEqual(await foto(id), antes2);

  // anon ni siquiera puede ejecutarlas; la función privada no la ejecuta nadie.
  for (const sql of ['select public.deliver_request(1, array[1]::bigint[])', 'select public.return_request(1, array[1]::bigint[])']) {
    assert.match((await error('anon', null, sql)).message, /permission denied/);
  }
  assert.match((await error('authenticated', est1, `select private.exigir_checklist(1, array[1]::bigint[], 'x')`)).message,
    /permission denied/);
  // Tampoco por escritura directa.
  assert.match((await error('authenticated', est1,
    `update public.requests set status = 'en_prestamo', delivered_by = $2 where id = $1`, [id, est1])).message,
  /permission denied|solo cambian/);
});

test('las funciones son SECURITY DEFINER con search_path vacío y los permisos son los esperados', opciones, async () => {
  const f = await db.query(`select p.proname, p.prosecdef, p.proconfig from pg_proc p
    where p.proname in ('deliver_request', 'return_request') order by 1`);
  assert.equal(f.rows.length, 2);
  for (const x of f.rows) {
    assert.equal(x.prosecdef, true, x.proname);
    assert.deepEqual(x.proconfig, ['search_path=""'], x.proname);
  }
  const p = await db.query(`select
      has_function_privilege('anon', 'public.deliver_request(bigint, bigint[])', 'execute') anon_e,
      has_function_privilege('anon', 'public.return_request(bigint, bigint[])', 'execute') anon_r,
      has_function_privilege('authenticated', 'public.deliver_request(bigint, bigint[])', 'execute') aut_e,
      has_function_privilege('authenticated', 'public.return_request(bigint, bigint[])', 'execute') aut_r,
      has_function_privilege('authenticated', 'private.exigir_checklist(bigint, bigint[], text)', 'execute') priv`);
  assert.deepEqual(p.rows[0], { anon_e: false, anon_r: false, aut_e: true, aut_r: true, priv: false });
});
