// CA-8.2 a CA-8.6 · Calificaciones, multas y sanciones (07b) y bloqueo (disable_account
// y enable_account de 03). Las pruebas de carrito y solicitudes (CA-8.4) usan 04 sin
// modificarlo y necesitan data-private/catalogo_demo.sql (no está en git); sin él, se
// saltan. Todos los correos son de prueba.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nuevaBase, como, debeFallar, leer, RUTA_CATALOGO } from './ayudas.mjs';

const hayCatalogo = fs.existsSync(RUTA_CATALOGO);
const conCatalogo = hayCatalogo ? {} : { skip: 'falta data-private/catalogo_demo.sql (no se versiona)' };
const TASCAM = 10; // 3 unidades con serie en el catálogo demo
const SIN_PERMISO = 'Solo un administrador de COCOA puede hacer esto.';
const CORTO = 'Escribe un motivo de al menos 5 caracteres.';

let db, admin, est, otro;

async function crearUsuario(email) {
  return como(db, 'supabase_auth_admin', null, async () =>
    (await db.query(`insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id`,
      [email])).rows[0].id);
}
const comoAdmin = (sql, params) => como(db, 'authenticated', admin, () => db.query(sql, params));
const comoEst = (sql, params) => como(db, 'authenticated', est, () => db.query(sql, params));
const contar = async (sql, params = []) => (await db.query(sql, params)).rows[0].n;
const estado = async (id) => (await db.query('select status from public.profiles where id = $1', [id])).rows[0].status;
const calificar = (id, estrellas, obs = null, motivos = []) =>
  comoAdmin('select public.admin_calificar_cuenta($1, $2, $3, $4) as id', [id, estrellas, obs, motivos]).then((r) => r.rows[0].id);
const sancionar = (id, tipo, desc, monto = null) =>
  comoAdmin('select public.admin_registrar_sancion($1, $2, $3, $4) as id', [id, tipo, desc, monto]).then((r) => r.rows[0].id);
const promedios = async () => Object.fromEntries((await comoAdmin('select * from public.admin_promedios_calificacion()')).rows
  .map((r) => [r.profile_id, { promedio: Number(r.promedio), total: r.total }]));
const historial = async (id) => (await comoAdmin('select public.admin_historial_cuenta($1) as h', [id])).rows[0].h;

const dia = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const t = (n, hhmm) => `${dia(n)}T${hhmm}:00-05:00`;

before(async () => {
  db = await nuevaBase();
  if (hayCatalogo) await db.exec(fs.readFileSync(RUTA_CATALOGO, 'utf8'));
  if (hayCatalogo) await db.exec(leer('supabase/sql/02_seguridad_catalogo.sql'));
  await db.exec(leer('supabase/sql/03_cuentas.sql'));
  if (hayCatalogo) await db.exec(leer('supabase/sql/04_reservas.sql'));
  const s07b = leer('supabase/sql/07b_calificaciones.sql');
  await db.exec(s07b);
  await db.exec(s07b); // idempotente
  await db.query(`insert into public.admin_emails (email) values ('zz-cal-admin@usfq.edu.ec')`);
  admin = await crearUsuario('zz-cal-admin@usfq.edu.ec');
  est = await crearUsuario('zz-cal-est@estud.usfq.edu.ec');
  otro = await crearUsuario('zz-cal-otro@estud.usfq.edu.ec');
  await comoAdmin('select public.approve_account($1)', [est]);
  await comoAdmin('select public.approve_account($1)', [otro]);
});

// ------------------------------------------------------------ CA-8.2 calificar
test('CA-8.2: calificar con estrellas, observación y motivos; el promedio por persona', async () => {
  await calificar(est, 5);
  await calificar(est, 2, '  Llegó tarde con el trípode  ', ['retraso', 'retraso', 'dano']);
  assert.deepEqual((await promedios())[est], { promedio: 3.5, total: 2 });
  assert.equal((await promedios())[otro], undefined); // sin calificar
  const h = await historial(est);
  assert.equal(h.calificaciones.length, 2);
  const ultima = h.calificaciones[0];
  assert.equal(ultima.estrellas, 2);
  assert.equal(ultima.observacion, 'Llegó tarde con el trípode');
  assert.deepEqual(ultima.motivos, ['dano', 'retraso']);
  assert.ok(ultima.fecha);
  assert.equal(h.calificaciones[1].observacion, null); // solo estrellas
  assert.equal(await estado(est), 'habilitado'); // calificar no cambia el estado
});

