// Endurecimiento tras la auditoría del 12 dic 2026: CA-8.4, CA-8.6 y administrador único.
// Las pruebas de solicitudes necesitan data-private/catalogo_demo.sql (no está en git);
// sin él, se saltan. Las de cuentas y administrador único no lo necesitan.
// Todos los correos son FALSOS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nuevaBase, como, debeFallar, leer, RUTA_CATALOGO } from './ayudas.mjs';

const hayCatalogo = fs.existsSync(RUTA_CATALOGO);
const conCatalogo = hayCatalogo ? {} : { skip: 'falta data-private/catalogo_demo.sql (no se versiona)' };

const CORTO = 'Escribe un motivo de al menos 5 caracteres.';
const NO_HABILITADA = 'La cuenta de esta persona no está habilitada.';
const TASCAM = 10; // 3 unidades con serie en el catálogo demo

// Motivos que solo tienen espacio en blanco (o caracteres invisibles).
const cp = (...c) => String.fromCodePoint(...c);
const INVISIBLES = [
  '\t\t\t\t\t\n',                                   // el caso de la auditoría
  '\r\n\r\n\r\n',
  '\t \v \f \n',
  cp(0xa0, 0xa0, 0xa0, 0xa0, 0xa0, 0xa0),            // espacio de no separación
  cp(0x200b, 0x200b, 0x200b, 0x200b, 0x200b),        // espacio de ancho cero
  cp(0x3000, 0xfeff, 0x2028, 0x2029, 0x202f, 0x205f), // otros espacios Unicode
  `ab${cp(0x200b, 0x200b, 0x200b)}\t\nc`,            // solo 3 visibles
  cp(0x85, 0x85, 0x85, 0x85, 0x85),                  // NEL (fuera de \s según el locale)
  cp(0xad, 0x200c, 0x200d, 0x200e, 0x200f, 0x2060),  // guion suave y de formato
  cp(0x1, 0x2, 0x7f, 0x9f, 0x1b, 0x7),               // caracteres de control
  cp(0x3164, 0xffa0, 0x115f, 0x2800, 0x34f),         // rellenos y braille en blanco
  cp(0xfe0f, 0x180e, 0x202a, 0x202e, 0x2066),        // selectores y marcas de dirección
  cp(0xe0020, 0xe0041, 0xe007f, 0xe0001, 0xe0062),   // etiquetas
];

const dia = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const t = (n, hhmm) => `${dia(n)}T${hhmm}:00-05:00`;

async function crearUsuario(db, email, { confirmado = true, contrasena = null } = {}) {
  return como(db, 'supabase_auth_admin', null, async () =>
    (await db.query(
      `insert into auth.users (email, encrypted_password, email_confirmed_at)
       values ($1, $2, ${confirmado ? 'now()' : 'null'}) returning id`,
      [email, contrasena])).rows[0].id);
}
const contar = async (db, sql, params = []) => (await db.query(sql, params)).rows[0].n;

// ------------------------------------------------------------ solicitudes (04)
async function baseReservas() {
  const db = await nuevaBase();
  await db.exec(fs.readFileSync(RUTA_CATALOGO, 'utf8'));
  await db.exec(leer('supabase/sql/02_seguridad_catalogo.sql'));
  await db.exec(leer('supabase/sql/03_cuentas.sql'));
  await db.exec(leer('supabase/sql/04_reservas.sql'));
  await db.query(`insert into public.admin_emails (email) values ('zz-prueba-admin@usfq.edu.ec')`);
  const admin = await crearUsuario(db, 'zz-prueba-admin@usfq.edu.ec');
  const est = await crearUsuario(db, 'zz-est-06@estud.usfq.edu.ec');
  await como(db, 'authenticated', admin, () => db.query('select public.approve_account($1)', [est]));
  return { db, admin, est };
}
async function enviarSolicitud(db, est, dias) {
  return como(db, 'authenticated', est, async () => {
    await db.query('select public.add_to_cart($1, null, 1)', [TASCAM]);
    await db.query('select public.set_cart_window($1, $2)', [t(dias, '10:00'), t(dias, '12:00')]);
    return (await db.query(`select public.submit_request('Proyecto de clase') j`)).rows[0].j.request_id;
  });
}
const estadoSolicitud = async (db, id) =>
  (await db.query('select status, resolved_by from public.requests where id = $1', [id])).rows[0];
