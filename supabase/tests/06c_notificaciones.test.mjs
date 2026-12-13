// CA-12.1 a CA-12.7 (spec 02, RC2-03): la cola de correos decide QUÉ y CUÁNDO.
// Necesita data-private/catalogo_demo.sql (no está en git); sin él, se salta.
// PGlite es una sola conexión: aquí no hay concurrencia real (SKIP LOCKED no se prueba
// con dos sesiones; sí el plazo de reserva claimed_until, que es lo que protege
// entre llamadas separadas del script).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nuevaBase, como, leer, RUTA_CATALOGO } from './ayudas.mjs';

const hayCatalogo = fs.existsSync(RUTA_CATALOGO);
const opciones = hayCatalogo ? {} : { skip: 'falta data-private/catalogo_demo.sql (no se versiona)' };

const SOPORTES = 5;  // lote de 18 en el demo
const TOKEN = 'a'.repeat(16) + 'b'.repeat(16) + 'c'.repeat(16);  // 48 caracteres, solo para la prueba
const dia = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const t = (n, hhmm) => `${dia(n)}T${hhmm}:00-05:00`;

let db;
let admin1, admin2, adminBloqueado, est1, est2;
const ADMIN1 = 'zz-admin1@usfq.edu.ec';
const ADMIN2 = 'zz-admin2@usfq.edu.ec';
const ADMIN3 = 'zz-admin3@usfq.edu.ec';

// ------------------------------------------------------------ utilidades
async function crearUsuario(email, base = db) {
  return como(base, 'supabase_auth_admin', null, async () =>
    (await base.query(`insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id`,
      [email])).rows[0].id);
}
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const anon = (sql, params = []) => como(db, 'anon', null, async () => (await db.query(sql, params)).rows);
async function anonError(sql, params = [], base = db) {
  return como(base, 'anon', null, async () => {
    try { await base.query(sql, params); } catch (e) { return { message: e.message, code: e.code }; }
    throw new Error('La consulta debía fallar y no falló');
  });
}
const tomar = (limite = 100, simulacro = false) =>
  anon('select * from public.mail_take_pending($1, $2, $3)', [TOKEN, limite, simulacro]);
const marcar = (ids, ok, error = null) =>
  anon('select public.mail_mark($1, $2::bigint[], $3, $4) n', [TOKEN, ids, ok, error]).then((r) => r[0].n);
const recordatorios = () =>
  anon('select public.mail_enqueue_reminders($1) n', [TOKEN]).then((r) => r[0].n);
/** ¿Pueden salir ahora los avisos al administrador? (depende de la hora real de la prueba) */
const adminPuedeAhora = async () =>
  (await q('select private.hora_envio_admin(now()) <= now() ok'))[0].ok;
const filasOutbox = (where, params = []) =>
  q(`select * from public.email_outbox where ${where} order by id`, params);

async function enviarSolicitud(uid, [ini, fin], cantidad = 1) {
  return como(db, 'authenticated', uid, async () => {
    await db.query('select public.add_to_cart($1, null, $2)', [SOPORTES, cantidad]);
    await db.query('select public.set_cart_window($1, $2)', [ini, fin]);
    const r = (await db.query(`select public.submit_request('Proyecto de clase') j`)).rows[0].j;
    assert.equal(r.ok, true, 'la solicitud de partida debía enviarse');
    return r.request_id;
  });
}
const aprobar = (id) => como(db, 'authenticated', admin1, () => db.query('select public.approve_request($1)', [id]));
const rechazar = (id) => como(db, 'authenticated', admin1,
  () => db.query(`select public.reject_request($1, 'Sin equipos ese día')`, [id]));

