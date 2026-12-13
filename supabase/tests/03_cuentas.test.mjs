// CA-1.1 a CA-1.7 · Cuentas: hook de dominio, perfiles, aprobación y permisos.
// No necesita el catálogo del profesor. Todos los correos son de prueba.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBase, como, debeFallar, leer } from './ayudas.mjs';

const MENSAJE_HOOK = 'Usa tu correo USFQ (…@estud.usfq.edu.ec o …@usfq.edu.ec).';
const ADMIN = 'zz-prueba-admin@usfq.edu.ec';
let db;

// Crea un usuario como lo haría Supabase Auth (rol supabase_auth_admin).
async function crearUsuario(email, meta = {}, { confirmado = false } = {}) {
  return como(db, 'supabase_auth_admin', null, async () => {
    const r = await db.query(
      `insert into auth.users (email, raw_user_meta_data, email_confirmed_at)
       values ($1, $2, ${confirmado ? 'now()' : 'null'}) returning id`,
      [email, JSON.stringify(meta)]);
    return r.rows[0].id;
  });
}
async function confirmar(id) {
  await como(db, 'supabase_auth_admin', null, () =>
    db.query('update auth.users set email_confirmed_at = now() where id = $1', [id]));
}
const perfil = async (id) => (await db.query('select * from public.profiles where id = $1', [id])).rows[0];
const contar = async (sql, params = []) => (await db.query(sql, params)).rows[0].n;

let idAdmin, idEst, idOtro;

before(async () => {
  db = await nuevaBase();
  const script = leer('supabase/sql/03_cuentas.sql');
  await db.exec(script);
  await db.exec(script); // idempotente
  await db.query('insert into public.admin_emails (email) values ($1)', [ADMIN]);
  idAdmin = await crearUsuario(ADMIN, { full_name: 'Admin de prueba' });
  await confirmar(idAdmin);
});

// ------------------------------------------------------------ CA-1.1 hook
const casosHook = [
  ['a@estud.usfq.edu.ec', true],
  ['a@usfq.edu.ec', true],
  ['A@ESTUD.USFQ.EDU.EC', true],
  ['a@gmail.com', false],
  ['a@estud.usfq.edu.ec.evil.com', false],
  ['a+x@estud.usfq.edu.ec', false],
  ['sinarroba', false],
];
for (const [correo, permitido] of casosHook) {
  test(`hook: ${correo} → ${permitido ? 'permitido' : 'rechazado'}`, async () => {
    const r = await como(db, 'supabase_auth_admin', null, () =>
      db.query('select public.hook_restrict_signup_by_email_domain($1::jsonb) as res',
        [JSON.stringify({ user: { email: correo } })]));
    const res = r.rows[0].res;
    if (permitido) assert.deepEqual(res, {});
    else assert.deepEqual(res, { error: { message: MENSAJE_HOOK, http_code: 403 } });
  });
}

test('hook: anon y authenticated no pueden ejecutarlo', async () => {
  for (const rol of ['anon', 'authenticated']) {
    const msg = await como(db, rol, null, () =>
      debeFallar(db.query(`select public.hook_restrict_signup_by_email_domain('{}'::jsonb)`)));
    assert.match(msg, /permission denied/);
  }
});

test('trigger de alta: rechaza un dominio no permitido aunque el hook falle', async () => {
  const msg = await debeFallar(crearUsuario('alguien@gmail.com'));
  assert.equal(msg, MENSAJE_HOOK);
});

// ------------------------------------------------------------ CA-1.2 perfiles
test('al insertar en auth.users se crea el perfil sin_verificar, solo con nombre y carrera de la metadata', async () => {
  idEst = await crearUsuario('Est.Prueba@ESTUD.usfq.edu.ec', {
    full_name: '  ' + 'N'.repeat(130) + '  ',
    career: ' Cine ',
    user_type: 'administrador', status: 'habilitado', // deben ignorarse
  });
  const p = await perfil(idEst);
  assert.equal(p.email, 'est.prueba@estud.usfq.edu.ec');
  assert.equal(p.status, 'sin_verificar');
  assert.equal(p.user_type, 'estudiante');
  assert.equal(p.full_name.length, 120);
  assert.equal(p.career, 'Cine');
});

test('al confirmar el correo pasa a pendiente y se avisa a los administradores', async () => {
  await confirmar(idEst);
  const p = await perfil(idEst);
  assert.equal(p.status, 'pendiente');
  assert.equal(await contar(`select count(*)::int n from public.email_outbox
    where kind = 'account_pending' and to_role = 'administradores' and payload->>'profile_id' = $1`, [idEst]), 1);
  assert.equal(await contar(`select count(*)::int n from public.audit_log
    where action = 'account_verified' and target_id = $1`, [idEst]), 1);
});

