// CA-8.1, CA-8.5, CA-8.6 · «Crear cuenta» por preautorización (07_cuentas_admin.sql).
// Corre 03 y 07 sobre PGlite. Todos los correos son de prueba.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBase, como, debeFallar, leer } from './ayudas.mjs';

const ADMIN = 'zz-prueba-admin@usfq.edu.ec';
let db, idAdmin, idEst;

async function crearUsuario(email, { confirmado = false, contrasena = null, meta = {} } = {}) {
  return como(db, 'supabase_auth_admin', null, async () => {
    const r = await db.query(
      `insert into auth.users (email, raw_user_meta_data, encrypted_password, email_confirmed_at)
       values ($1, $2, $3, ${confirmado ? 'now()' : 'null'}) returning id`,
      [email, JSON.stringify(meta), contrasena]);
    return r.rows[0].id;
  });
}
const confirmar = (id) => como(db, 'supabase_auth_admin', null, () =>
  db.query('update auth.users set email_confirmed_at = now() where id = $1', [id]));
const perfil = async (id) => (await db.query('select * from public.profiles where id = $1', [id])).rows[0];
const pre = async (email) => (await db.query('select * from public.preauthorized_emails where email = $1', [email])).rows[0];
const contar = async (sql, params = []) => (await db.query(sql, params)).rows[0].n;
const comoAdmin = (sql, params) => como(db, 'authenticated', idAdmin, () => db.query(sql, params));
const crear = (email, nombre) => comoAdmin('select public.admin_crear_cuenta($1, $2) as r', [email, nombre]).then((x) => x.rows[0].r);

before(async () => {
  db = await nuevaBase();
  await db.exec(leer('supabase/sql/03_cuentas.sql'));
  const script07 = leer('supabase/sql/07_cuentas_admin.sql');
  await db.exec(script07);
  await db.exec(script07); // idempotente
  await db.query('insert into public.admin_emails (email) values ($1)', [ADMIN]);
  idAdmin = await crearUsuario(ADMIN);
  await confirmar(idAdmin);
  idEst = await crearUsuario('zz-est-normal@estud.usfq.edu.ec', { confirmado: true });
  await como(db, 'authenticated', idAdmin, () => db.query('select public.approve_account($1)', [idEst]));
});

test('crear cuenta: queda preautorizada, con audit_log y aviso «COCOA creó tu cuenta»', async () => {
  assert.deepEqual(await crear('  ZZ-Nueva@ESTUD.usfq.edu.ec ', '  Ana Nueva\t\n'), { resultado: 'preautorizada' });
  const p = await pre('zz-nueva@estud.usfq.edu.ec');
  assert.equal(p.full_name, 'Ana Nueva');
  assert.equal(p.created_by, idAdmin);
  assert.equal(p.used_at, null);
  assert.equal(await contar(`select count(*)::int n from public.audit_log where action = 'admin_create_account'
    and actor_id = $1 and target_id = 'zz-nueva@estud.usfq.edu.ec'`, [idAdmin]), 1);
  assert.equal(await contar(`select count(*)::int n from public.email_outbox where kind = 'account_approved'
    and to_email = 'zz-nueva@estud.usfq.edu.ec' and payload->>'asunto' = 'COCOA creó tu cuenta'`), 1);
});

test('primer ingreso con código: la cuenta nace habilitada con el nombre dado y la preautorización queda usada', async () => {
  const id = await crearUsuario('zz-nueva@estud.usfq.edu.ec', { meta: { full_name: 'Otro nombre' } });
  assert.equal((await perfil(id)).status, 'sin_verificar');
  await confirmar(id);
  const p = await perfil(id);
  assert.equal(p.status, 'habilitado');
  assert.equal(p.user_type, 'estudiante');
  assert.equal(p.full_name, 'Ana Nueva');
  assert.ok((await pre('zz-nueva@estud.usfq.edu.ec')).used_at);
  assert.equal(await contar(`select count(*)::int n from public.audit_log where action = 'preauthorized_first_login' and target_id = $1`, [id]), 1);
  // No se avisa a los administradores de una cuenta pendiente que no existe.
  assert.equal(await contar(`select count(*)::int n from public.email_outbox where kind = 'account_pending' and payload->>'profile_id' = $1`, [id]), 0);
});

test('correo no USFQ o con «+»: error claro y nada creado', async () => {
  for (const email of ['zz@gmail.com', 'zz@estud.usfq.edu.ec.evil.com', 'zz+x@estud.usfq.edu.ec', 'sinarroba', '   ']) {
    const msg = await debeFallar(crear(email, 'Alguien'));
    assert.equal(msg, 'El correo debe ser USFQ (…@estud.usfq.edu.ec o …@usfq.edu.ec).');
  }
  assert.equal(await contar(`select count(*)::int n from public.preauthorized_emails where email like '%gmail%' or email like '%evil%'`), 0);
});