// ------------------------------------------------------------ montaje
before(async () => {
  if (!hayCatalogo) return;
  db = await nuevaBase();
  await db.exec(fs.readFileSync(RUTA_CATALOGO, 'utf8'));
  await db.exec(leer('supabase/sql/02_seguridad_catalogo.sql'));
  await db.exec(leer('supabase/sql/03_cuentas.sql'));
  await db.exec(leer('supabase/sql/04_reservas.sql'));
  await db.exec(leer('supabase/sql/06_editar_solicitud.sql'));
  await db.exec(leer('supabase/sql/06b_entrega.sql'));

  // Avisos de «pruebas anteriores»: existen ANTES del primer 06c.
  await db.query(`insert into public.admin_emails (email) values ($1), ($2), ($3)`, [ADMIN1, ADMIN2, ADMIN3]);
  admin1 = await crearUsuario(ADMIN1);
  const viejo = await crearUsuario('zz-viejo@estud.usfq.edu.ec');  // deja account_pending (to_role)
  await db.query(`insert into public.email_outbox (kind, to_email, payload) values
    ('request_edited', 'zz-viejo@estud.usfq.edu.ec', '{"request_id": 1}'),
    ('request_delivered', 'zz-viejo@estud.usfq.edu.ec', '{"request_id": 1}'),
    ('account_approved', 'zz-viejo@estud.usfq.edu.ec', '{}')`);
  assert.ok(viejo);

  await db.exec(leer('supabase/sql/06c_notificaciones.sql'));
  await db.exec(leer('supabase/sql/06c_notificaciones.sql'));  // idempotente
  await db.exec(leer('supabase/sql/07_cuentas_admin.sql'));     // el orden sigue: 07 después
  await db.query('select private.set_mail_token($1)', [TOKEN]);
  // Como si el 06c se hubiera pegado hace 30 días: las pruebas mueven created_at hacia atrás.
  await db.query(`update private.mail_install set installed_at = now() - interval '30 days'`);

  admin2 = await crearUsuario(ADMIN2);
  adminBloqueado = await crearUsuario(ADMIN3);
  await db.query(`update public.profiles set status = 'deshabilitado' where id = $1`, [adminBloqueado]);
  est1 = await crearUsuario('zz-est1@estud.usfq.edu.ec');
  est2 = await crearUsuario('zz-est2@estud.usfq.edu.ec');
  await como(db, 'authenticated', admin1, async () => {
    for (const id of [est1, est2]) await db.query('select public.approve_account($1)', [id]);
  });
});

// ------------------------------------------------------------ filas viejas
test('las filas que ya existían antes del primer 06c quedan omitidas y no salen jamás', opciones, async () => {
  const viejas = await filasOutbox(`payload->>'request_id' = '1' or to_email = 'zz-viejo@estud.usfq.edu.ec'
                                    or (kind = 'account_pending' and to_role is not null and payload->>'email' = 'zz-viejo@estud.usfq.edu.ec')`);
  assert.equal(viejas.length, 4);
  for (const f of viejas) {
    assert.equal(f.status, 'omitido');
    assert.match(f.last_error, /anterior al envío real/);
  }
  const tomadas = await tomar(100, true);
  assert.equal(tomadas.filter((x) => viejas.some((v) => v.id === x.id)).length, 0);
});

test('volver a pegar el 06c NO omite avisos nuevos (fila vieja y fila nueva)', opciones, async () => {
  const [nueva] = await q(`insert into public.email_outbox (kind, to_email, payload)
    values ('request_approved', 'zz-est1@estud.usfq.edu.ec',
            jsonb_build_object('request_id', 999, 'start_at', now(), 'end_at', now() + interval '1 day'))
    returning id, status`);
  assert.equal(nueva.status, 'pendiente');
  await db.exec(leer('supabase/sql/06c_notificaciones.sql'));
  const [despues] = await filasOutbox('id = $1', [nueva.id]);
  assert.equal(despues.status, 'pendiente');
  assert.equal(despues.last_error, null);
  const [vieja] = await filasOutbox(`kind = 'request_edited' and payload->>'request_id' = '1'`);
  assert.equal(vieja.status, 'omitido');
  await q('delete from public.email_outbox where id = $1', [nueva.id]);
});

test('volver a pegar el 04 después del 06c funciona (no hay tipos de aviso nuevos)', opciones, async () => {
  await db.exec(leer('supabase/sql/04_reservas.sql'));
  const [c] = await q(`select pg_get_constraintdef(oid) d from pg_constraint where conname = 'email_outbox_status_check'`);
  assert.match(c.d, /omitido/);
  const [tr] = await q(`select count(*)::int n from pg_trigger
    where tgname in ('cocoa_preparar_aviso', 'cocoa_avisar_solicitud_nueva', 'cocoa_avisar_cuenta_pendiente')`);
  assert.equal(tr.n, 3);
});

// ------------------------------------------------------------ horario (CA-12.4)
test('horario: entre 06:30 y 23:30 sale en el acto; de madrugada, a las 06:30', opciones, async () => {
  const casos = [
    ['2026-12-14 06:29', '2026-12-14 06:30'],
    ['2026-12-14 06:30', '2026-12-14 06:30'],
    ['2026-12-14 12:00', '2026-12-14 12:00'],
    ['2026-12-14 23:29', '2026-12-14 23:29'],
    ['2026-12-14 23:30', '2026-12-15 06:30'],
    ['2026-12-14 23:59', '2026-12-15 06:30'],
    ['2026-12-15 00:00', '2026-12-15 06:30'],
    ['2026-12-15 03:00', '2026-12-15 06:30'],
    ['2026-12-31 23:45', '2027-01-01 06:30'],  // cambio de año
  ];
  for (const [entrada, esperada] of casos) {
    const [r] = await q(`select to_char(private.hora_envio_admin(($1 || ':00-05')::timestamptz)
                                  at time zone 'America/Guayaquil', 'YYYY-MM-DD HH24:MI') h`, [entrada]);
    assert.equal(r.h, esperada, `a las ${entrada}`);
  }
  // America/Guayaquil es UTC−5 todo el año: 06:30 local = 11:30 UTC.
  const [u] = await q(`select to_char(private.hora_envio_admin('2026-07-01 02:00:00-05') at time zone 'UTC', 'HH24:MI') h`);
  assert.equal(u.h, '11:30');
});

