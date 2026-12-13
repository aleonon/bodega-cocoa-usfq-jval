// Pruebas de scripts/enviar-correos.mjs con la base y nodemailer SIMULADOS
// (CA-12.4 resumen, CA-12.6 reintentos, --simulacro). No hay red ni SMTP real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ejecutar, agrupar, armarCorreo, leerEntorno, crearRpc } from './enviar-correos.mjs';

const SITIO = 'https://cocoa.ejemplo.invalid';
const DE = 'Bodega COCOA <cocoa@ejemplo.invalid>';

const aviso = (id, to_email, extra = {}) => ({
  id, to_email,
  subject: `Asunto ${id}`,
  body_text: `Texto ${id}`,
  link_path: '/admin?pestana=solicitudes',
  created_at: '2026-12-14T11:00:00Z',
  ...extra,
});

/** Base simulada: guarda cada llamada y responde lo que se le diga. */
function baseFalsa(avisos, { fallaMarcar = false } = {}) {
  const llamadas = [];
  const rpc = async (nombre, args = {}) => {
    llamadas.push({ nombre, args });
    if (nombre === 'mail_enqueue_reminders') return 2;
    if (nombre === 'mail_take_pending') return avisos;
    if (nombre === 'mail_mark') {
      if (fallaMarcar) throw new Error('mail_mark: sin red');
      return args.p_ids.length;
    }
    throw new Error(`rpc inesperada ${nombre}`);
  };
  return { rpc, llamadas };
}
function smtpFalso({ fallaPara = [] } = {}) {
  const enviados = [];
  return {
    enviados,
    async sendMail(correo) {
      if (fallaPara.includes(correo.to)) {
        const e = new Error(`550 buzón no existe <${correo.to}>`);
        e.code = 'EENVELOPE';
        e.responseCode = 550;
        throw e;
      }
      enviados.push(correo);
      return { messageId: 'x' };
    },
  };
}
const registro = () => { const lineas = []; return { lineas, log: (l) => lineas.push(String(l)) }; };

test('agrupa por destinatario sin distinguir mayúsculas y conserva el orden', () => {
  const g = agrupar([aviso(1, 'A@usfq.edu.ec'), aviso(2, 'b@usfq.edu.ec'), aviso(3, 'a@usfq.edu.ec')]);
  assert.deepEqual(g.map((x) => [x.para, x.avisos.map((a) => a.id)]), [['a@usfq.edu.ec', [1, 3]], ['b@usfq.edu.ec', [2]]]);
});

test('un aviso: correo normal con «Revisar ahora» y enlace completo SITE_URL + ruta', () => {
  const c = armarCorreo({ para: 'a@usfq.edu.ec', avisos: [aviso(1, 'a@usfq.edu.ec')] }, { sitio: SITIO, from: DE });
  assert.equal(c.subject, 'Asunto 1');
  assert.equal(c.from, DE);
  assert.match(c.text, /Revisar ahora: https:\/\/cocoa\.ejemplo\.invalid\/admin\?pestana=solicitudes/);
  assert.match(c.html, /href="https:\/\/cocoa\.ejemplo\.invalid\/admin\?pestana=solicitudes"/);
  assert.match(c.html, />Revisar ahora</);
  assert.match(c.html, /<html lang="es">/);
});

test('varios avisos al mismo administrador: UN correo resumen «Tienes N avisos nuevos» con cada enlace', async () => {
  const avisos = [
    aviso(1, 'admin@usfq.edu.ec', { subject: 'Tienes una solicitud nueva' }),
    aviso(2, 'admin@usfq.edu.ec', { subject: 'Tienes una cuenta por revisar', link_path: '/admin?pestana=cuentas' }),
    aviso(3, 'admin@usfq.edu.ec', { subject: 'Recordatorio: una solicitud sigue pendiente' }),
    aviso(4, 'est@estud.usfq.edu.ec', { subject: 'Tu solicitud n.º 9 fue aprobada', link_path: '/mis-solicitudes' }),
  ];
  const { rpc, llamadas } = baseFalsa(avisos);
  const smtp = smtpFalso();
  const r = await ejecutar({ rpc, transporte: smtp, sitio: SITIO, from: DE, log: () => {} });

  assert.equal(smtp.enviados.length, 2);
  const [resumen, normal] = smtp.enviados;
  assert.equal(resumen.to, 'admin@usfq.edu.ec');
  assert.equal(resumen.subject, 'Tienes 3 avisos nuevos');
  assert.match(resumen.text, /1\. Tienes una solicitud nueva[\s\S]*2\. Tienes una cuenta por revisar[\s\S]*3\. Recordatorio/);
  assert.match(resumen.text, /\/admin\?pestana=cuentas/);
  assert.equal((resumen.html.match(/>Revisar ahora</g) ?? []).length, 3);
  assert.equal(normal.subject, 'Tu solicitud n.º 9 fue aprobada');

  assert.deepEqual(llamadas.map((l) => l.nombre),
    ['mail_enqueue_reminders', 'mail_take_pending', 'mail_mark', 'mail_mark']);
  assert.deepEqual(llamadas[1].args, { p_limit: 100, p_simulacro: false });
  assert.deepEqual(llamadas[2].args, { p_ids: [1, 2, 3], p_ok: true, p_error: null });
  assert.deepEqual(llamadas[3].args, { p_ids: [4], p_ok: true, p_error: null });
  assert.deepEqual(r, { encolados: 2, tomados: 4, correos: 2, enviados: 2, fallidos: 0, sinMarcar: 0 });
});

