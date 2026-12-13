// CA-1.5 y CA-1.7 · private.fijar_administrador_unico (05_admin_unico.sql).
// Todos los correos son FALSOS. `ejemplo.invalid` se agrega como dominio permitido
// SOLO en esta base de prueba, para que el correo objetivo pase la validación.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBase, como, debeFallar, leer } from './ayudas.mjs';

const OBJETIVO = 'admin@ejemplo.invalid';
const ADMIN_EST = 'zz-prueba-admin-est@estud.usfq.edu.ec';
const ADMIN_DOC = 'zz-prueba-admin-doc@usfq.edu.ec';
const CUENTAS = leer('supabase/sql/03_cuentas.sql');
const ADMIN_UNICO = leer('supabase/sql/05_admin_unico.sql');

async function preparar() {
  const db = await nuevaBase();
  await db.exec(CUENTAS);
  await db.query(`insert into public.allowed_email_domains (domain, user_type)
                  values ('ejemplo.invalid', 'docente_personal')`);
  await db.exec(ADMIN_UNICO);
  await db.exec(ADMIN_UNICO); // el script es idempotente
  return db;
}

// Crea un usuario como Supabase Auth: con código (sin contraseña) o con contraseña.
async function crearUsuario(db, email, { confirmado = true, contrasena = null } = {}) {
  return como(db, 'supabase_auth_admin', null, async () =>
    (await db.query(
      `insert into auth.users (email, encrypted_password, email_confirmed_at)
       values ($1, $2, ${confirmado ? 'now()' : 'null'}) returning id`,
      [email, contrasena])).rows[0].id);
}
const confirmar = (db, id) => como(db, 'supabase_auth_admin', null, () =>
  db.query('update auth.users set email_confirmed_at = now() where id = $1', [id]));

// Dos administradores previos: uno habilitado (@estud) y otro deshabilitado (@usfq).
async function conAdministradoresPrevios(db) {
  await db.query('insert into public.admin_emails (email) values ($1), ($2)', [ADMIN_EST, ADMIN_DOC]);
  const est = await crearUsuario(db, ADMIN_EST);
  const doc = await crearUsuario(db, ADMIN_DOC);
  await db.query(`update public.profiles set status = 'deshabilitado', rejection_reason = 'Prueba previa' where id = $1`, [doc]);
  return { est, doc };
}

const fijar = async (db, email) =>
  (await db.query('select * from private.fijar_administrador_unico($1)', [email])).rows;
const perfil = async (db, id) =>
  (await db.query('select email, user_type, status from public.profiles where id = $1', [id])).rows[0];
const correosAdmin = async (db) =>
  (await db.query('select email from public.admin_emails order by email')).rows.map((r) => r.email);
const auditoria = async (db) =>
  (await db.query(`select action, target_table, target_id, actor_id from public.audit_log
                    where details->>'motivo' like 'fijar_administrador_unico%' order by id`)).rows;