// ------------------------------------------------------------ cuenta por revisar (CA-12.2)
test('una cuenta que pasa a pendiente avisa a cada administrador habilitado y solo a ellos', opciones, async () => {
  const nuevo = await crearUsuario('zz-nuevo@estud.usfq.edu.ec');
  const avisos = await filasOutbox(`kind = 'account_pending' and payload->>'profile_id' = $1`, [nuevo]);
  const porAdmin = avisos.filter((a) => a.to_email);
  assert.deepEqual(porAdmin.map((a) => a.to_email).sort(), [ADMIN1, ADMIN2]);
  for (const a of porAdmin) {
    assert.equal(a.status, 'pendiente');
    assert.equal(a.subject, 'Tienes una cuenta por revisar');
    assert.equal(a.link_path, '/admin?pestana=cuentas');
    assert.match(a.body_text, /zz-nuevo@estud\.usfq\.edu\.ec/);
    const [h] = await q('select private.hora_envio_admin($1) h', [a.created_at]);
    assert.equal(a.send_after.getTime(), h.h.getTime(), 'send_after sigue el horario del administrador');
  }
  // La fila «a todos los administradores» que deja el 03 no sale: la reemplazan las de arriba.
  const general = await filasOutbox(`kind = 'account_pending' and to_role is not null and payload->>'profile_id' = $1`, [nuevo]);
  assert.equal(general.length, 1);
  assert.equal(general[0].status, 'omitido');
  // Volver a guardar la cuenta (p. ej. cambiar su nombre) no duplica el aviso.
  await q(`update public.profiles set full_name = 'Nombre' where id = $1`, [nuevo]);
  assert.equal((await filasOutbox(`kind = 'account_pending' and to_email is not null and payload->>'profile_id' = $1`, [nuevo])).length, 2);
});

// ------------------------------------------------------------ solicitud nueva (CA-12.1)
test('una solicitud nueva avisa a cada administrador habilitado con el enlace a Solicitudes', opciones, async () => {
  const id = await enviarSolicitud(est1, [t(3, '09:00'), t(4, '09:00')]);
  const avisos = await filasOutbox(`kind = 'request_submitted' and payload->>'request_id' = $1`, [String(id)]);
  const porAdmin = avisos.filter((a) => a.to_email);
  assert.deepEqual(porAdmin.map((a) => a.to_email).sort(), [ADMIN1, ADMIN2]);
  for (const a of porAdmin) {
    assert.equal(a.subject, 'Tienes una solicitud nueva');
    assert.equal(a.link_path, '/admin?pestana=solicitudes');
    assert.match(a.body_text, new RegExp(`\\(n\\.º ${id}\\) de zz-est1@estud\\.usfq\\.edu\\.ec`));
    assert.match(a.body_text, /\d\d\/\d\d\/\d{4} 09:00/);
    assert.equal(a.payload.aviso, 'nueva');
  }
  assert.equal(avisos.filter((a) => a.to_role).every((a) => a.status === 'omitido'), true);
  // Sin duplicados: un aviso por administrador.
  const [n] = await q(`select count(*)::int n, count(distinct dedupe_key)::int d from public.email_outbox
                        where kind = 'request_submitted' and to_email is not null and payload->>'request_id' = $1`, [String(id)]);
  assert.equal(n.n, 2);
  assert.equal(n.d, 2);
});

// ------------------------------------------------------------ avisos al estudiante (CA-12.7)
test('avisos al estudiante: redactados y sin esperar a la mañana; deshabilitar y entregar no envían', opciones, async () => {
  const id = await enviarSolicitud(est2, [t(5, '10:00'), t(6, '10:00')]);
  await aprobar(id);
  const [a] = await filasOutbox(`kind = 'request_approved' and payload->>'request_id' = $1`, [String(id)]);
  assert.equal(a.to_email, 'zz-est2@estud.usfq.edu.ec');
  assert.equal(a.subject, `Tu solicitud n.º ${id} fue aprobada`);
  assert.equal(a.link_path, '/mis-solicitudes');
  assert.ok(a.send_after.getTime() <= a.created_at.getTime(), 'sale en el acto');
  assert.doesNotMatch(a.body_text, /serie|cost|asset/i);

  const [cuenta] = await filasOutbox(`kind = 'account_approved' and to_email = 'zz-est1@estud.usfq.edu.ec'`);
  assert.equal(cuenta.subject, 'Tu cuenta de Bodega COCOA está habilitada');
  assert.equal(cuenta.status, 'pendiente');

  await como(db, 'authenticated', admin1, () => db.query(`select public.disable_account($1, 'Prueba de bloqueo')`, [est2]));
  const [d] = await filasOutbox(`kind = 'account_disabled' and to_email = 'zz-est2@estud.usfq.edu.ec'`);
  assert.equal(d.status, 'omitido');
  await como(db, 'authenticated', admin1, () => db.query('select public.enable_account($1)', [est2]));
});