test('--simulacro: imprime lo que enviaría y no envía, no marca ni encola', async () => {
  const { rpc, llamadas } = baseFalsa([aviso(1, 'a@usfq.edu.ec'), aviso(2, 'a@usfq.edu.ec')]);
  const smtp = smtpFalso();
  const { lineas, log } = registro();
  const r = await ejecutar({ rpc, transporte: smtp, sitio: SITIO, from: DE, simulacro: true, log });
  assert.equal(smtp.enviados.length, 0);
  assert.deepEqual(llamadas.map((l) => l.nombre), ['mail_take_pending']);
  assert.deepEqual(llamadas[0].args, { p_limit: 100, p_simulacro: true });
  const salida = lineas.join('\n');
  assert.match(salida, /Para: a@usfq\.edu\.ec/);
  assert.match(salida, /Asunto: Tienes 2 avisos nuevos/);
  assert.equal(r.enviados, 0);
});

test('un error de envío se marca con su mensaje y no frena a los demás; el registro no muestra la dirección', async () => {
  const { rpc, llamadas } = baseFalsa([aviso(1, 'malo@usfq.edu.ec'), aviso(2, 'bueno@usfq.edu.ec')]);
  const smtp = smtpFalso({ fallaPara: ['malo@usfq.edu.ec'] });
  const { lineas, log } = registro();
  const r = await ejecutar({ rpc, transporte: smtp, sitio: SITIO, from: DE, log });
  const marcas = llamadas.filter((l) => l.nombre === 'mail_mark').map((l) => l.args);
  assert.equal(marcas[0].p_ok, false);
  assert.deepEqual(marcas[0].p_ids, [1]);
  assert.match(marcas[0].p_error, /550 buzón no existe/);
  assert.deepEqual(marcas[1], { p_ids: [2], p_ok: true, p_error: null });
  assert.equal(r.fallidos, 1);
  assert.equal(r.enviados, 1);
  const salida = lineas.join('\n');
  assert.match(salida, /falló \(EENVELOPE 550\)/);
  assert.doesNotMatch(salida, /malo@|bueno@/, 'fuera del simulacro no se imprimen direcciones');
});

test('si no se puede marcar, se cuenta como «sin marcar»', async () => {
  const { rpc } = baseFalsa([aviso(1, 'a@usfq.edu.ec')], { fallaMarcar: true });
  const r = await ejecutar({ rpc, transporte: smtpFalso(), sitio: SITIO, from: DE, log: () => {} });
  assert.equal(r.sinMarcar, 1);
});

test('sin avisos no envía nada', async () => {
  const { rpc } = baseFalsa([]);
  const smtp = smtpFalso();
  const r = await ejecutar({ rpc, transporte: smtp, sitio: SITIO, from: DE, log: () => {} });
  assert.equal(smtp.enviados.length, 0);
  assert.equal(r.correos, 0);
});

test('escapa el HTML de los textos (un motivo con etiquetas no se interpreta)', () => {
  const c = armarCorreo({ para: 'a@x', avisos: [aviso(1, 'a@x', { body_text: 'Motivo: <script>x</script> & "y"' })] },
    { sitio: SITIO, from: DE });
  assert.doesNotMatch(c.html, /<script>/);
  assert.match(c.html, /&lt;script&gt;x&lt;\/script&gt; &amp; &quot;y&quot;/);
});