const reservasActivas = (db, id) => contar(db,
  'select count(*)::int n from public.asset_reservations where request_id = $1 and active', [id]);

test('CA-8.4: aprobar la solicitud de una cuenta deshabilitada falla sin cambiar nada; al rehabilitarla, se aprueba', conCatalogo, async () => {
  const { db, admin, est } = await baseReservas();
  const sol = await enviarSolicitud(db, est, 3);
  await como(db, 'authenticated', admin, () =>
    db.query(`select public.disable_account($1, 'Equipo no devuelto')`, [est]));

  const auditoriaAntes = await contar(db, 'select count(*)::int n from public.audit_log');
  const avisosAntes = await contar(db, 'select count(*)::int n from public.email_outbox');
  const msg = await como(db, 'authenticated', admin, () =>
    debeFallar(db.query('select public.approve_request($1)', [sol])));
  assert.equal(msg, NO_HABILITADA);
  assert.deepEqual(await estadoSolicitud(db, sol), { status: 'pendiente', resolved_by: null });
  assert.equal(await reservasActivas(db, sol), 1);
  assert.equal(await contar(db, 'select count(*)::int n from public.audit_log'), auditoriaAntes);
  assert.equal(await contar(db, 'select count(*)::int n from public.email_outbox'), avisosAntes);

  // Rechazar sí se puede (libera las unidades); aquí se prueba que, rehabilitada, se aprueba.
  await como(db, 'authenticated', admin, () => db.query('select public.enable_account($1)', [est]));
  const ok = await como(db, 'authenticated', admin, async () =>
    (await db.query('select public.approve_request($1) j', [sol])).rows[0].j);
  assert.deepEqual(ok, { ok: true, status: 'aprobada', message: null });
});

test('CA-8.4: tampoco se aprueba si la cuenta quedó rechazada o volvió a pendiente', conCatalogo, async () => {
  const { db, admin, est } = await baseReservas();
  const sol = await enviarSolicitud(db, est, 4);
  for (const estado of ['rechazado', 'pendiente', 'sin_verificar']) {
    await db.query(`update public.profiles set status = $2,
                    rejection_reason = case when $2 = 'rechazado' then 'Prueba previa' end where id = $1`, [est, estado]);
    const msg = await como(db, 'authenticated', admin, () =>
      debeFallar(db.query('select public.approve_request($1)', [sol])));
    assert.equal(msg, NO_HABILITADA, estado);
    assert.equal((await estadoSolicitud(db, sol)).status, 'pendiente');
  }
});

test('CA-8.6: reject_request rechaza motivos sin 5 caracteres visibles y no cambia nada', conCatalogo, async () => {
  const { db, admin, est } = await baseReservas();
  const sol = await enviarSolicitud(db, est, 5);
  for (const motivo of INVISIBLES) {
    const msg = await como(db, 'authenticated', admin, () =>
      debeFallar(db.query('select public.reject_request($1, $2)', [sol, motivo])));
    assert.equal(msg, CORTO, JSON.stringify(motivo));
  }
  assert.deepEqual(await estadoSolicitud(db, sol), { status: 'pendiente', resolved_by: null });
  assert.equal(await reservasActivas(db, sol), 1);

  // Cinco visibles separados por un tabulador sí bastan.
  await como(db, 'authenticated', admin, () =>
    db.query('select public.reject_request($1, $2)', [sol, 'ab\tcde']));
  assert.equal((await estadoSolicitud(db, sol)).status, 'rechazada');
});

// ------------------------------------------------------------ cuentas (03)
test('CA-8.6: reject_account rechaza motivos sin 5 caracteres visibles y no cambia nada', async () => {
  const db = await nuevaBase();
  await db.exec(leer('supabase/sql/03_cuentas.sql'));
  await db.query(`insert into public.admin_emails (email) values ('zz-prueba-admin@usfq.edu.ec')`);
  const admin = await crearUsuario(db, 'zz-prueba-admin@usfq.edu.ec');
  const otro = await crearUsuario(db, 'zz-otro-06@estud.usfq.edu.ec'); // queda pendiente
  for (const motivo of INVISIBLES) {
    const msg = await como(db, 'authenticated', admin, () =>
      debeFallar(db.query('select public.reject_account($1, $2)', [otro, motivo])));
    assert.equal(msg, CORTO, JSON.stringify(motivo));
  }
  const p = (await db.query('select status, rejection_reason from public.profiles where id = $1', [otro])).rows[0];
  assert.deepEqual(p, { status: 'pendiente', rejection_reason: null });

  // Letras con tilde y eñe cuentan como visibles.
  await como(db, 'authenticated', admin, () =>
    db.query('select public.reject_account($1, $2)', [otro, '\tÑandú\n']));
  assert.equal((await db.query('select status from public.profiles where id = $1', [otro])).rows[0].status, 'rechazado');
});