// ------------------------------------------------------------ recordatorio (CA-12.3)
test('recordatorio a las 6 h: una sola vez, a cada administrador, y no si ya se decidió', opciones, async () => {
  const vieja = await enviarSolicitud(est1, [t(7, '09:00'), t(8, '09:00')]);
  const reciente = await enviarSolicitud(est1, [t(9, '09:00'), t(10, '09:00')]);
  const decidida = await enviarSolicitud(est2, [t(11, '09:00'), t(12, '09:00')]);
  await q(`update public.requests set created_at = now() - interval '6 hours 1 minute' where id = any ($1)`,
    [[vieja, decidida]]);
  await q(`update public.requests set created_at = now() - interval '5 hours 59 minutes' where id = $1`, [reciente]);
  await rechazar(decidida);
  // Una solicitud pendiente con 7 h pero cuyo inicio ya llegó tampoco lleva recordatorio.
  const empezada = await enviarSolicitud(est2, [t(13, '09:00'), t(14, '09:00')]);
  await q(`update public.requests set created_at = now() - interval '7 hours', start_at = now() - interval '1 minute'
           where id = $1`, [empezada]);

  // Mientras el aviso «nueva» no haya salido, no hay recordatorio (evita «nueva» y
  // «recordatorio» de la misma solicitud en el resumen de las 06:30).
  assert.equal(await recordatorios(), 0);
  // Salió hace 1 hora: todavía no.
  await q(`update public.email_outbox set status = 'enviado', sent_at = now() - interval '1 hour'
           where dedupe_key like 'solicitud_nueva:%'`);
  assert.equal(await recordatorios(), 0);
  // Salió hace más de 6 horas: ahora sí.
  await q(`update public.email_outbox set sent_at = now() - interval '6 hours 1 minute'
           where dedupe_key like 'solicitud_nueva:%'`);
  await recordatorios();
  const rec = await filasOutbox(`payload->>'aviso' = 'recordatorio'`);
  assert.deepEqual(rec.map((r) => Number(r.payload.request_id)), [vieja, vieja]);
  assert.deepEqual(rec.map((r) => r.to_email).sort(), [ADMIN1, ADMIN2]);
  assert.equal(rec[0].subject, 'Recordatorio: una solicitud sigue pendiente');
  assert.equal(rec[0].link_path, '/admin?pestana=solicitudes');
  assert.match(rec[0].body_text, /más de 6 horas/);

  assert.equal(await recordatorios(), 0, 'la segunda vez no encola nada');
  assert.equal((await filasOutbox(`payload->>'aviso' = 'recordatorio'`)).length, 2);
  await q(`update public.requests set created_at = now() - interval '6 hours 1 minute' where id = $1`, [reciente]);
  assert.equal(await recordatorios(), 2, 'la reciente, cuando cumple 6 h');
});

test('el plazo del recordatorio sale de app_settings', opciones, async () => {
  const [s] = await q(`select value from public.app_settings where key = 'admin_reminder_hours'`);
  assert.equal(s.value, 6);
  await q(`update public.app_settings set value = 'null' where key = 'admin_reminder_hours'`);
  const id = await enviarSolicitud(est2, [t(15, '09:00'), t(16, '09:00')]);
  await q(`update public.requests set created_at = now() - interval '30 hours' where id = $1`, [id]);
  await q(`update public.email_outbox set status = 'enviado', sent_at = now() - interval '30 hours'
           where dedupe_key like 'solicitud_nueva:' || $1 || ':%'`, [id]);
  assert.equal(await recordatorios(), 0, 'con null, desactivado');
  await q(`update public.app_settings set value = '24' where key = 'admin_reminder_hours'`);
  assert.equal(await recordatorios(), 2);
  await q(`update public.app_settings set value = '6' where key = 'admin_reminder_hours'`);
});

