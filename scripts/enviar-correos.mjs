#!/usr/bin/env node
// =====================================================================
//  enviar-correos.mjs · Bodega COCOA 2.0 · CA-12.1 a CA-12.4, CA-12.6, CA-12.7 (spec 02, RC2-03)
//  (CA-12.5 lo cumple el cliente: /admin sin sesión pide entrar y vuelve a la pestaña, client/src/rutas.tsx)
//  Envía por SMTP los avisos de `email_outbox` que ya pueden salir.
//  Lo ejecuta .github/workflows/enviar-correos.yml cada pocos minutos.
//
//  La BASE decide qué sale y cuándo (horario 06:30–23:30 para el
//  administrador, recordatorio de 6 h, reintentos). Este script solo:
//    1. encola los recordatorios vencidos      (mail_enqueue_reminders)
//    2. toma los avisos pendientes              (mail_take_pending)
//    3. los agrupa por destinatario: si alguien tiene varios, UN correo
//       resumen «Tienes N avisos nuevos»; si tiene uno, el correo normal
//    4. envía y marca cada aviso como enviado o con error (mail_mark)
//
//  Entra con la clave PÚBLICA (rol anon) y el token MAIL_TOKEN. No usa
//  service_role. Nunca imprime los valores del entorno. Fuera de
//  --simulacro tampoco imprime direcciones ni contenido (los registros de
//  GitHub Actions de un repositorio público los puede leer cualquiera).
//
//  Variables de entorno:
//    SUPABASE_URL, SUPABASE_ANON_KEY, MAIL_TOKEN, SITE_URL
//    SMTP_USER, SMTP_PASS, SMTP_FROM (no hacen falta con --simulacro)
//    SMTP_HOST (por defecto smtp.gmail.com), SMTP_PORT (por defecto 465)
//
//  Uso:
//    node scripts/enviar-correos.mjs              envía y marca
//    node scripts/enviar-correos.mjs --simulacro  imprime lo que enviaría; no envía,
//                                                 no marca y no encola nada
// =====================================================================
import { pathToFileURL } from 'node:url';

// El máximo que entrega la base por llamada. Alto para que el resumen de las
// 06:30 de cada administrador salga en un solo correo (con más de 100 avisos
// pendientes a la vez, alguien podría recibir dos resúmenes).
const LIMITE = 100;
// Tiempos de espera SMTP muy por debajo del límite del trabajo de Actions
// (10 min): si el servidor se cuelga, el aviso se marca con error en vez de
// quedar sin marcar.
const ESPERAS_SMTP = { connectionTimeout: 20_000, greetingTimeout: 15_000, socketTimeout: 30_000 };

/** Lee la configuración. Devuelve los NOMBRES de lo que falta, nunca valores. */
export function leerEntorno(env, { simulacro = false } = {}) {
  const requeridas = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'MAIL_TOKEN', 'SITE_URL'];
  if (!simulacro) requeridas.push('SMTP_USER', 'SMTP_PASS', 'SMTP_FROM');
  const faltan = requeridas.filter((k) => !(env[k] ?? '').trim());
  const invalidas = [];
  const sitio = (env.SITE_URL ?? '').trim().replace(/\/+$/, '');
  if (sitio && !/^https?:\/\/[^/\s]+$/.test(sitio)) invalidas.push('SITE_URL (debe ser https://dominio, sin ruta)');
  const puerto = Number((env.SMTP_PORT ?? '').trim() || 465);
  if (!Number.isInteger(puerto) || puerto <= 0) invalidas.push('SMTP_PORT');
  return {
    faltan,
    invalidas,
    config: {
      supabaseUrl: (env.SUPABASE_URL ?? '').trim().replace(/\/+$/, ''),
      anonKey: (env.SUPABASE_ANON_KEY ?? '').trim(),
      token: (env.MAIL_TOKEN ?? '').trim(),
      sitio,
      smtp: {
        host: (env.SMTP_HOST ?? '').trim() || 'smtp.gmail.com',
        port: puerto,
        user: (env.SMTP_USER ?? '').trim(),
        pass: env.SMTP_PASS ?? '',
        from: (env.SMTP_FROM ?? '').trim(),
      },
    },
  };
}

/** Llama a una función de la base por la API REST de Supabase, con el token. */
export function crearRpc({ supabaseUrl, anonKey, token }, fetchFn = fetch) {
  return async (nombre, args = {}) => {
    const r = await fetchFn(`${supabaseUrl}/rest/v1/rpc/${nombre}`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_token: token, ...args }),
      signal: AbortSignal.timeout(20_000),
    });
    const texto = await r.text();
    let datos = null;
    try { datos = texto ? JSON.parse(texto) : null; } catch { datos = null; }
    if (!r.ok) {
      const msg = datos?.message ?? `respuesta ${r.status}`;
      throw new Error(`${nombre}: ${msg}`);
    }
    return datos;
  };
}