test('CA-8.2: estrellas fuera de 1 a 5 o motivo inexistente se rechazan', async () => {
  for (const n of [0, 6, -1, null]) {
    assert.equal(await debeFallar(calificar(otro, n)), 'Elige de 1 a 5 estrellas.', String(n));
  }
  assert.equal(await debeFallar(calificar(otro, 3, null, ['inventado'])), 'Hay un motivo rápido que no existe.');
  assert.equal(await contar('select count(*)::int n from public.account_ratings where profile_id = $1', [otro]), 0);
});

test('CA-8.6: una observación de solo espacios, tabuladores o saltos de línea se rechaza', async () => {
  for (const obs of ['\t\t\t\t\t\t', '      ', '\n \t\r\n', 'ab\t\tc', '     ', '​​​​​']) {
    assert.equal(await debeFallar(calificar(otro, 4, obs)), 'Escribe una observación de al menos 5 caracteres o déjala vacía.', JSON.stringify(obs));
  }
  assert.equal(await debeFallar(calificar(otro, 4, 'x'.repeat(501))), 'La observación no puede pasar de 500 caracteres.');
  // Vacía es válida (solo estrellas).
  await calificar(otro, 4, '');
  assert.equal(await contar('select count(*)::int n from public.account_ratings where profile_id = $1 and observation is null', [otro]), 1);
});

test('no puedes calificar ni sancionar tu propia cuenta', async () => {
  const PROPIA = 'No puedes calificar ni sancionar tu propia cuenta.';
  assert.equal(await debeFallar(calificar(admin, 5)), PROPIA);
  assert.equal(await debeFallar(sancionar(admin, 'multa', 'Una multa a mí mismo')), PROPIA);
});

// ------------------------------------------------------------ CA-8.3 sanciones
test('CA-8.3: registrar multa con monto y sanción sin monto; marcar cumplida', async () => {
  const multa = await sancionar(est, 'multa', 'Devolvió la cámara dos días tarde', 12.35);
  const sancion = await sancionar(est, 'sancion', 'Prohibido sacar drones por un mes');
  const h = await historial(est);
  assert.deepEqual(h.sanciones.map((s) => [s.tipo, s.monto_usd, s.estado]), [['sancion', null, 'vigente'], ['multa', 12.35, 'vigente']]);
  assert.equal(await estado(est), 'habilitado'); // CA-8.3: no bloquea por sí sola

  await comoAdmin('select public.admin_cumplir_sancion($1)', [multa]);
  const s = (await historial(est)).sanciones.find((x) => x.id === Number(multa));
  assert.equal(s.estado, 'cumplida');
  assert.ok(s.cumplida_el);
  assert.equal(await debeFallar(comoAdmin('select public.admin_cumplir_sancion($1)', [multa])), 'Esa sanción ya estaba marcada como cumplida.');
  assert.equal(await debeFallar(comoAdmin('select public.admin_cumplir_sancion($1)', [999999])), 'No encontramos esa sanción.');
  assert.ok(sancion);
});

test('CA-8.3 y CA-8.6: monto negativo, tipo inválido o descripción en blanco se rechazan', async () => {
  assert.equal(await debeFallar(sancionar(otro, 'multa', 'Daño en el lente', -1)), 'El monto no puede ser negativo.');
  assert.equal(await debeFallar(sancionar(otro, 'regaño', 'Daño en el lente')), 'Elige si es una multa o una sanción.');
  for (const d of ['\t\t\t\t\t', '   ', null, 'abcd']) {
    assert.equal(await debeFallar(sancionar(otro, 'sancion', d)), 'Escribe una descripción de al menos 5 caracteres.', JSON.stringify(d));
  }
  assert.equal(await contar('select count(*)::int n from public.account_sanctions where profile_id = $1', [otro]), 0);
  // Monto cero es válido.
  await sancionar(otro, 'multa', 'Multa simbólica', 0);
});