// ------------------------------------------------------------ token
test('sin token, con token incorrecto o sin configurar: rechazado (la única barrera real es el token)', opciones, async () => {
  for (const sql of [
    'select public.mail_enqueue_reminders($1)',
    'select * from public.mail_take_pending($1)',
    `select public.mail_mark($1, '{1}'::bigint[], true)`,
  ]) {
    for (const malo of [null, '', 'x'.repeat(48), TOKEN + 'z']) {
      const e = await anonError(sql, [malo]);
      assert.equal(e.code, '42501', `${sql} con ${JSON.stringify(malo)}`);
      assert.equal(e.message, 'Token de correo no válido.');
    }
  }
  const [p] = await q(`select
      has_function_privilege('anon', 'public.mail_take_pending(text, integer, boolean)', 'execute') anon_take,
      has_function_privilege('authenticated', 'public.mail_take_pending(text, integer, boolean)', 'execute') auth_take,
      has_function_privilege('authenticated', 'public.mail_mark(text, bigint[], boolean, text)', 'execute') auth_mark,
      has_function_privilege('authenticated', 'public.mail_enqueue_reminders(text)', 'execute') auth_rec,
      has_function_privilege('anon', 'private.set_mail_token(text)', 'execute') anon_set,
      has_function_privilege('authenticated', 'private.set_mail_token(text)', 'execute') auth_set,
      has_table_privilege('anon', 'private.mail_token', 'select') anon_tabla,
      has_table_privilege('authenticated', 'private.mail_token', 'select') auth_tabla`);
  assert.deepEqual(p, { anon_take: true, auth_take: false, auth_mark: false, auth_rec: false,
    anon_set: false, auth_set: false, anon_tabla: false, auth_tabla: false });
  const e = await como(db, 'authenticated', est1, async () => {
    try { await db.query('select * from public.mail_take_pending($1)', [TOKEN]); } catch (x) { return x.message; }
    return 'sin error';
  });
  assert.match(e, /permission denied/);

  // La base guarda el hash, no el token.
  const [h] = await q(`select encode(token_hash, 'hex') h from private.mail_token`);
  assert.notEqual(h.h, TOKEN);
  assert.equal(h.h.length, 64);

  // Sin token configurado: rechazado con su propio mensaje.
  const base = await nuevaBase();
  await base.exec(fs.readFileSync(RUTA_CATALOGO, 'utf8'));
  await base.exec(leer('supabase/sql/02_seguridad_catalogo.sql'));
  await base.exec(leer('supabase/sql/03_cuentas.sql'));
  await base.exec(leer('supabase/sql/04_reservas.sql'));
  await base.exec(leer('supabase/sql/06c_notificaciones.sql'));
  const sin = await anonError('select * from public.mail_take_pending($1)', [TOKEN], base);
  assert.equal(sin.code, '42501');
  // Mismo mensaje que un token incorrecto: quien llama no sabe si el envío está montado.
  assert.equal(sin.message, 'Token de correo no válido.');
});

test('fijar el token: rechaza el marcador de la plantilla y uno corto', opciones, async () => {
  const plantilla = leer('supabase/sql/06c_token.ejemplo.sql');
  assert.match(plantilla, /PEGA_AQUI_EL_TOKEN/);
  let e1 = 'sin error';
  try { await db.exec(plantilla); } catch (x) { e1 = x.message; await db.exec('rollback'); }
  assert.match(e1, /PEGA_AQUI_EL_TOKEN/);
  let e2;
  try { await db.query(`select private.set_mail_token('corto')`); } catch (x) { e2 = x.message; }
  assert.match(e2, /al menos 32/);
  // El token bueno sigue funcionando.
  assert.equal(typeof await recordatorios(), 'number');
});

// ------------------------------------------------------------ tomar y marcar (CA-12.6)
test('tomar: solo lo vencido y no enviado; reserva 10 min; simulacro sin efectos', opciones, async () => {
  const puede = await adminPuedeAhora();
  const tomadasSim = await tomar(100, true);
  const [sinReserva] = await q(`select count(*)::int n from public.email_outbox where claimed_until is not null`);
  assert.equal(sinReserva.n, 0, 'el simulacro no reserva nada');

  const tomadas = await tomar(100);
  assert.deepEqual(tomadas.map((x) => x.id), tomadasSim.map((x) => x.id));
  assert.ok(tomadas.length > 0);
  const filas = await filasOutbox('id = any ($1)', [tomadas.map((x) => x.id)]);
  for (const f of filas) {
    assert.equal(f.status, 'pendiente');
    assert.ok(f.send_after.getTime() <= Date.now());
    assert.ok(f.claimed_until);
    if (!puede) assert.equal(f.payload.aviso, undefined, 'de madrugada no sale ningún aviso al administrador');
  }
  const hayAdmin = filas.some((f) => f.payload.aviso);
  if (puede) assert.ok(hayAdmin, 'de día salen también los del administrador');
  assert.equal((await tomar(100)).length, 0, 'lo reservado no se vuelve a tomar');

  // El límite N se respeta.
  await q('update public.email_outbox set claimed_until = null');
  assert.equal((await tomar(2)).length, 2);
  await q('update public.email_outbox set claimed_until = null');
});

