// CA-8.1 · Contraseña temporal de Supabase Auth (regla anti «toma previa»).
// Supabase Auth le pone una contraseña temporal aleatoria a toda cuenta creada con
// código, así que la regla vieja «solo sin contraseña» nunca se cumplía. Ahora la
// promoción y la preautorización se aplican al CONFIRMAR el código, y en esa misma
// operación se anula la contraseña. Corre 03, 05 y 07 (en ese orden) sobre PGlite.
// Todos los correos son de prueba.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBase, como, debeFallar, leer } from './ayudas.mjs';

const ADMIN = 'zz-tmp-admin@usfq.edu.ec';
const TEMPORAL = 'hash-temporal-de-supabase';
let db, idAdmin;

// Como Supabase Auth: alta sin confirmar (con contraseña temporal) y luego el código.
async function crearUsuario(email, { contrasena = TEMPORAL, confirmado = false } = {}) {
  return como(db, 'supabase_auth_admin', null, async () =>
    (await db.query(
      `insert into auth.users (email, encrypted_password, email_confirmed_at)
       values ($1, $2, ${confirmado ? 'now()' : 'null'}) returning id`,
      [email, contrasena])).rows[0].id);
}
const confirmarCodigo = (id) => como(db, 'supabase_auth_admin', null, () =>
  db.query('update auth.users set email_confirmed_at = now() where id = $1', [id]));
const perfil = async (id) =>
  (await db.query('select user_type, status from public.profiles where id = $1', [id])).rows[0];
const clave = async (id) =>
  (await db.query('select encrypted_password from auth.users where id = $1', [id])).rows[0].encrypted_password;
const contar = async (sql, params = []) => (await db.query(sql, params)).rows[0].n;
const crearCuenta = (email, nombre) => como(db, 'authenticated', idAdmin, () =>
  db.query('select public.admin_crear_cuenta($1, $2)', [email, nombre]));
const fijar = async (email) =>
  (await db.query('select * from private.fijar_administrador_unico($1)', [email])).rows;

before(async () => {
  db = await nuevaBase();
  const s03 = leer('supabase/sql/03_cuentas.sql');
  await db.exec(s03);
  await db.exec(s03); // idempotente (borra y recrea el trigger y la firma vieja)
  await db.exec(leer('supabase/sql/05_admin_unico.sql'));
  await db.exec(leer('supabase/sql/07_cuentas_admin.sql'));
  await db.query('insert into public.admin_emails (email) values ($1)', [ADMIN]);
  idAdmin = await crearUsuario(ADMIN);
  await confirmarCodigo(idAdmin);
});

test('(a) cuenta preautorizada con contraseña temporal: al confirmar por código nace habilitada y la contraseña queda anulada', async () => {
  await crearCuenta('zz-tmp-pre@estud.usfq.edu.ec', 'Ana Preautorizada');
  const id = await crearUsuario('zz-tmp-pre@estud.usfq.edu.ec');
  assert.equal(await clave(id), TEMPORAL);
  await confirmarCodigo(id);
  assert.deepEqual(await perfil(id), { user_type: 'estudiante', status: 'habilitado' });
  assert.equal(await clave(id), '');
  assert.equal(await contar(`select count(*)::int n from public.audit_log
    where action = 'password_cleared_on_confirm' and target_id = $1`, [id]), 1);
});

test('(b) correo de admin_emails con contraseña temporal: al confirmar se promueve y la contraseña queda anulada', async () => {
  assert.deepEqual(await perfil(idAdmin), { user_type: 'administrador', status: 'habilitado' });
  assert.equal(await clave(idAdmin), '');
});

test('(c) alguien registró primero el correo con una contraseña conocida: tras confirmar por código, esa contraseña ya no sirve', async () => {
  const CONOCIDA = 'hash-de-la-contrasena-del-atacante';
  // Admin y preautorizado: los dos caminos que dan permisos.
  await db.query(`insert into public.admin_emails (email) values ('zz-tmp-robo-admin@usfq.edu.ec')`);
  await crearCuenta('zz-tmp-robo-pre@estud.usfq.edu.ec', 'Víctima');
  for (const correo of ['zz-tmp-robo-admin@usfq.edu.ec', 'zz-tmp-robo-pre@estud.usfq.edu.ec']) {
    const id = await crearUsuario(correo, { contrasena: CONOCIDA });
    await confirmarCodigo(id);
    assert.equal((await perfil(id)).status, 'habilitado', correo);
    assert.notEqual(await clave(id), CONOCIDA, correo);
    assert.equal(await clave(id), '', correo);
  }
});