test('CA-8.6: nombre hecho solo de espacios, tabuladores o saltos de línea se rechaza', async () => {
  for (const nombre of ['', '   ', '\t\t', '\n \t\r\n', null]) {
    assert.equal(await debeFallar(crear('zz-vacio@usfq.edu.ec', nombre)), 'Escribe el nombre de la persona.');
  }
  assert.equal(await debeFallar(crear('zz-largo@usfq.edu.ec', 'x'.repeat(121))), 'El nombre no puede pasar de 120 caracteres.');
});

test('duplicado: ya preautorizado o ya con cuenta habilitada', async () => {
  await crear('zz-dup@usfq.edu.ec', 'Dup');
  assert.equal(await debeFallar(crear('ZZ-DUP@usfq.edu.ec', 'Dup otra vez')), 'Ese correo ya está preautorizado y espera su primer ingreso.');
  assert.equal(await debeFallar(crear('zz-est-normal@estud.usfq.edu.ec', 'Ya existe')), 'Ese correo ya tiene una cuenta habilitada.');
});

test('perfil pendiente: crear la cuenta lo habilita ahora (con audit_log y aviso)', async () => {
  const id = await crearUsuario('zz-pend@estud.usfq.edu.ec', { confirmado: true });
  assert.equal((await perfil(id)).status, 'pendiente');
  assert.deepEqual(await crear('zz-pend@estud.usfq.edu.ec', 'Pepe Pendiente'), { resultado: 'habilitada' });
  const p = await perfil(id);
  assert.equal(p.status, 'habilitado');
  assert.equal(p.reviewed_by, idAdmin);
  assert.ok((await pre('zz-pend@estud.usfq.edu.ec')).used_at);
  assert.equal(await contar(`select count(*)::int n from public.audit_log where action = 'approve_account' and target_id = $1`, [id]), 1);
});

test('cuenta rechazada: no se habilita por esta vía (error claro)', async () => {
  const id = await crearUsuario('zz-rech@estud.usfq.edu.ec', { confirmado: true });
  await comoAdmin(`select public.reject_account($1, 'No pertenece a COCOA')`, [id]);
  assert.match(await debeFallar(crear('zz-rech@estud.usfq.edu.ec', 'Intento')), /ya tiene una cuenta rechazada/);
  assert.equal((await perfil(id)).status, 'rechazado');
});

test('revocar: la preautorización deja de valer y el primer ingreso queda pendiente', async () => {
  await crear('zz-rev@estud.usfq.edu.ec', 'Revocada');
  await comoAdmin('select public.admin_revocar_preautorizacion($1)', ['zz-rev@estud.usfq.edu.ec']);
  assert.ok((await pre('zz-rev@estud.usfq.edu.ec')).revoked_at);
  assert.equal(await contar(`select count(*)::int n from public.audit_log where action = 'admin_revoke_preauthorization' and target_id = 'zz-rev@estud.usfq.edu.ec'`), 1);
  const id = await crearUsuario('zz-rev@estud.usfq.edu.ec');
  await confirmar(id);
  assert.equal((await perfil(id)).status, 'pendiente');
  assert.equal(await debeFallar(comoAdmin('select public.admin_revocar_preautorizacion($1)', ['zz-rev@estud.usfq.edu.ec'])),
    'No hay una preautorización pendiente para ese correo.');
});

test('tras revocar, se puede volver a crear (reactiva la misma fila)', async () => {
  await crear('zz-otra@usfq.edu.ec', 'Primera');
  await comoAdmin('select public.admin_revocar_preautorizacion($1)', ['zz-otra@usfq.edu.ec']);
  assert.deepEqual(await crear('zz-otra@usfq.edu.ec', 'Segunda'), { resultado: 'preautorizada' });
  const p = await pre('zz-otra@usfq.edu.ec');
  assert.equal(p.full_name, 'Segunda');
  assert.equal(p.revoked_at, null);
});

// Cambió con la contraseña temporal de Supabase Auth: antes quedaba
// pendiente; ahora nace habilitada al confirmar el código y la contraseña se anula.
test('toma previa: un correo preautorizado registrado CON contraseña nace habilitado al confirmar y pierde la contraseña', async () => {
  await crear('zz-robo@estud.usfq.edu.ec', 'Víctima');
  const id = await crearUsuario('zz-robo@estud.usfq.edu.ec', { contrasena: 'hash-del-atacante' });
  await confirmar(id);
  assert.equal((await perfil(id)).status, 'habilitado');
  assert.ok((await pre('zz-robo@estud.usfq.edu.ec')).used_at);
  assert.equal((await db.query('select encrypted_password from auth.users where id = $1', [id])).rows[0].encrypted_password, '');
});