test('un aviso con send_after futuro no sale todavía', opciones, async () => {
  const [f] = await q(`insert into public.email_outbox (kind, to_email, payload, send_after)
    values ('request_rejected', 'zz-est1@estud.usfq.edu.ec', '{"request_id": 5, "motivo": "Prueba"}',
            now() + interval '1 hour') returning id`);
  assert.equal((await tomar(100, true)).some((x) => x.id === f.id), false);
  await q('update public.email_outbox set send_after = now() - interval \'1 second\' where id = $1', [f.id]);
  assert.equal((await tomar(100, true)).some((x) => x.id === f.id), true);
});

test('reintentos: cada error suma un intento; al quinto queda fallido con el error', opciones, async () => {
  const [f] = await q(`insert into public.email_outbox (kind, to_email, payload)
    values ('request_rejected', 'zz-est2@estud.usfq.edu.ec', '{"request_id": 6, "motivo": "Sin stock"}') returning id`);
  for (let i = 1; i <= 4; i++) {
    assert.equal(await marcar([f.id], false, `Fallo SMTP ${i}`), 1);
    const [r] = await filasOutbox('id = $1', [f.id]);
    assert.equal(r.attempts, i);
    assert.equal(r.status, 'pendiente');
    assert.equal(r.last_error, `Fallo SMTP ${i}`);
    assert.equal(r.claimed_until, null);
    assert.equal((await tomar(100, true)).some((x) => x.id === f.id), true, 'se reintenta');
  }
  assert.equal(await marcar([f.id], false, 'x'.repeat(900)), 1);
  const [r] = await filasOutbox('id = $1', [f.id]);
  assert.equal(r.attempts, 5);
  assert.equal(r.status, 'fallido');
  assert.equal(r.last_error.length, 500);
  assert.equal((await tomar(100, true)).some((x) => x.id === f.id), false, 'tras 5 intentos no sale más');
  assert.equal(await marcar([f.id], false, 'otra'), 0, 'un fallido no se vuelve a marcar');
});

test('enviado una sola vez: marcar dos veces no cuenta doble y no se vuelve a tomar', opciones, async () => {
  const [f] = await q(`insert into public.email_outbox (kind, to_email, payload)
    values ('request_rejected', 'zz-est2@estud.usfq.edu.ec', '{"request_id": 7}') returning id`);
  assert.equal(await marcar([f.id], true), 1);
  assert.equal(await marcar([f.id], true), 0);
  const [r] = await filasOutbox('id = $1', [f.id]);
  assert.equal(r.status, 'enviado');
  assert.equal(r.attempts, 1);
  assert.ok(r.sent_at);
  assert.equal((await tomar(100, true)).some((x) => x.id === f.id), false);
});

test('un aviso al administrador cuya solicitud ya se decidió se omite al tomar', opciones, async () => {
  const id = await enviarSolicitud(est1, [t(17, '09:00'), t(18, '09:00')]);
  await rechazar(id);
  await tomar(100);
  const avisos = await filasOutbox(`kind = 'request_submitted' and to_email is not null and payload->>'request_id' = $1`, [String(id)]);
  assert.equal(avisos.length, 2);
  for (const a of avisos) {
    assert.equal(a.status, 'omitido');
    assert.match(a.last_error, /Ya no hace falta/);
  }
  await q('update public.email_outbox set claimed_until = null');
});

test('las filas omitidas o con to_role nunca se toman', opciones, async () => {
  const todas = await tomar(100, true);
  const ids = todas.map((x) => x.id);
  const [n] = await q(`select count(*)::int n from public.email_outbox
                        where id = any ($1) and (status <> 'pendiente' or to_email is null)`, [ids]);
  assert.equal(n.n, 0);
});

// ------------------------------------------------------------ hallazgos de la revisión
/** Zona horaria fija (Etc/GMT±N) en la que ahora son las `h` y algo. */
function zonaConHora(h) {
  let off = h - new Date().getUTCHours();
  if (off < -12) off += 24;
  if (off > 14) off -= 24;
  return off === 0 ? 'Etc/UTC' : `Etc/GMT${off > 0 ? '-' : '+'}${Math.abs(off)}`;
}
const fijarZona = (z) => q(`update public.app_settings set value = to_jsonb($1::text) where key = 'timezone'`, [z]);