test('(d) cuenta confirmada desde su creación CON contraseña: ni se habilita por preautorización ni se promueve', async () => {
  await crearCuenta('zz-tmp-panel-pre@estud.usfq.edu.ec', 'Demo Panel');
  await db.query(`insert into public.admin_emails (email) values ('zz-tmp-panel-admin@usfq.edu.ec')`);
  const pre = await crearUsuario('zz-tmp-panel-pre@estud.usfq.edu.ec', { confirmado: true, contrasena: 'hash-demo' });
  const adm = await crearUsuario('zz-tmp-panel-admin@usfq.edu.ec', { confirmado: true, contrasena: 'hash-demo' });
  assert.deepEqual(await perfil(pre), { user_type: 'estudiante', status: 'pendiente' });
  assert.deepEqual(await perfil(adm), { user_type: 'docente_personal', status: 'pendiente' });
  // Su contraseña no se toca (sigue la aprobación manual) y la preautorización sigue vigente.
  assert.equal(await clave(pre), 'hash-demo');
  assert.equal(await clave(adm), 'hash-demo');
  assert.equal((await db.query(`select used_at from public.preauthorized_emails
    where email = 'zz-tmp-panel-pre@estud.usfq.edu.ec'`)).rows[0].used_at, null);
});

test('(e) fijar_administrador_unico: sobre una cuenta confirmada con contraseña la anula y la promueve; sin confirmar, aborta', async () => {
  const sinConfirmar = await crearUsuario('zz-tmp-nuevo-admin@usfq.edu.ec');
  assert.match(await debeFallar(fijar('zz-tmp-nuevo-admin@usfq.edu.ec')), /aún no confirma su código\. No se cambió nada\./);
  assert.equal(await clave(sinConfirmar), TEMPORAL);
  assert.deepEqual(await perfil(idAdmin), { user_type: 'administrador', status: 'habilitado' });

  await confirmarCodigo(sinConfirmar); // no estaba en admin_emails: queda pendiente con su contraseña
  assert.deepEqual(await perfil(sinConfirmar), { user_type: 'docente_personal', status: 'pendiente' });
  assert.equal(await clave(sinConfirmar), TEMPORAL);

  const filas = await fijar('zz-tmp-nuevo-admin@usfq.edu.ec');
  assert.deepEqual(filas[0], { correo: 'zz-tmp-nuevo-admin@usfq.edu.ec', accion: 'contrasena_anulada' });
  assert.deepEqual(filas.at(-1), { correo: 'zz-tmp-nuevo-admin@usfq.edu.ec', accion: 'promovido_a_administrador' });
  assert.equal(await clave(sinConfirmar), '');
  assert.deepEqual(await perfil(sinConfirmar), { user_type: 'administrador', status: 'habilitado' });
  assert.equal((await perfil(idAdmin)).user_type, 'docente_personal'); // único administrador
});

test('(f) un estudiante no preautorizado sigue en pendiente (y su contraseña no se toca)', async () => {
  const id = await crearUsuario('zz-tmp-normal@estud.usfq.edu.ec');
  await confirmarCodigo(id);
  assert.deepEqual(await perfil(id), { user_type: 'estudiante', status: 'pendiente' });
  assert.equal(await clave(id), TEMPORAL);
  assert.equal(await contar(`select count(*)::int n from public.email_outbox
    where kind = 'account_pending' and payload->>'profile_id' = $1`, [id]), 1);
});

test('03b: promueve una cuenta pendiente ya confirmada de admin_emails y anula su contraseña', async () => {
  const id = await crearUsuario('zz-tmp-tarde@usfq.edu.ec');
  await confirmarCodigo(id); // aún no estaba en la lista: pendiente
  const sql = leer('supabase/sql/03b_admins.ejemplo.sql').replace('admin@ejemplo.invalid', 'zz-tmp-tarde@usfq.edu.ec');
  await db.exec(sql);
  assert.deepEqual(await perfil(id), { user_type: 'administrador', status: 'habilitado' });
  assert.equal(await clave(id), '');
  const det = (await db.query(`select details from public.audit_log
    where action = 'admin_bootstrap' and target_id = $1`, [id])).rows[0].details;
  assert.equal(det.contrasena_anulada, true);
  await db.exec(sql); // repetirlo no duplica nada
  assert.equal(await contar(`select count(*)::int n from public.audit_log
    where action = 'admin_bootstrap' and target_id = $1`, [id]), 1);
});