test('CA-8.3: el monto acepta hasta 2 decimales y hasta 99999.99, sin redondear en silencio', async () => {
  const DECIMALES = 'El monto puede tener como máximo 2 decimales.';
  const ALTO = 'El monto no puede pasar de 99999.99 dólares.';
  const antes = await contar('select count(*)::int n from public.account_sanctions');
  assert.equal(await debeFallar(sancionar(otro, 'multa', 'Lente rayado', 12.345)), DECIMALES);
  assert.equal(await debeFallar(sancionar(otro, 'multa', 'Lente rayado', '99999999.995')), DECIMALES);
  assert.equal(await debeFallar(sancionar(otro, 'multa', 'Lente rayado', 100000)), ALTO);
  assert.equal(await debeFallar(sancionar(otro, 'multa', 'Lente rayado', '99999.991')), DECIMALES);
  assert.equal(await contar('select count(*)::int n from public.account_sanctions'), antes);
  const id = await sancionar(otro, 'multa', 'Cámara perdida', '99999.99');
  const s = (await historial(otro)).sanciones.find((x) => x.id === Number(id));
  assert.equal(s.monto_usd, 99999.99);
});

// ------------------------------------------------------------ CA-8.5 permisos
test('CA-8.5: un estudiante no lee ni escribe calificaciones ni sanciones (tampoco las suyas)', async () => {
  await como(db, 'authenticated', est, async () => {
    for (const sql of [
      `select public.admin_calificar_cuenta('${otro}', 5, null, '{}')`,
      `select public.admin_registrar_sancion('${otro}', 'multa', 'Descripción válida', null)`,
      'select public.admin_cumplir_sancion(1)',
      `select public.admin_historial_cuenta('${est}')`,
      'select * from public.admin_promedios_calificacion()',
    ]) {
      assert.equal(await debeFallar(db.query(sql)), SIN_PERMISO, sql);
    }
    // RLS: no ve filas, ni las propias.
    assert.equal((await db.query('select count(*)::int n from public.account_ratings')).rows[0].n, 0);
    assert.equal((await db.query('select count(*)::int n from public.account_sanctions')).rows[0].n, 0);
    assert.match(await debeFallar(db.query(`insert into public.account_ratings (profile_id, stars) values ($1, 5)`, [est])), /permission denied/);
    assert.match(await debeFallar(db.query(`update public.account_sanctions set status = 'cumplida'`)), /permission denied/);
    assert.match(await debeFallar(db.query(`delete from public.account_ratings`)), /permission denied/);
  });
  await como(db, 'anon', null, async () => {
    assert.match(await debeFallar(db.query('select * from public.account_ratings')), /permission denied/);
    assert.match(await debeFallar(db.query('select * from public.admin_promedios_calificacion()')), /permission denied/);
  });
  // El administrador sí lee las tablas.
  assert.ok((await comoAdmin('select count(*)::int n from public.account_ratings')).rows[0].n > 0);
});

test('CA-8.5: las funciones son SECURITY DEFINER con search_path vacío y anon no las ejecuta', async () => {
  const r = await db.query(`select p.proname, p.prosecdef, p.proconfig,
      has_function_privilege('anon', p.oid, 'execute') anon
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('admin_calificar_cuenta', 'admin_registrar_sancion',
      'admin_cumplir_sancion', 'admin_historial_cuenta', 'admin_promedios_calificacion') order by 1`);
  assert.equal(r.rows.length, 5);
  for (const f of r.rows) {
    assert.equal(f.prosecdef, true, f.proname);
    assert.deepEqual(f.proconfig, ['search_path=""'], f.proname);
    assert.equal(f.anon, false, f.proname);
  }
  const priv = await db.query(`select has_function_privilege('authenticated', 'private.caracteres_visibles(text)', 'execute') a`);
  assert.equal(priv.rows[0].a, false);
});

test('CA-8.5: cada acción del administrador deja audit_log', async () => {
  const antes = await contar('select count(*)::int n from public.audit_log');
  const id = await sancionar(otro, 'sancion', 'Trato inadecuado al personal');
  await calificar(otro, 1, 'Trato inadecuado al personal', ['trato']);
  await comoAdmin('select public.admin_cumplir_sancion($1)', [id]);
  const filas = (await db.query(`select action, actor_id, target_id from public.audit_log order by id desc limit 3`)).rows;
  assert.deepEqual(filas.map((f) => f.action), ['resolve_sanction', 'rate_account', 'register_sanction']);
  assert.ok(filas.every((f) => f.actor_id === admin && f.target_id === otro));
  assert.equal(await contar('select count(*)::int n from public.audit_log'), antes + 3);
  // Leer el historial o los promedios no deja filas.
  await historial(otro);
  await promedios();
  assert.equal(await contar('select count(*)::int n from public.audit_log'), antes + 3);
});