/** Agrupa los avisos por destinatario, en el orden en que llegaron. */
export function agrupar(avisos) {
  const grupos = new Map();
  for (const a of avisos) {
    const clave = String(a.to_email).trim().toLowerCase();
    if (!grupos.has(clave)) grupos.set(clave, []);
    grupos.get(clave).push(a);
  }
  return [...grupos.entries()].map(([para, lista]) => ({ para, avisos: lista }));
}

const escapar = (s) => String(s ?? '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const enlace = (sitio, ruta) => (ruta ? `${sitio}${ruta}` : null);

// Colores de client/src/styles/tokens.css. Excepción a DESIGN.md (tipografía): los
// clientes de correo no cargan fuentes web, así que el título va en Inter/Arial y
// no en Archivo Black. Contraste: coal sobre blanco 16:1;
// muted (#66635D) sobre blanco 5.9:1. El botón mide 44 px de alto.
const C = { coal: '#1E1E1E', muted: '#66635D', line: '#DEDDD8', blanco: '#FFFFFF' };

function boton(url) {
  return `<p style="margin:16px 0 8px;"><a href="${escapar(url)}" style="display:inline-block;background:${C.coal};color:${C.blanco};text-decoration:none;font-weight:bold;font-size:16px;line-height:20px;padding:12px 20px;border-radius:6px;">Revisar ahora</a></p>
<p style="margin:0 0 8px;font-size:13px;color:${C.muted};">Si el botón no funciona, copia este enlace: ${escapar(url)}</p>`;
}

function marco(titulo, cuerpo) {
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>${escapar(titulo)}</title></head>
<body style="margin:0;padding:24px;background:${C.blanco};color:${C.coal};font-family:Inter,Arial,sans-serif;">
<div style="max-width:560px;margin:0 auto;">
<p style="margin:0 0 16px;font-size:14px;color:${C.muted};">Bodega COCOA · USFQ</p>
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;">${escapar(titulo)}</h1>
${cuerpo}
<p style="margin:24px 0 0;padding-top:12px;border-top:1px solid ${C.line};font-size:13px;color:${C.muted};">Este correo lo envió Bodega COCOA automáticamente. Menos fricción. Más creación.</p>
</div></body></html>`;
}

const PIE = '\n\n—\nEste correo lo envió Bodega COCOA automáticamente. Menos fricción. Más creación.';

/** Arma el correo de un grupo: el normal si hay un aviso; el resumen si hay varios. */
export function armarCorreo(grupo, { sitio, from }) {
  const { para, avisos } = grupo;
  if (avisos.length === 1) {
    const a = avisos[0];
    const url = enlace(sitio, a.link_path);
    return {
      from, to: para, subject: a.subject,
      text: `${a.body_text}${url ? `\n\nRevisar ahora: ${url}` : ''}${PIE}`,
      html: marco(a.subject, `<p style="margin:0;font-size:16px;line-height:1.5;">${escapar(a.body_text)}</p>${url ? boton(url) : ''}`),
    };
  }
  const asunto = `Tienes ${avisos.length} avisos nuevos`;
  const texto = avisos.map((a, i) => {
    const url = enlace(sitio, a.link_path);
    return `${i + 1}. ${a.subject}\n${a.body_text}${url ? `\nRevisar ahora: ${url}` : ''}`;
  }).join('\n\n');
  const html = avisos.map((a) => {
    const url = enlace(sitio, a.link_path);
    return `<div style="margin:0 0 16px;padding:16px 0 0;border-top:1px solid ${C.line};">
<h2 style="margin:0 0 8px;font-size:18px;line-height:1.3;">${escapar(a.subject)}</h2>
<p style="margin:0;font-size:16px;line-height:1.5;">${escapar(a.body_text)}</p>${url ? boton(url) : ''}</div>`;
  }).join('\n');
  return { from, to: para, subject: asunto, text: `${texto}${PIE}`, html: marco(asunto, html) };
}

/** Mensaje de error para guardar en la base (privada) y uno corto para el registro público. */
// Errores del servidor SMTP (no del destinatario): si pasan, los demás correos de
// esta ejecución fallarían igual y gastarían el tiempo del trabajo.
const ERRORES_DE_SERVIDOR = new Set(['ECONNECTION', 'ETIMEDOUT', 'EAUTH', 'ESOCKET', 'EDNS', 'ECONNREFUSED', 'ECONNRESET']);

function describirError(e) {
  const completo = String(e?.message ?? e ?? 'Error desconocido').slice(0, 500);
  const corto = [e?.code, e?.responseCode].filter(Boolean).join(' ') || 'error de envío';
  return { completo, corto, deServidor: ERRORES_DE_SERVIDOR.has(e?.code) };
}

/**
 * Ciclo completo. `rpc(nombre, args)` llama a la base (con el token ya puesto);
 * `transporte.sendMail(correo)` envía. Devuelve un resumen con números.
 */
export async function ejecutar({ rpc, transporte, sitio, from, simulacro = false, log = console.log, limite = LIMITE }) {
  const resumen = { encolados: 0, tomados: 0, correos: 0, enviados: 0, fallidos: 0, sinMarcar: 0 };

  if (simulacro) {
    log('Simulacro: no se encolan recordatorios, no se envía ni se marca nada.');
  } else {
    resumen.encolados = Number(await rpc('mail_enqueue_reminders')) || 0;
  }

  const avisos = (await rpc('mail_take_pending', { p_limit: limite, p_simulacro: simulacro })) ?? [];
  resumen.tomados = avisos.length;
  const grupos = agrupar(avisos);
  resumen.correos = grupos.length;
  log(`Recordatorios encolados: ${resumen.encolados}. Avisos listos: ${avisos.length}. Correos a armar: ${grupos.length}.`);

  let caida = null;  // error del servidor SMTP que corta el resto de la ejecución
  for (const [i, grupo] of grupos.entries()) {
    const correo = armarCorreo(grupo, { sitio, from });
    const ids = grupo.avisos.map((a) => a.id);
    const etiqueta = `Correo ${i + 1}/${grupos.length} (avisos ${ids.join(', ')})`;

    if (simulacro) {
      log(`\n--- ${etiqueta} ---\nPara: ${correo.to}\nAsunto: ${correo.subject}\n\n${correo.text}`);
      continue;
    }

    let ok = true;
    let error = null;
    if (caida) {
      // No se intenta: se marca con el error real del servidor (cuenta un intento),
      // en vez de dejarlo reservado y sin marcar.
      ok = false;
      error = { ...caida, completo: `No se intentó: el servidor SMTP falló antes en esta ejecución. ${caida.completo}`.slice(0, 500) };
    } else {
      try {
        await transporte.sendMail(correo);
      } catch (e) {
        ok = false;
        error = describirError(e);
        if (error.deServidor) caida = error;
      }
    }
    try {
      await rpc('mail_mark', { p_ids: ids, p_ok: ok, p_error: error?.completo ?? null });
    } catch (e) {
      resumen.sinMarcar += ids.length;
      log(`${etiqueta}: ${ok ? 'enviado' : 'falló'}, pero NO se pudo marcar (${String(e.message).slice(0, 200)}).`);
    }
    if (ok) {
      resumen.enviados += 1;
      log(`${etiqueta}: enviado.`);
    } else {
      resumen.fallidos += 1;
      log(`${etiqueta}: falló (${error.corto}); se reintentará hasta 5 veces.`);
    }
  }
  return resumen;
}

export async function crearTransporteSmtp(smtp) {
  const { default: nodemailer } = await import('nodemailer');
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    auth: { user: smtp.user, pass: smtp.pass },
    ...ESPERAS_SMTP,
  });
}

async function principal() {
  const simulacro = process.argv.includes('--simulacro');
  const { faltan, invalidas, config } = leerEntorno(process.env, { simulacro });
  if (faltan.length || invalidas.length) {
    if (faltan.length) console.error(`Faltan variables de entorno: ${faltan.join(', ')}.`);
    if (invalidas.length) console.error(`Variables con formato no válido: ${invalidas.join(', ')}.`);
    process.exitCode = 1;
    return;
  }
  const rpc = crearRpc(config);
  const transporte = simulacro ? null : await crearTransporteSmtp(config.smtp);
  try {
    const r = await ejecutar({ rpc, transporte, sitio: config.sitio, from: config.smtp.from, simulacro });
    console.log(`\nListo. Enviados: ${r.enviados}. Con error: ${r.fallidos}. Sin marcar: ${r.sinMarcar}.`);
    if (r.fallidos || r.sinMarcar) process.exitCode = 1;
  } catch (e) {
    console.error(`No se pudo completar el envío: ${String(e.message).slice(0, 300)}`);
    process.exitCode = 1;
  } finally {
    transporte?.close?.();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await principal();
}