test('(a)(b)(c)(h) deja solo el correo elegido, baja a los demás y promueve al confirmado con código', async () => {
  const db = await preparar();
  const { est, doc } = await conAdministradoresPrevios(db);
  const objetivo = await crearUsuario(db, OBJETIVO); // con código y confirmado → pendiente
  assert.deepEqual(await perfil(db, objetivo), { email: OBJETIVO, user_type: 'docente_personal', status: 'pendiente' });

  assert.deepEqual(await fijar(db, '  Admin@Ejemplo.INVALID '), [
    { correo: ADMIN_DOC, accion: 'quitado_de_admin_emails' },
    { correo: ADMIN_EST, accion: 'quitado_de_admin_emails' },
    { correo: OBJETIVO, accion: 'agregado_a_admin_emails' },
    { correo: ADMIN_DOC, accion: 'quitado_rol_administrador' },
    { correo: ADMIN_EST, accion: 'quitado_rol_administrador' },
    { correo: OBJETIVO, accion: 'promovido_a_administrador' },
  ]);

  // (a) solo ese correo
  assert.deepEqual(await correosAdmin(db), [OBJETIVO]);
  // (b) bajan al tipo de su dominio y conservan su status
  assert.deepEqual(await perfil(db, est), { email: ADMIN_EST, user_type: 'estudiante', status: 'habilitado' });
  assert.deepEqual(await perfil(db, doc), { email: ADMIN_DOC, user_type: 'docente_personal', status: 'deshabilitado' });
  // (c) el objetivo queda administrador habilitado
  assert.deepEqual(await perfil(db, objetivo), { email: OBJETIVO, user_type: 'administrador', status: 'habilitado' });
  assert.equal((await db.query(`select count(*)::int n from public.profiles where user_type = 'administrador'`)).rows[0].n, 1);

  // (h) cada cambio en audit_log, como acción del sistema
  assert.deepEqual(await auditoria(db), [
    { action: 'admin_email_removed', target_table: 'admin_emails', target_id: ADMIN_DOC, actor_id: null },
    { action: 'admin_email_removed', target_table: 'admin_emails', target_id: ADMIN_EST, actor_id: null },
    { action: 'admin_email_added', target_table: 'admin_emails', target_id: OBJETIVO, actor_id: null },
    { action: 'admin_revoked', target_table: 'profiles', target_id: doc, actor_id: null },
    { action: 'admin_revoked', target_table: 'profiles', target_id: est, actor_id: null },
    { action: 'admin_bootstrap', target_table: 'profiles', target_id: objetivo, actor_id: null },
  ]);
  const revocado = (await db.query(`select details from public.audit_log
    where action = 'admin_revoked' and target_id = $1`, [doc])).rows[0].details;
  assert.equal(revocado.hacia, 'docente_personal');
  assert.equal(revocado.status, 'deshabilitado');

  // CA-1.7: el administrador que bajó ya no puede aprobar; el nuevo sí.
  const pendiente = await crearUsuario(db, 'zz-prueba-est@estud.usfq.edu.ec');
  const msg = await como(db, 'authenticated', est, () =>
    debeFallar(db.query('select public.approve_account($1)', [pendiente])));
  assert.equal(msg, 'Solo un administrador de COCOA puede hacer esto.');
  await como(db, 'authenticated', objetivo, () => db.query('select public.approve_account($1)', [pendiente]));
  assert.equal((await perfil(db, pendiente)).status, 'habilitado');

  // (g) repetirla no duplica nada
  const filasAuditoria = (await db.query('select count(*)::int n from public.audit_log')).rows[0].n;
  assert.deepEqual(await fijar(db, OBJETIVO), [{ correo: OBJETIVO, accion: 'sin_cambios' }]);
  assert.deepEqual(await correosAdmin(db), [OBJETIVO]);
  assert.equal((await db.query('select count(*)::int n from public.audit_log')).rows[0].n, filasAuditoria);
});

const DEBE_ENTRAR = 'Esa persona debe entrar primero con su código y luego volver a ejecutar esto.';

// Cambió con la contraseña temporal de Supabase Auth: antes una cuenta con
// contraseña abortaba; ahora, si ya confirmó, se anula su contraseña y se promueve.
const clave = async (db, id) =>
  (await db.query('select encrypted_password from auth.users where id = $1', [id])).rows[0].encrypted_password;

test('(d) una cuenta confirmada con contraseña: la anula y la promueve', async () => {
  const db = await preparar();
  const { est } = await conAdministradoresPrevios(db);
  const id = await crearUsuario(db, OBJETIVO, { contrasena: 'hash-temporal' });
  assert.deepEqual((await fijar(db, OBJETIVO)).filter((f) => f.correo === OBJETIVO), [
    { correo: OBJETIVO, accion: 'contrasena_anulada' },
    { correo: OBJETIVO, accion: 'agregado_a_admin_emails' },
    { correo: OBJETIVO, accion: 'promovido_a_administrador' },
  ]);
  assert.equal(await clave(db, id), '');
  assert.deepEqual(await perfil(db, id), { email: OBJETIVO, user_type: 'administrador', status: 'habilitado' });
  assert.deepEqual(await perfil(db, est), { email: ADMIN_EST, user_type: 'estudiante', status: 'habilitado' });
  assert.equal((await auditoria(db))[0].action, 'password_cleared');
});

test('(d) sin confirmar y con contraseña: aborta sin tocar la contraseña ni la lista', async () => {
  const db = await preparar();
  const id = await crearUsuario(db, OBJETIVO, { confirmado: false, contrasena: 'hash-del-atacante' });
  assert.equal(await debeFallar(fijar(db, OBJETIVO)),
    `No se puede dejar a «${OBJETIVO}» como administrador: aún no confirma su código. No se cambió nada. ${DEBE_ENTRAR}`);
  assert.deepEqual(await correosAdmin(db), []);
  assert.equal(await clave(db, id), 'hash-del-atacante');
  await confirmar(db, id); // no está en admin_emails: queda pendiente
  assert.deepEqual(await perfil(db, id), { email: OBJETIVO, user_type: 'docente_personal', status: 'pendiente' });
});