test('un correo de admin_emails queda administrador habilitado al confirmar', async () => {
  const p = await perfil(idAdmin);
  assert.equal(p.user_type, 'administrador');
  assert.equal(p.status, 'habilitado');
});

test('un docente (@usfq.edu.ec) queda docente_personal', async () => {
  idOtro = await crearUsuario('zz-prueba-docente@usfq.edu.ec', {}, { confirmado: true });
  const p = await perfil(idOtro);
  assert.equal(p.user_type, 'docente_personal');
  assert.equal(p.status, 'pendiente');
});

// ------------------------------------------------------------ CA-1.4 / CA-1.7 permisos
test('un estudiante NO puede cambiar su status ni su user_type con UPDATE directo', async () => {
  await como(db, 'authenticated', idEst, async () => {
    for (const set of [`status = 'habilitado'`, `user_type = 'administrador'`, `rejection_reason = 'xxxxx'`]) {
      const msg = await debeFallar(db.query(`update public.profiles set ${set} where id = $1`, [idEst]));
      assert.match(msg, /permission denied/);
    }
    // Sí puede cambiar su nombre y carrera.
    await db.query(`update public.profiles set full_name = 'Nombre nuevo', career = 'Artes' where id = $1`, [idEst]);
  });
  const p = await perfil(idEst);
  assert.equal(p.status, 'pendiente');
  assert.equal(p.full_name, 'Nombre nuevo');
});

test('segunda barrera: el trigger bloquea status aunque hubiera GRANT de más', async () => {
  await db.exec('grant update on public.profiles to authenticated');
  try {
    const msg = await como(db, 'authenticated', idEst, () =>
      debeFallar(db.query(`update public.profiles set status = 'habilitado' where id = $1`, [idEst])));
    assert.equal(msg, 'No puedes cambiar el estado ni el tipo de tu cuenta.');
  } finally {
    await db.exec('revoke update on public.profiles from authenticated; grant update (full_name, career) on public.profiles to authenticated');
  }
  assert.equal((await perfil(idEst)).status, 'pendiente');
});

test('un estudiante no puede insertar ni borrar perfiles', async () => {
  await como(db, 'authenticated', idEst, async () => {
    assert.match(await debeFallar(db.query(`delete from public.profiles where id = $1`, [idEst])), /permission denied/);
    assert.match(await debeFallar(db.query(
      `insert into public.profiles (id, email, user_type) values (gen_random_uuid(), 'x@estud.usfq.edu.ec', 'estudiante')`)), /permission denied/);
  });
});

test('un estudiante que llama approve_account (incluso sobre sí mismo) recibe error', async () => {
  await como(db, 'authenticated', idEst, async () => {
    for (const id of [idEst, idOtro]) {
      const msg = await debeFallar(db.query('select public.approve_account($1)', [id]));
      assert.equal(msg, 'Solo un administrador de COCOA puede hacer esto.');
    }
    assert.match(await debeFallar(db.query(`select public.reject_account($1, 'motivo largo')`, [idOtro])), /Solo un administrador/);
  });
  assert.equal((await perfil(idEst)).status, 'pendiente');
});

test('anon no puede ejecutar las RPC', async () => {
  const msg = await como(db, 'anon', null, () => debeFallar(db.query('select public.approve_account($1)', [idEst])));
  assert.match(msg, /permission denied/);
});

test('un usuario solo ve su propio perfil', async () => {
  await como(db, 'authenticated', idEst, async () => {
    const r = await db.query('select id from public.profiles');
    assert.deepEqual(r.rows.map((x) => x.id), [idEst]);
  });
});

test('el administrador ve todos los perfiles', async () => {
  const n = await como(db, 'authenticated', idAdmin, () => contar('select count(*)::int n from public.profiles'));
  assert.equal(n, 3);
});

// ------------------------------------------------------------ CA-1.5 / CA-1.6 decisiones
test('reject_account sin motivo o con menos de 5 caracteres falla', async () => {
  await como(db, 'authenticated', idAdmin, async () => {
    for (const motivo of [null, '', '    ', 'abc']) {
      const msg = await debeFallar(db.query('select public.reject_account($1, $2)', [idOtro, motivo]));
      assert.equal(msg, 'Escribe un motivo de al menos 5 caracteres.');
    }
  });
  assert.equal((await perfil(idOtro)).status, 'pendiente');
});

test('un administrador no puede cambiar su propia cuenta', async () => {
  await como(db, 'authenticated', idAdmin, async () => {
    const msg = await debeFallar(db.query(`select public.disable_account($1, 'me voy de vacaciones')`, [idAdmin]));
    assert.equal(msg, 'No puedes cambiar el estado de tu propia cuenta.');
  });
  assert.equal((await perfil(idAdmin)).status, 'habilitado');
});