test('entorno: nombra lo que falta sin mostrar valores; SMTP_HOST por defecto smtp.gmail.com', () => {
  const secreto = 'valor-secreto-que-no-debe-salir';
  const { faltan, config } = leerEntorno({ SUPABASE_URL: 'https://x.supabase.co/', MAIL_TOKEN: secreto, SITE_URL: 'https://s.invalid/' });
  assert.deepEqual(faltan, ['SUPABASE_ANON_KEY', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM']);
  assert.equal(config.smtp.host, 'smtp.gmail.com');
  assert.equal(config.smtp.port, 465);
  assert.equal(config.sitio, 'https://s.invalid');
  assert.equal(config.supabaseUrl, 'https://x.supabase.co');
  assert.deepEqual(leerEntorno({ SUPABASE_URL: 'u', SUPABASE_ANON_KEY: 'k', MAIL_TOKEN: 't', SITE_URL: SITIO },
    { simulacro: true }).faltan, []);
  assert.deepEqual(leerEntorno({ SITE_URL: 'https://s.invalid/admin' }).invalidas,
    ['SITE_URL (debe ser https://dominio, sin ruta)']);
});

test('rpc: manda el token en el cuerpo y la clave pública en las cabeceras; un error de la base se propaga', async () => {
  const pedidos = [];
  const fetchFalso = async (url, op) => {
    pedidos.push({ url, op });
    if (url.endsWith('mail_mark')) {
      return new Response(JSON.stringify({ message: 'Token de correo no válido.', code: '42501' }), { status: 401 });
    }
    return new Response('[]', { status: 200 });
  };
  const rpc = crearRpc({ supabaseUrl: 'https://x.supabase.co', anonKey: 'clave-publica', token: 'tok' }, fetchFalso);
  assert.deepEqual(await rpc('mail_take_pending', { p_limit: 5 }), []);
  assert.equal(pedidos[0].url, 'https://x.supabase.co/rest/v1/rpc/mail_take_pending');
  assert.equal(pedidos[0].op.headers.apikey, 'clave-publica');
  assert.deepEqual(JSON.parse(pedidos[0].op.body), { p_token: 'tok', p_limit: 5 });
  await assert.rejects(rpc('mail_mark', {}), /mail_mark: Token de correo no válido\./);
});

test('ejecutado sin variables: dice cuáles faltan, sale con error y no imprime valores', () => {
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'enviar-correos.mjs');
  const secreto = 'otro-valor-secreto-123';
  const r = spawnSync(process.execPath, [script], {
    env: { PATH: process.env.PATH, MAIL_TOKEN: secreto, SMTP_PASS: secreto },
    encoding: 'utf8',
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Faltan variables de entorno: SUPABASE_URL, SUPABASE_ANON_KEY, SITE_URL, SMTP_USER, SMTP_FROM\./);
  assert.doesNotMatch(r.stdout + r.stderr, new RegExp(secreto));
});

test('el transporte SMTP lleva tiempos de espera cortos (un servidor colgado no corta el trabajo sin marcar)', async () => {
  const { crearTransporteSmtp } = await import('./enviar-correos.mjs');
  const t = await crearTransporteSmtp({ host: 'smtp.ejemplo.invalid', port: 465, user: 'u', pass: 'p' });
  assert.equal(t.options.connectionTimeout, 20_000);
  assert.equal(t.options.greetingTimeout, 15_000);
  assert.equal(t.options.socketTimeout, 30_000);
  assert.equal(t.options.secure, true);
  t.close();
});

test('si el servidor SMTP falla (conexión o autenticación), no intenta los demás y los marca con ese error', async () => {
  const { rpc, llamadas } = baseFalsa([aviso(1, 'a@x.ec'), aviso(2, 'b@x.ec'), aviso(3, 'c@x.ec')]);
  let intentos = 0;
  const transporte = {
    async sendMail() {
      intentos += 1;
      const e = new Error('Invalid login: 535 credenciales');
      e.code = 'EAUTH';
      e.responseCode = 535;
      throw e;
    },
  };
  const r = await ejecutar({ rpc, transporte, sitio: SITIO, from: DE, log: () => {} });
  assert.equal(intentos, 1, 'solo se intentó el primero');
  const marcas = llamadas.filter((l) => l.nombre === 'mail_mark').map((l) => l.args);
  assert.equal(marcas.length, 3);
  assert.ok(marcas.every((m) => m.p_ok === false && /535 credenciales/.test(m.p_error)));
  assert.match(marcas[1].p_error, /^No se intentó/);
  assert.equal(r.fallidos, 3);
});