// ------------------------------------------------------------ CA-8.4 bloquear
test('CA-8.6: bloquear con un motivo de solo tabuladores (o invisible) se rechaza', async () => {
  for (const motivo of ['\t\t\t\t\t\t', '\n\n\n\n\n', '     ', 'No va', 'ab​​​c']) {
    const msg = await debeFallar(comoAdmin('select public.disable_account($1, $2)', [otro, motivo]));
    assert.equal(msg, CORTO, JSON.stringify(motivo));
  }
  assert.equal(await estado(otro), 'habilitado');
});

test('CA-8.4: bloquear y desbloquear (disable_account / enable_account) con audit_log', async () => {
  await comoAdmin('select public.disable_account($1, $2)', [otro, '\tEquipo no devuelto\n']);
  assert.equal(await estado(otro), 'deshabilitado');
  // cambiar_estado_cuenta (03, sin cambios) recorta solo espacios: el tabulador se guarda.
  assert.match((await db.query('select rejection_reason from public.profiles where id = $1', [otro])).rows[0].rejection_reason,
    /Equipo no devuelto/);
  await comoAdmin('select public.enable_account($1)', [otro]);
  assert.equal(await estado(otro), 'habilitado');
  assert.equal(await contar(`select count(*)::int n from public.audit_log
    where action in ('disable_account', 'enable_account') and target_id = $1`, [otro]), 2);
  // reject_account usa la misma función: «No va» (4 visibles) se rechaza.
  const pend = await crearUsuario('zz-cal-pend@estud.usfq.edu.ec');
  assert.equal(await debeFallar(comoAdmin('select public.reject_account($1, $2)', [pend, 'No va'])), CORTO);
});

test('CA-8.4: una cuenta bloqueada no agrega al carrito ni envía solicitudes; desbloqueada, sí', conCatalogo, async () => {
  const id = await crearUsuario('zz-cal-carrito@estud.usfq.edu.ec');
  await comoAdmin('select public.approve_account($1)', [id]);
  await como(db, 'authenticated', id, () => db.query('select public.add_to_cart($1, null, 1)', [TASCAM]));
  await como(db, 'authenticated', id, () => db.query('select public.set_cart_window($1, $2)', [t(6, '10:00'), t(6, '12:00')]));
  await comoAdmin('select public.disable_account($1, $2)', [id, 'Sanción por daño']);

  const NO_HABILITADA = 'Tu cuenta no está habilitada para solicitar equipos.';
  await como(db, 'authenticated', id, async () => {
    assert.equal(await debeFallar(db.query('select public.add_to_cart($1, null, 1)', [TASCAM])), NO_HABILITADA);
    assert.equal(await debeFallar(db.query(`select public.submit_request('Proyecto de clase')`)), NO_HABILITADA);
  });
  assert.equal(await contar('select count(*)::int n from public.requests where user_id = $1', [id]), 0);

  await comoAdmin('select public.enable_account($1)', [id]);
  const j = await como(db, 'authenticated', id, async () =>
    (await db.query(`select public.submit_request('Proyecto de clase') j`)).rows[0].j);
  assert.ok(j.request_id);
});

test('CA-8.4: la solicitud pendiente de una cuenta bloqueada no se aprueba; al desbloquearla, sí', conCatalogo, async () => {
  const id = await crearUsuario('zz-cal-sol@estud.usfq.edu.ec');
  await comoAdmin('select public.approve_account($1)', [id]);
  const sol = await como(db, 'authenticated', id, async () => {
    await db.query('select public.add_to_cart($1, null, 1)', [TASCAM]);
    await db.query('select public.set_cart_window($1, $2)', [t(8, '10:00'), t(8, '12:00')]);
    return (await db.query(`select public.submit_request('Proyecto de clase') j`)).rows[0].j.request_id;
  });
  await comoAdmin('select public.disable_account($1, $2)', [id, 'Multa sin pagar']);
  assert.equal(await debeFallar(comoAdmin('select public.approve_request($1)', [sol])), 'La cuenta de esta persona no está habilitada.');
  assert.equal((await db.query('select status from public.requests where id = $1', [sol])).rows[0].status, 'pendiente');
  await comoAdmin('select public.enable_account($1)', [id]);
  const ok = (await comoAdmin('select public.approve_request($1) j', [sol])).rows[0].j;
  assert.equal(ok.status, 'aprobada');
});