test('una sola definición de aplicar_confirmacion; el trigger de confirmación es BEFORE y el cliente no lo ejecuta', async () => {
  const defs = (await db.query(`select p.oid::regprocedure::text f from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'aplicar_confirmacion'`)).rows.map((r) => r.f);
  assert.deepEqual(defs, ['private.aplicar_confirmacion(uuid,boolean)']);
  const trg = (await db.query(`select pg_get_triggerdef(oid) d from pg_trigger
    where tgname = 'cocoa_al_confirmar_correo'`)).rows.map((r) => r.d);
  assert.equal(trg.length, 1);
  assert.match(trg[0], /BEFORE UPDATE OF email_confirmed_at ON auth\.users/);
  for (const rol of ['anon', 'authenticated']) {
    const r = await db.query(`select has_function_privilege($1, 'private.aplicar_confirmacion(uuid, boolean)', 'execute') x`, [rol]);
    assert.equal(r.rows[0].x, false, rol);
  }
});

test('un cliente no puede llamar a aplicar_confirmacion para habilitarse', async () => {
  // (e) dejó otro administrador único: la preautorización se inserta directo.
  await db.query('insert into public.preauthorized_emails (email, full_name) values ($1, $2)', ['zz-tmp-cliente@estud.usfq.edu.ec', 'Cliente']);
  const id = await crearUsuario('zz-tmp-cliente@estud.usfq.edu.ec');
  await como(db, 'authenticated', id, async () => {
    assert.match(await debeFallar(db.query(`select private.aplicar_confirmacion($1, true)`, [id])), /permission denied/);
  });
  assert.equal((await perfil(id)).status, 'sin_verificar');
  assert.equal(await clave(id), TEMPORAL);
});

test('si la confirmación falla después del trigger, no queda nada a medias', async () => {
  // (e) dejó otro administrador único: la preautorización se inserta directo.
  await db.query('insert into public.preauthorized_emails (email, full_name) values ($1, $2)', ['zz-tmp-falla@estud.usfq.edu.ec', 'Falla']);
  const id = await crearUsuario('zz-tmp-falla@estud.usfq.edu.ec');
  const auditoria = await contar('select count(*)::int n from public.audit_log');
  // Otro trigger BEFORE que corre después del nuestro (orden alfabético) y aborta.
  await db.exec(`
    create function public.zz_falla() returns trigger language plpgsql as $$
    begin raise exception 'falla simulada'; end $$;
    create trigger zz_falla before update of email_confirmed_at on auth.users
      for each row execute function public.zz_falla();`);
  try {
    assert.equal(await debeFallar(confirmarCodigo(id)), 'falla simulada');
  } finally {
    await db.exec('drop trigger zz_falla on auth.users; drop function public.zz_falla();');
  }
  assert.equal((await perfil(id)).status, 'sin_verificar');
  assert.equal(await clave(id), TEMPORAL);
  assert.equal((await db.query(`select used_at from public.preauthorized_emails
    where email = 'zz-tmp-falla@estud.usfq.edu.ec'`)).rows[0].used_at, null);
  assert.equal(await contar('select count(*)::int n from public.audit_log'), auditoria);
  await confirmarCodigo(id); // sin la falla, funciona
  assert.equal((await perfil(id)).status, 'habilitado');
});

test('actualizar desde el 03 anterior (trigger AFTER y firma (uuid)) deja una sola firma y el trigger BEFORE', async () => {
  const vieja = await nuevaBase();
  await vieja.exec(leer('supabase/sql/03_cuentas.sql'));
  // Simula lo que dejó el 03 anterior en el proyecto real.
  await vieja.exec(`
    create or replace function private.aplicar_confirmacion(p_id uuid) returns void
      language plpgsql security definer set search_path = '' as $$ begin return; end $$;
    create or replace trigger cocoa_al_confirmar_correo
      after update of email_confirmed_at on auth.users for each row
      when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
      execute function private.al_confirmar_correo();`);
  await vieja.exec(leer('supabase/sql/03_cuentas.sql'));
  const defs = (await vieja.query(`select oid::regprocedure::text f from pg_proc
    where proname = 'aplicar_confirmacion'`)).rows.map((r) => r.f);
  assert.deepEqual(defs, ['private.aplicar_confirmacion(uuid,boolean)']);
  const trg = (await vieja.query(`select pg_get_triggerdef(oid) d from pg_trigger
    where tgname = 'cocoa_al_confirmar_correo'`)).rows;
  assert.equal(trg.length, 1);
  assert.match(trg[0].d, /BEFORE UPDATE OF email_confirmed_at/);
});