test('approve_account: pendiente → habilitado, con audit_log y email_outbox', async () => {
  await como(db, 'authenticated', idAdmin, () => db.query('select public.approve_account($1)', [idEst]));
  const p = await perfil(idEst);
  assert.equal(p.status, 'habilitado');
  assert.equal(p.reviewed_by, idAdmin);
  assert.ok(p.reviewed_at);
  assert.equal(await contar(`select count(*)::int n from public.audit_log
    where action = 'approve_account' and actor_id = $1 and target_id = $2`, [idAdmin, idEst]), 1);
  assert.equal(await contar(`select count(*)::int n from public.email_outbox
    where kind = 'account_approved' and to_email = 'est.prueba@estud.usfq.edu.ec'`), 1);
});

test('transición inválida: aprobar una cuenta ya habilitada falla', async () => {
  const msg = await como(db, 'authenticated', idAdmin, () => debeFallar(db.query('select public.approve_account($1)', [idEst])));
  assert.equal(msg, 'La cuenta está «habilitado» y no puede pasar a «habilitado».');
});

test('reject_account: el motivo queda guardado y la persona lo ve al ingresar', async () => {
  await como(db, 'authenticated', idAdmin, () =>
    db.query(`select public.reject_account($1, '  No pertenece a COCOA  ')`, [idOtro]));
  const visto = await como(db, 'authenticated', idOtro, async () =>
    (await db.query('select status, rejection_reason from public.profiles where id = $1', [idOtro])).rows[0]);
  assert.deepEqual(visto, { status: 'rechazado', rejection_reason: 'No pertenece a COCOA' });
  assert.equal(await contar(`select count(*)::int n from public.audit_log where action = 'reject_account' and target_id = $1`, [idOtro]), 1);
  assert.equal(await contar(`select count(*)::int n from public.email_outbox where kind = 'account_rejected' and payload->>'profile_id' = $1`, [idOtro]), 1);
});

test('disable_account y enable_account dejan audit_log y email_outbox', async () => {
  await como(db, 'authenticated', idAdmin, async () => {
    await db.query(`select public.disable_account($1, 'Equipo no devuelto')`, [idEst]);
    assert.equal((await perfil(idEst)).status, 'deshabilitado');
    await db.query('select public.enable_account($1)', [idEst]);
    await db.query('select public.enable_account($1)', [idOtro]); // rechazado → habilitado
  });
  assert.equal((await perfil(idEst)).status, 'habilitado');
  assert.equal((await perfil(idEst)).rejection_reason, null);
  assert.equal((await perfil(idOtro)).status, 'habilitado');
  assert.equal(await contar(`select count(*)::int n from public.audit_log where action in ('disable_account', 'enable_account')`), 3);
  assert.equal(await contar(`select count(*)::int n from public.email_outbox where kind = 'account_disabled'`), 1);
  assert.equal(await contar(`select count(*)::int n from public.email_outbox where kind = 'account_approved'`), 3);
});

test('transición inválida: deshabilitar una cuenta pendiente falla', async () => {
  const id = await crearUsuario('zz-prueba-tres@estud.usfq.edu.ec', {}, { confirmado: true });
  const msg = await como(db, 'authenticated', idAdmin, () =>
    debeFallar(db.query(`select public.disable_account($1, 'motivo válido')`, [id])));
  assert.equal(msg, 'La cuenta está «pendiente» y no puede pasar a «deshabilitado».');
});

// ------------------------------------------------------------ audit_log y accesos
test('audit_log no admite UPDATE ni DELETE (ni siquiera el dueño)', async () => {
  await como(db, 'authenticated', idAdmin, async () => {
    assert.match(await debeFallar(db.query(`update public.audit_log set action = 'x'`)), /permission denied/);
    assert.match(await debeFallar(db.query(`delete from public.audit_log`)), /permission denied/);
  });
  const esperado = 'El registro de auditoría no se puede modificar ni borrar.';
  assert.equal(await debeFallar(db.query(`update public.audit_log set action = 'x'`)), esperado);
  assert.equal(await debeFallar(db.query(`delete from public.audit_log`)), esperado);
  assert.equal(await debeFallar(db.query(`truncate public.audit_log`)), esperado);
});

test('el administrador lee audit_log; un estudiante no ve filas', async () => {
  assert.ok(await como(db, 'authenticated', idAdmin, () => contar('select count(*)::int n from public.audit_log')) > 0);
  assert.equal(await como(db, 'authenticated', idEst, () => contar('select count(*)::int n from public.audit_log')), 0);
});

for (const tabla of ['profiles', 'admin_emails', 'allowed_email_domains', 'audit_log', 'email_outbox']) {
  test(`anon no lee ${tabla}`, async () => {
    const msg = await como(db, 'anon', null, () => debeFallar(db.query(`select * from public.${tabla}`)));
    assert.match(msg, /permission denied/);
  });
}