// ------------------------------------------------------------ administrador único (05)
const OBJETIVO = 'admin@ejemplo.invalid';
const ACTUAL = 'zz-prueba-admin-actual@usfq.edu.ec';
const DEBE_ENTRAR = 'Esa persona debe entrar primero con su código y luego volver a ejecutar esto.';

async function baseAdminUnico() {
  const db = await nuevaBase();
  await db.exec(leer('supabase/sql/03_cuentas.sql'));
  await db.query(`insert into public.allowed_email_domains (domain, user_type)
                  values ('ejemplo.invalid', 'docente_personal')`);
  await db.exec(leer('supabase/sql/05_admin_unico.sql'));
  await db.query('insert into public.admin_emails (email) values ($1)', [ACTUAL]);
  const actual = await crearUsuario(db, ACTUAL);
  return { db, actual };
}
const fijar = async (db, email) =>
  (await db.query('select * from private.fijar_administrador_unico($1)', [email])).rows;
const correosAdmin = async (db) =>
  (await db.query('select email from public.admin_emails order by email')).rows.map((r) => r.email);
const administradores = async (db) =>
  (await db.query(`select email, status from public.profiles where user_type = 'administrador' order by email`)).rows;

for (const [caso, preparar, motivo] of [
  ['no tiene cuenta', async () => {}, 'aún no tiene cuenta'],
  // Antes: «la creó con contraseña» abortaba. Con la contraseña temporal de Supabase
  // Auth ya no aborta si confirmó; sin confirmar, sí.
  ['no ha confirmado (aunque tenga contraseña)',
    (db) => crearUsuario(db, OBJETIVO, { confirmado: false, contrasena: 'hash-de-otro' }),
    'aún no confirma su código'],
]) {
  test(`admin único: si el correo elegido ${caso}, aborta y el administrador actual sigue`, async () => {
    const { db } = await baseAdminUnico();
    await preparar(db);
    const auditoriaAntes = await contar(db, 'select count(*)::int n from public.audit_log');
    const msg = await debeFallar(fijar(db, OBJETIVO));
    assert.equal(msg, `No se puede dejar a «${OBJETIVO}» como administrador: ${motivo}. No se cambió nada. ${DEBE_ENTRAR}`);
    assert.deepEqual(await correosAdmin(db), [ACTUAL]);
    assert.deepEqual(await administradores(db), [{ email: ACTUAL, status: 'habilitado' }]);
    assert.equal(await contar(db, 'select count(*)::int n from public.audit_log'), auditoriaAntes);
  });
}

test('admin único: caso feliz, el correo con código confirmado reemplaza al actual', async () => {
  const { db, actual } = await baseAdminUnico();
  const nuevo = await crearUsuario(db, OBJETIVO);
  assert.deepEqual(await fijar(db, OBJETIVO), [
    { correo: ACTUAL, accion: 'quitado_de_admin_emails' },
    { correo: OBJETIVO, accion: 'agregado_a_admin_emails' },
    { correo: ACTUAL, accion: 'quitado_rol_administrador' },
    { correo: OBJETIVO, accion: 'promovido_a_administrador' },
  ]);
  assert.deepEqual(await correosAdmin(db), [OBJETIVO]);
  assert.deepEqual(await administradores(db), [{ email: OBJETIVO, status: 'habilitado' }]);
  const tipos = (await db.query('select id, user_type from public.profiles where id in ($1, $2) order by email',
    [actual, nuevo])).rows.map((r) => r.user_type);
  assert.deepEqual(tipos, ['administrador', 'docente_personal']); // admin@… y zz-prueba-admin-actual@…
});