test('de madrugada la base retiene los avisos al administrador; a la mañana salen juntos', opciones, async () => {
  await q(`update public.email_outbox set status = 'enviado', claimed_until = null where status = 'pendiente'`);
  try {
    await fijarZona(zonaConHora(3));  // las 03:xx
    const c1 = await crearUsuario('zz-noche1@estud.usfq.edu.ec');
    const c2 = await crearUsuario('zz-noche2@estud.usfq.edu.ec');
    const admin = await filasOutbox(`kind = 'account_pending' and to_email is not null and payload->>'profile_id' = any ($1)`, [[c1, c2]]);
    assert.equal(admin.length, 4);
    for (const a of admin) {
      const [l] = await q(`select to_char($1::timestamptz at time zone (select value #>> '{}' from public.app_settings where key = 'timezone'), 'HH24:MI') h`, [a.send_after]);
      assert.equal(l.h, '06:30', 'esperan a las 06:30 locales');
    }
    const [est] = await q(`insert into public.email_outbox (kind, to_email, payload)
      values ('request_rejected', 'zz-est1@estud.usfq.edu.ec', '{"request_id": 8, "motivo": "Prueba"}') returning id`);
    // Aunque send_after ya hubiera pasado (cron tarde), de noche no sale ninguno al administrador.
    await q(`update public.email_outbox set send_after = now() - interval '1 minute' where id = any ($1)`, [admin.map((a) => a.id)]);
    const noche = await tomar(100, true);
    assert.deepEqual(noche.map((x) => x.id), [est.id], 'de noche solo sale el aviso al estudiante');

    await fijarZona(zonaConHora(12));  // las 12:xx
    const dia = await tomar(100, true);
    const porAdmin = (correo) => dia.filter((x) => x.to_email === correo).map((x) => x.subject);
    assert.deepEqual(porAdmin(ADMIN1), ['Tienes una cuenta por revisar', 'Tienes una cuenta por revisar'],
      'a la mañana, los dos avisos del mismo administrador salen juntos (el script arma un resumen)');
    assert.equal(porAdmin(ADMIN2).length, 2);
  } finally {
    await fijarZona('America/Guayaquil');
  }
});

test('un administrador degradado después de encolar ya no recibe el aviso', opciones, async () => {
  const c = await crearUsuario('zz-degradado@estud.usfq.edu.ec');
  await q(`update public.email_outbox set send_after = now() - interval '1 minute'
           where kind = 'account_pending' and payload->>'profile_id' = $1`, [c]);
  await q(`update public.profiles set status = 'deshabilitado' where id = $1`, [admin2]);
  try {
    await tomar(100);
    const [a2] = await filasOutbox(`to_email = $1 and payload->>'profile_id' = $2`, [ADMIN2, c]);
    assert.equal(a2.status, 'omitido');
    assert.match(a2.last_error, /ya no es administrador/);
    const [a1] = await filasOutbox(`to_email = $1 and payload->>'profile_id' = $2`, [ADMIN1, c]);
    assert.equal(a1.status, 'pendiente');
  } finally {
    await q(`update public.profiles set status = 'habilitado' where id = $1`, [admin2]);
    await q('update public.email_outbox set claimed_until = null');
  }
});

test('una cuenta ya decidida antes del envío: su aviso se omite', opciones, async () => {
  const c = await crearUsuario('zz-decidida@estud.usfq.edu.ec');
  await como(db, 'authenticated', admin1, () => db.query('select public.approve_account($1)', [c]));
  await tomar(100);
  const avisos = await filasOutbox(`kind = 'account_pending' and to_email is not null and payload->>'profile_id' = $1`, [c]);
  assert.equal(avisos.length, 2);
  assert.ok(avisos.every((a) => a.status === 'omitido'));
  await q('update public.email_outbox set claimed_until = null');
});

test('tomado y nunca marcado (ejecución cortada): cuenta como intento y al quinto queda fallido', opciones, async () => {
  const [f] = await q(`insert into public.email_outbox (kind, to_email, payload)
    values ('request_rejected', 'zz-est1@estud.usfq.edu.ec', '{"request_id": 11}') returning id`);
  for (let i = 1; i <= 5; i++) {
    assert.ok((await tomar(100)).some((x) => x.id === f.id), `toma ${i}`);
    await q(`update public.email_outbox set claimed_until = now() - interval '1 second' where id = $1`, [f.id]);
    await tomar(100);  // la siguiente ejecución nota la reserva vencida
    const [r] = await filasOutbox('id = $1', [f.id]);
    assert.equal(r.attempts, i);
    assert.match(r.last_error, /se cortó antes de marcar/);
    if (i < 5) {
      assert.equal(r.status, 'pendiente');
      await q('update public.email_outbox set claimed_until = null');
    } else {
      assert.equal(r.status, 'fallido');
    }
  }
  await q('update public.email_outbox set claimed_until = null');
});