for (const tabla of ['admin_emails', 'allowed_email_domains', 'email_outbox']) {
  test(`authenticated (incluso administrador) no lee ${tabla}`, async () => {
    const msg = await como(db, 'authenticated', idAdmin, () => debeFallar(db.query(`select * from public.${tabla}`)));
    assert.match(msg, /permission denied/);
  });
}

test('el script 03 se puede volver a ejecutar sin perder datos', async () => {
  const antes = await contar('select count(*)::int n from public.profiles');
  await db.exec(leer('supabase/sql/03_cuentas.sql'));
  assert.equal(await contar('select count(*)::int n from public.profiles'), antes);
  assert.equal((await perfil(idAdmin)).status, 'habilitado');
});

test('03b_admins.ejemplo.sql promueve a un administrador ya registrado y pendiente', async () => {
  const id = await crearUsuario('zz-prueba-tarde@usfq.edu.ec', {}, { confirmado: true });
  assert.equal((await perfil(id)).status, 'pendiente');
  const ejemplo = leer('supabase/sql/03b_admins.ejemplo.sql').replace('admin@ejemplo.invalid', 'zz-prueba-tarde@usfq.edu.ec');
  await db.exec(ejemplo);
  const p = await perfil(id);
  assert.equal(p.user_type, 'administrador');
  assert.equal(p.status, 'habilitado');
});

// ------------------------------------------------------------ correcciones de la revisión adversarial
test('cambiar el correo en auth.users a otro dominio falla; a otro correo USFQ se sincroniza', async () => {
  const msg = await debeFallar(como(db, 'supabase_auth_admin', null, () =>
    db.query(`update auth.users set email = 'zz-e@gmail.com' where id = $1`, [idEst])));
  assert.equal(msg, MENSAJE_HOOK);
  assert.equal((await perfil(idEst)).email, 'est.prueba@estud.usfq.edu.ec');

  await como(db, 'supabase_auth_admin', null, () =>
    db.query(`update auth.users set email = 'ZZ-Est.Nuevo@estud.usfq.edu.ec' where id = $1`, [idEst]));
  const p = await perfil(idEst);
  assert.equal(p.email, 'zz-est.nuevo@estud.usfq.edu.ec');
  assert.equal(p.user_type, 'estudiante');
  assert.equal(await contar(`select count(*)::int n from public.audit_log where action = 'email_changed' and target_id = $1`, [idEst]), 1);
});

// Cambió con la contraseña temporal de Supabase Auth: antes la cuenta con
// contraseña quedaba pendiente; ahora se promueve al confirmar el código y su
// contraseña queda anulada, así que quien la registró antes pierde el acceso.
test('toma previa: un correo de admin_emails registrado CON contraseña se promueve al confirmar y la contraseña queda anulada', async () => {
  await db.query(`insert into public.admin_emails (email) values ('zz-prueba-robo@usfq.edu.ec')`);
  const id = await como(db, 'supabase_auth_admin', null, async () =>
    (await db.query(`insert into auth.users (email, encrypted_password) values ('zz-prueba-robo@usfq.edu.ec', 'hash-del-atacante') returning id`)).rows[0].id);
  await confirmar(id);
  const p = await perfil(id);
  assert.equal(p.user_type, 'administrador');
  assert.equal(p.status, 'habilitado');
  assert.equal((await db.query('select encrypted_password from auth.users where id = $1', [id])).rows[0].encrypted_password, '');
});

test('el cliente no puede ejecutar ninguna función de private salvo is_admin e is_enabled', async () => {
  const r = await db.query(`
    select p.proname,
           has_function_privilege('authenticated', p.oid, 'execute') as auth,
           has_function_privilege('anon', p.oid, 'execute') as anon
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private' order by 1`);
  for (const f of r.rows) {
    assert.equal(f.anon, false, `anon ejecuta private.${f.proname}`);
    assert.equal(f.auth, ['is_admin', 'is_enabled'].includes(f.proname), `authenticated y private.${f.proname}`);
  }
  const msg = await como(db, 'authenticated', idEst, () => debeFallar(db.query(
    `select private.cambiar_estado_cuenta($1, $1, array['pendiente'], 'habilitado', null, 'x', 'account_approved')`, [idEst])));
  assert.match(msg, /permission denied/);
});

test('un no administrador no puede ejecutar disable_account ni enable_account', async () => {
  await como(db, 'authenticated', idEst, async () => {
    assert.match(await debeFallar(db.query(`select public.disable_account($1, 'motivo válido')`, [idOtro])), /Solo un administrador/);
    assert.match(await debeFallar(db.query(`select public.enable_account($1)`, [idOtro])), /Solo un administrador/);
  });
});