test('(c) una contraseña vacía cuenta como cuenta con código; promueve desde deshabilitado y limpia la revisión', async () => {
  const db = await preparar();
  const { est } = await conAdministradoresPrevios(db);
  const id = await crearUsuario(db, OBJETIVO, { contrasena: '' });
  await db.query(`update public.profiles set status = 'deshabilitado', rejection_reason = 'Motivo previo',
                  reviewed_by = $2, reviewed_at = now() - interval '1 day' where id = $1`, [id, est]);
  assert.deepEqual((await fijar(db, OBJETIVO)).at(-1), { correo: OBJETIVO, accion: 'promovido_a_administrador' });
  const p = (await db.query('select user_type, status, rejection_reason, reviewed_by from public.profiles where id = $1', [id])).rows[0];
  assert.deepEqual(p, { user_type: 'administrador', status: 'habilitado', rejection_reason: null, reviewed_by: null });
  const det = (await db.query(`select details from public.audit_log where action = 'admin_bootstrap' and target_id = $1`, [id])).rows[0].details;
  assert.equal(det.desde_status, 'deshabilitado');
});

test('si otra cuenta pasa a administrador durante la ejecución, aborta todo', async () => {
  const db = await preparar();
  await conAdministradoresPrevios(db);
  await crearUsuario(db, OBJETIVO);
  const intruso = await crearUsuario(db, 'zz-prueba-intruso@estud.usfq.edu.ec');
  // Simula la carrera: justo después de promover al objetivo, otra cuenta queda administradora.
  await db.exec(`
    create function public.simular_carrera() returns trigger language plpgsql as $$
    begin
      if new.action = 'admin_bootstrap' then
        update public.profiles set user_type = 'administrador', status = 'habilitado'
         where email = 'zz-prueba-intruso@estud.usfq.edu.ec';
      end if;
      return new;
    end $$;
    create trigger simular_carrera after insert on public.audit_log
      for each row execute function public.simular_carrera();`);
  const msg = await debeFallar(fijar(db, OBJETIVO));
  assert.equal(msg, 'Otra cuenta pasó a administrador mientras se ejecutaba. No se cambió nada: vuelve a ejecutarla.');
  assert.deepEqual(await correosAdmin(db), [ADMIN_DOC, ADMIN_EST]);
  assert.equal((await perfil(db, intruso)).user_type, 'estudiante');
  assert.deepEqual(await auditoria(db), []);
});

test('(d) si el correo elegido ya era administrador y tiene contraseña, solo la anula; repetirla no hace nada', async () => {
  const db = await preparar();
  const id = await crearUsuario(db, OBJETIVO, { contrasena: 'hash-del-atacante' });
  await db.query(`update public.profiles set user_type = 'administrador', status = 'habilitado' where id = $1`, [id]);
  assert.deepEqual(await fijar(db, OBJETIVO), [
    { correo: OBJETIVO, accion: 'contrasena_anulada' },
    { correo: OBJETIVO, accion: 'agregado_a_admin_emails' },
    { correo: OBJETIVO, accion: 'sin_cambios' },
  ]);
  assert.equal(await clave(db, id), '');
  assert.deepEqual(await fijar(db, OBJETIVO), [{ correo: OBJETIVO, accion: 'sin_cambios' }]);
});

test('si el correo aún no existe o no confirma, aborta; tras entrar con su código, se promueve', async () => {
  const db = await preparar();
  const { est } = await conAdministradoresPrevios(db);
  assert.equal(await debeFallar(fijar(db, OBJETIVO)),
    `No se puede dejar a «${OBJETIVO}» como administrador: aún no tiene cuenta. No se cambió nada. ${DEBE_ENTRAR}`);
  assert.deepEqual(await correosAdmin(db), [ADMIN_DOC, ADMIN_EST]);
  assert.deepEqual(await perfil(db, est), { email: ADMIN_EST, user_type: 'administrador', status: 'habilitado' });
  assert.deepEqual(await auditoria(db), []);

  const id = await crearUsuario(db, OBJETIVO, { confirmado: false });
  assert.equal(await debeFallar(fijar(db, OBJETIVO)),
    `No se puede dejar a «${OBJETIVO}» como administrador: aún no confirma su código. No se cambió nada. ${DEBE_ENTRAR}`);
  assert.deepEqual(await correosAdmin(db), [ADMIN_DOC, ADMIN_EST]);
  assert.deepEqual(await auditoria(db), []);

  await confirmar(db, id); // no está en admin_emails: queda pendiente
  assert.deepEqual(await perfil(db, id), { email: OBJETIVO, user_type: 'docente_personal', status: 'pendiente' });
  assert.deepEqual((await fijar(db, OBJETIVO)).at(-1), { correo: OBJETIVO, accion: 'promovido_a_administrador' });
  assert.deepEqual(await perfil(db, id), { email: OBJETIVO, user_type: 'administrador', status: 'habilitado' });
  assert.equal((await perfil(db, est)).user_type, 'estudiante');
});