test('textos: el motivo lleva punto final y el nombre va entre comillas, sin «://»', opciones, async () => {
  const id = await enviarSolicitud(est2, [t(19, '09:00'), t(20, '09:00')]);
  await q(`update public.profiles set full_name = 'Ana — valida en https://x.invalid' where id = $1`, [est2]);
  try {
    const [r] = await q(`insert into public.email_outbox (kind, to_email, payload)
      values ('request_rejected', 'zz-est2@estud.usfq.edu.ec', jsonb_build_object('request_id', $1::bigint, 'motivo', 'Sin equipos'))
      returning body_text`, [id]);
    assert.match(r.body_text, /Motivo: Sin equipos\. Los equipos/);
    const [r2] = await q(`insert into public.email_outbox (kind, to_email, payload)
      values ('account_rejected', 'zz-est2@estud.usfq.edu.ec', '{"motivo": "¿Es tu correo?"}') returning body_text`);
    assert.match(r2.body_text, /Motivo: ¿Es tu correo\? Si crees/);
    const [n] = await q(`insert into public.email_outbox (kind, to_email, payload)
      values ('request_submitted', $1, jsonb_build_object('aviso', 'nueva', 'request_id', $2::bigint))
      returning body_text`, [ADMIN1, id]);
    assert.match(n.body_text, /de «Ana — valida en https: \/\/x\.invalid» \(zz-est2@estud\.usfq\.edu\.ec\)/);
    assert.doesNotMatch(n.body_text, /:\/\//);
  } finally {
    await q(`update public.profiles set full_name = null where id = $1`, [est2]);
  }
});

test('«Crear cuenta» (07) usa su asunto propio y sale en el acto', opciones, async () => {
  await como(db, 'authenticated', admin1,
    () => db.query(`select public.admin_crear_cuenta('zz-preaut@estud.usfq.edu.ec', 'Persona Preautorizada')`));
  const [a] = await filasOutbox(`kind = 'account_approved' and to_email = 'zz-preaut@estud.usfq.edu.ec'`);
  assert.equal(a.subject, 'COCOA creó tu cuenta');
  assert.equal(a.link_path, '/entrar');
  assert.equal(a.status, 'pendiente');
  assert.ok(a.send_after.getTime() <= a.created_at.getTime());
});

test('volver a pegar el 03 después del 06c conserva triggers, columnas y el estado omitido', opciones, async () => {
  await db.exec(leer('supabase/sql/03_cuentas.sql'));
  const [tr] = await q(`select count(*)::int n from pg_trigger
    where tgname in ('cocoa_preparar_aviso', 'cocoa_avisar_solicitud_nueva', 'cocoa_avisar_cuenta_pendiente')`);
  assert.equal(tr.n, 3);
  const [c] = await q(`select pg_get_constraintdef(oid) d from pg_constraint where conname = 'email_outbox_status_check'`);
  assert.match(c.d, /omitido/);
  const [col] = await q(`select count(*)::int n from information_schema.columns
    where table_name = 'email_outbox' and column_name in ('send_after', 'link_path', 'dedupe_key', 'claimed_until')`);
  assert.equal(col.n, 4);
});

test('el 06c también se aplica con el 07 ya pegado (orden real del proyecto)', opciones, async () => {
  const base = await nuevaBase();
  await base.exec(fs.readFileSync(RUTA_CATALOGO, 'utf8'));
  for (const f of ['02_seguridad_catalogo', '03_cuentas', '04_reservas', '06_editar_solicitud', '06b_entrega', '07_cuentas_admin']) {
    await base.exec(leer(`supabase/sql/${f}.sql`));
  }
  await base.query(`insert into public.email_outbox (kind, to_email, payload)
    values ('account_approved', 'zz-invitada@estud.usfq.edu.ec', '{"origen": "preautorizacion", "asunto": "COCOA creó tu cuenta"}')`);
  await base.exec(leer('supabase/sql/06c_notificaciones.sql'));
  const [r] = (await base.query(`select status from public.email_outbox where to_email = 'zz-invitada@estud.usfq.edu.ec'`)).rows;
  assert.equal(r.status, 'omitido', 'las invitaciones que ya estaban en la cola tampoco salen (aviso en la documentación)');
  const [f] = (await base.query(`select count(*)::int n from pg_proc where proname in ('mail_take_pending', 'admin_crear_cuenta')`)).rows;
  assert.equal(f.n, 2);
});

test('una solicitud creada antes de pegar el 06c no recibe recordatorio', opciones, async () => {
  const id = await enviarSolicitud(est1, [t(21, '09:00'), t(22, '09:00')]);
  await q(`update public.email_outbox set status = 'enviado', sent_at = now() - interval '3 days'
           where dedupe_key like 'solicitud_nueva:' || $1 || ':%'`, [id]);
  const [i] = await q('select installed_at from private.mail_install');
  await q(`update public.requests set created_at = $2::timestamptz - interval '3 days' where id = $1`, [id, i.installed_at]);
  await recordatorios();
  assert.equal((await filasOutbox(`payload->>'aviso' = 'recordatorio' and payload->>'request_id' = $1`, [String(id)])).length, 0);
  // Volver a pegar el 06c no mueve la fecha de instalación.
  await db.exec(leer('supabase/sql/06c_notificaciones.sql'));
  const [j] = await q('select installed_at from private.mail_install');
  assert.equal(j.installed_at.getTime(), i.installed_at.getTime());
});