test('no hay promoción a administrador por esta vía', async () => {
  await crear('zz-quiere-admin@usfq.edu.ec', 'No admin');
  const id = await crearUsuario('zz-quiere-admin@usfq.edu.ec', { meta: { user_type: 'administrador' } });
  await confirmar(id);
  const p = await perfil(id);
  assert.equal(p.status, 'habilitado');
  assert.equal(p.user_type, 'docente_personal');
});

test('CA-8.5: un estudiante (o anon) no puede crear, revocar ni leer preautorizaciones', async () => {
  await como(db, 'authenticated', idEst, async () => {
    assert.equal(await debeFallar(db.query(`select public.admin_crear_cuenta('zz-x@usfq.edu.ec', 'X')`)), 'Solo un administrador de COCOA puede hacer esto.');
    assert.equal(await debeFallar(db.query(`select public.admin_revocar_preautorizacion('zz-dup@usfq.edu.ec')`)), 'Solo un administrador de COCOA puede hacer esto.');
    assert.equal((await db.query('select count(*)::int n from public.preauthorized_emails')).rows[0].n, 0); // RLS
    assert.match(await debeFallar(db.query(`insert into public.preauthorized_emails (email, full_name) values ('zz-y@usfq.edu.ec', 'Y')`)), /permission denied/);
    assert.match(await debeFallar(db.query(`update public.preauthorized_emails set revoked_at = now()`)), /permission denied/);
  });
  await como(db, 'anon', null, async () => {
    assert.match(await debeFallar(db.query(`select public.admin_crear_cuenta('zz-x@usfq.edu.ec', 'X')`)), /permission denied/);
    assert.match(await debeFallar(db.query('select * from public.preauthorized_emails')), /permission denied/);
  });
  assert.equal((await pre('zz-x@usfq.edu.ec')), undefined);
});

test('el administrador ve la lista; las funciones privadas no son ejecutables por el cliente', async () => {
  assert.ok((await comoAdmin('select count(*)::int n from public.preauthorized_emails')).rows[0].n > 0);
  const r = await db.query(`select has_function_privilege('authenticated', 'private.recortar(text)', 'execute') a,
                                   has_function_privilege('anon', 'public.admin_crear_cuenta(text, text)', 'execute') b`);
  assert.deepEqual(r.rows[0], { a: false, b: false });
});

test('un correo de admin_emails no se puede preautorizar (error claro)', async () => {
  await db.query(`insert into public.admin_emails (email) values ('zz-admin2@usfq.edu.ec')`);
  assert.equal(await debeFallar(crear('zz-admin2@usfq.edu.ec', 'Admin dos')), 'Ese correo es de un administrador: no hace falta crearle una cuenta.');
  assert.equal(await pre('zz-admin2@usfq.edu.ec'), undefined);
});

test('cuenta deshabilitada: no se rehabilita por esta vía', async () => {
  const id = await crearUsuario('zz-desh@estud.usfq.edu.ec', { confirmado: true });
  await comoAdmin('select public.approve_account($1)', [id]);
  await comoAdmin(`select public.disable_account($1, 'Equipo no devuelto')`, [id]);
  assert.match(await debeFallar(crear('zz-desh@estud.usfq.edu.ec', 'Intento')), /ya tiene una cuenta deshabilitada/);
  assert.equal((await perfil(id)).status, 'deshabilitado');
});

test('perfil sin_verificar: se preautoriza y se aplica al confirmar', async () => {
  const id = await crearUsuario('zz-sinver@estud.usfq.edu.ec');
  assert.deepEqual(await crear('zz-sinver@estud.usfq.edu.ec', 'Sin Verificar'), { resultado: 'preautorizada' });
  await confirmar(id);
  assert.equal((await perfil(id)).status, 'habilitado');
});

test('CA-8.6: un nombre de solo espacios sin quiebre (U+00A0) también se rechaza; la tabla no admite nombres en blanco', async () => {
  assert.equal(await debeFallar(crear('zz-nbsp@usfq.edu.ec', '\u00a0\u00a0')), 'Escribe el nombre de la persona.');
  assert.match(await debeFallar(db.query(`insert into public.preauthorized_emails (email, full_name) values ('zz-blanco@usfq.edu.ec', '   ')`)), /preauthorized_emails_nombre_no_vacio/);
});

test('reactivar una fila revocada funciona; una vigente responde «ya preautorizado» (también ante dos creaciones seguidas)', async () => {
  await crear('zz-carrera@usfq.edu.ec', 'Uno');
  assert.equal(await debeFallar(crear('zz-carrera@usfq.edu.ec', 'Dos')), 'Ese correo ya está preautorizado y espera su primer ingreso.');
  assert.equal((await pre('zz-carrera@usfq.edu.ec')).full_name, 'Uno');
});