test('(e) un correo de un dominio no permitido se rechaza y no cambia nada', async () => {
  const db = await preparar();
  await conAdministradoresPrevios(db);
  for (const correo of ['alguien@gmail.com', 'a+b@usfq.edu.ec', 'sinarroba', '', null]) {
    const msg = await debeFallar(fijar(db, correo));
    assert.match(msg, /no es de un dominio permitido/);
  }
  assert.deepEqual(await correosAdmin(db), [ADMIN_DOC, ADMIN_EST]);
  assert.equal((await db.query(`select count(*)::int n from public.profiles where user_type = 'administrador'`)).rows[0].n, 2);
  assert.deepEqual(await auditoria(db), []);
});

test('si a un administrador a bajar no le corresponde ningún tipo, aborta todo sin cambios a medias', async () => {
  const db = await preparar();
  await conAdministradoresPrevios(db);
  await crearUsuario(db, OBJETIVO);
  await db.query(`delete from public.allowed_email_domains where domain = 'estud.usfq.edu.ec'`);
  const msg = await debeFallar(fijar(db, OBJETIVO));
  assert.match(msg, /No se puede quitar el rol a «zz-prueba-admin-est@estud\.usfq\.edu\.ec»/);
  assert.deepEqual(await correosAdmin(db), [ADMIN_DOC, ADMIN_EST]);
  assert.equal((await db.query(`select count(*)::int n from public.profiles where user_type = 'administrador'`)).rows[0].n, 2);
  assert.deepEqual(await auditoria(db), []);
});

test('(f) anon y authenticated (incluso un administrador) no pueden ejecutarla', async () => {
  const db = await preparar();
  const { est } = await conAdministradoresPrevios(db);
  for (const [rol, uid] of [['anon', null], ['authenticated', null], ['authenticated', est]]) {
    const msg = await como(db, rol, uid, () => debeFallar(fijar(db, OBJETIVO)));
    assert.match(msg, /permission denied/);
  }
  const privilegios = (await db.query(`select
      has_function_privilege('anon', 'private.fijar_administrador_unico(text)', 'execute') as anon,
      has_function_privilege('authenticated', 'private.fijar_administrador_unico(text)', 'execute') as auth`)).rows[0];
  assert.deepEqual(privilegios, { anon: false, auth: false });
  const publico = (await db.query(`select count(*)::int n from information_schema.routine_privileges
    where routine_schema = 'private' and routine_name = 'fijar_administrador_unico' and grantee = 'PUBLIC'`)).rows[0].n;
  assert.equal(publico, 0);
  // Segunda barrera: aun con permiso, una sesión con JWT (Data API) se rechaza.
  const SOLO_EDITOR = 'Esta función solo se ejecuta desde el SQL Editor de Supabase.';
  assert.equal(await como(db, 'postgres', est, () => debeFallar(fijar(db, OBJETIVO))), SOLO_EDITOR);
  for (const [clave, valor] of [
    ['request.jwt.claims', '{"role":"service_role"}'],
    ['request.jwt.claims', '{"role":"authenticated"}'],
    ['request.jwt.claims', 'esto no es json'],
    ['request.jwt.claim.role', 'anon'],
  ]) {
    await db.query('select set_config($1, $2, false)', [clave, valor]);
    try { assert.equal(await debeFallar(fijar(db, OBJETIVO)), SOLO_EDITOR, `${clave} = ${valor}`); }
    finally { await db.query('select set_config($1, \'\', false)', [clave]); }
  }
  assert.deepEqual(await correosAdmin(db), [ADMIN_DOC, ADMIN_EST]);
});

test('la función es SECURITY DEFINER con search_path vacío', async () => {
  const db = await preparar();
  const f = (await db.query(`select prosecdef, proconfig from pg_proc
    where oid = 'private.fijar_administrador_unico(text)'::regprocedure`)).rows[0];
  assert.equal(f.prosecdef, true);
  assert.deepEqual(f.proconfig, ['search_path=""']);
});
