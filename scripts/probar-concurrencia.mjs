#!/usr/bin/env node
// =====================================================================
//  probar-concurrencia.mjs · Bodega COCOA 2.0 · CA-3.6
//  Prueba de concurrencia REAL contra el proyecto de Supabase. PGlite no
//  puede probarla (una sola conexión).
//
//  Qué hace: tres cuentas de prueba inician sesión con la clave pública y
//  llaman submit_request A LA VEZ (Promise.all) sobre la misma ventana.
//    Escenario 1: 1 unidad libre, 3 solicitantes   ⇒ exactamente 1 éxito y 2 «no disponible».
//    Escenario 2: 2 unidades libres, 3 solicitantes ⇒ exactamente 2 éxitos y 1 «no disponible».
//    Escenario 3: 1 unidad, 2 ventanas contiguas    ⇒ ambas pasan.
//    Escenario 4: lote de 18, 3 × 7 piezas a la vez  ⇒ exactamente 2 éxitos (bloqueo FOR UPDATE del lote).
//  En todos comprueba que ninguna unidad quedó con dos reservas activas solapadas.
//
//  Requisitos (ver docs/api-reservas.md § «Prueba de concurrencia»):
//    - 04_reservas.sql ejecutado en el proyecto.
//    - 3 cuentas de prueba con contraseña, en estado «habilitado».
//    - Un archivo .env.test en la raíz (ignorado por git) con:
//        SUPABASE_URL=https://<tu-proyecto>.supabase.co
//        SUPABASE_ANON_KEY=<clave pública anon / publishable>
//        PRUEBA_CORREO_1=...   PRUEBA_CLAVE_1=...
//        PRUEBA_CORREO_2=...   PRUEBA_CLAVE_2=...
//        PRUEBA_CORREO_3=...   PRUEBA_CLAVE_3=...
//      Opcionales: PRODUCTO_UNA_UNIDAD (por defecto 18, Oculus quest)
//                  PRODUCTO_DOS_UNIDADES (por defecto 8, Fotómetro Spectra)
//                  PRODUCTO_LOTE_18 (por defecto 5, Avenger Steel Baby Stand, lote de 18)
//    - Plantilla: scripts/concurrencia.env.ejemplo
//
//  Uso:  node scripts/probar-concurrencia.mjs
//  Sale con código 0 si los cuatro escenarios cumplen; 1 si alguno falla.
//
//  Efecto en la base: deja solicitudes «pendiente» con el propósito
//  «PRUEBA DE CONCURRENCIA» en fechas aleatorias lejanas (años adelante).
//  Un administrador debe rechazarlas desde /admin (o con reject_request).
//  Nunca usa service_role: si la clave lo es, se niega a correr.
// =====================================================================
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rutaEnv = path.join(raiz, '.env.test');
const NO_DISPONIBLE = 'Ese equipo ya no está disponible en esas fechas.';
const PROPOSITO = 'PRUEBA DE CONCURRENCIA — rechazar';

function salir(msg) {
  console.error(`\n✖ ${msg}`);
  process.exit(1);
}

// ------------------------------------------------------------ configuración
if (!fs.existsSync(rutaEnv)) salir('Falta .env.test en la raíz. Copia scripts/concurrencia.env.ejemplo y complétalo.');
process.loadEnvFile(rutaEnv);

const { SUPABASE_URL, SUPABASE_ANON_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_ANON_KEY) salir('Faltan SUPABASE_URL o SUPABASE_ANON_KEY en .env.test.');

// Defensa: nunca correr con la clave secreta.
if (SUPABASE_ANON_KEY.startsWith('sb_secret_')) salir('Esa es una clave secreta. Usa la clave pública (anon / publishable).');
try {
  const carga = JSON.parse(Buffer.from(SUPABASE_ANON_KEY.split('.')[1] ?? '', 'base64url').toString());
  if (carga.role && carga.role !== 'anon') salir(`La clave tiene rol «${carga.role}». Usa la clave pública (anon).`);
} catch { /* claves nuevas (sb_publishable_…) no son JWT: está bien */ }

const cuentas = [1, 2, 3].map((n) => ({
  n,
  correo: process.env[`PRUEBA_CORREO_${n}`],
  clave: process.env[`PRUEBA_CLAVE_${n}`],
}));
for (const c of cuentas) {
  if (!c.correo || !c.clave) salir(`Faltan PRUEBA_CORREO_${c.n} o PRUEBA_CLAVE_${c.n} en .env.test.`);
}
const PRODUCTO_1 = Number(process.env.PRODUCTO_UNA_UNIDAD ?? 18);
const PRODUCTO_2 = Number(process.env.PRODUCTO_DOS_UNIDADES ?? 8);
const PRODUCTO_LOTE = Number(process.env.PRODUCTO_LOTE_18 ?? 5);

// ------------------------------------------------------------ utilidades
// Fecha aleatoria entre ~1 y ~8 años adelante, para no chocar con datos reales
// ni con ejecuciones anteriores. Horas en Ecuador (UTC−5), en bloques válidos.
function diaAleatorio() {
  const dias = 400 + Math.floor(Math.random() * 2500);
  return new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);
}
const hora = (dia, hhmm) => `${dia}T${hhmm}:00-05:00`;

async function conectar(c) {
  const cliente = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await cliente.auth.signInWithPassword({ email: c.correo, password: c.clave });
  if (error) salir(`La cuenta ${c.n} no pudo iniciar sesión: ${error.message}`);
  return { ...c, cliente, uid: data.user.id };
}

async function rpc(cuenta, fn, args) {
  const { data, error } = await cuenta.cliente.rpc(fn, args);
  if (error) throw new Error(`[cuenta ${cuenta.n}] ${fn}: ${error.message}`);
  return data;
}

// Deja el carrito de la cuenta con un único producto y la ventana indicada.
async function prepararCarrito(cuenta, producto, [ini, fin], cantidad = 1) {
  const actual = await rpc(cuenta, 'get_cart', {});
  for (const i of actual?.cart?.items ?? []) {
    await rpc(cuenta, 'remove_from_cart', { p_product_id: i.product_id, p_kit_id: i.kit_id });
  }
  await rpc(cuenta, 'add_to_cart', { p_product_id: producto, p_kit_id: null, p_quantity: cantidad });
  await rpc(cuenta, 'set_cart_window', { p_start: ini, p_end: fin });
}

async function libres(cuenta, producto, [ini, fin]) {
  const r = await rpc(cuenta, 'get_availability', { p_product_ids: [producto], p_start: ini, p_end: fin });
  return r?.[0]?.free_units ?? 0;
}

// Envía las solicitudes de todas las cuentas A LA VEZ.
async function enviarALaVez(participantes) {
  return Promise.all(participantes.map(async (c) => {
    const { data, error } = await c.cliente.rpc('submit_request', { p_purpose: PROPOSITO });
    return { cuenta: c.n, data, error };
  }));
}

// Lee las reservas con serie de las solicitudes exitosas (cada cuenta ve las suyas).
async function reservasDe(resultados, participantes) {
  const todas = [];
  for (const r of resultados.filter((x) => x.data?.ok)) {
    const c = participantes.find((p) => p.n === r.cuenta);
    const { data, error } = await c.cliente
      .from('asset_reservations')
      .select('asset_id, during, active')
      .eq('request_id', r.data.request_id);
    if (error) throw new Error(`[cuenta ${c.n}] no pudo leer sus reservas: ${error.message}`);
    todas.push(...data);
  }
  return todas;
}

// Rango de Postgres «["2030-01-01 15:00:00+00","2030-01-01 17:00:00+00")» → [ms, ms).
function rango(texto) {
  const [a, b] = texto.slice(1, -1).split(',').map((s) => new Date(s.replaceAll('"', '').replace(' ', 'T').replace(/\+00$/, 'Z')).getTime());
  return [a, b];
}
function haySolape(reservas) {
  const activas = reservas.filter((r) => r.active);
  for (let i = 0; i < activas.length; i++) {
    for (let j = i + 1; j < activas.length; j++) {
      if (activas[i].asset_id !== activas[j].asset_id) continue;
      const [a1, b1] = rango(activas[i].during);
      const [a2, b2] = rango(activas[j].during);
      if (a1 < b2 && a2 < b1) return true; // [a,b) se solapan
    }
  }
  return false;
}

function resumir(resultados) {
  const exitos = resultados.filter((r) => r.data?.ok === true);
  const noDisp = resultados.filter((r) => r.error?.message?.startsWith(NO_DISPONIBLE));
  const otros = resultados.filter((r) => !exitos.includes(r) && !noDisp.includes(r));
  for (const r of resultados) {
    const txt = r.data?.ok ? `éxito (solicitud ${r.data.request_id})` : (r.error?.message ?? JSON.stringify(r.data));
    console.log(`   cuenta ${r.cuenta}: ${txt}`);
  }
  return { exitos: exitos.length, noDisp: noDisp.length, otros: otros.length };
}

// ------------------------------------------------------------ escenarios
async function escenario(nombre, { participantes, producto, ventanas, libresEsperadas, exitosEsperados, cantidad = 1 }) {
  console.log(`\n▶ ${nombre}`);
  const antes = await libres(participantes[0], producto, ventanas[0]);
  if (antes !== libresEsperadas) {
    throw new Error(`Se esperaban ${libresEsperadas} unidades libres del producto ${producto} y hay ${antes}. ` +
      'Revisa PRODUCTO_UNA_UNIDAD / PRODUCTO_DOS_UNIDADES o vuelve a ejecutar (otra fecha aleatoria).');
  }
  for (let i = 0; i < participantes.length; i++) {
    await prepararCarrito(participantes[i], producto, ventanas[i % ventanas.length], cantidad);
  }
  const resultados = await enviarALaVez(participantes);
  const r = resumir(resultados);
  const solape = haySolape(await reservasDe(resultados, participantes));
  const fallidos = participantes.length - exitosEsperados;
  const ok = r.exitos === exitosEsperados && r.noDisp === fallidos && r.otros === 0 && !solape;
  console.log(`   esperado: ${exitosEsperados} éxito(s) y ${fallidos} «no disponible»; ` +
    `obtenido: ${r.exitos} y ${r.noDisp}; otros errores: ${r.otros}; solape: ${solape ? 'SÍ' : 'no'}`);
  console.log(ok ? '   ✔ cumple' : '   ✖ NO cumple');
  // Limpia los carritos que quedaron con ítems (los que no lograron enviar).
  for (const c of participantes) {
    const actual = await rpc(c, 'get_cart', {});
    for (const i of actual?.cart?.items ?? []) {
      await rpc(c, 'remove_from_cart', { p_product_id: i.product_id, p_kit_id: i.kit_id });
    }
  }
  return ok;
}

const participantes = await Promise.all(cuentas.map(conectar));
console.log(`Sesiones iniciadas: ${participantes.length} cuentas de prueba. Proyecto: ${new URL(SUPABASE_URL).host}`);

const d1 = diaAleatorio();
const d2 = diaAleatorio();
const d3 = diaAleatorio();
const d4 = diaAleatorio();
const resultados = [];
try {
  resultados.push(await escenario(`Escenario 1 · 1 unidad, 3 solicitantes, misma ventana (${d1})`, {
    participantes, producto: PRODUCTO_1,
    ventanas: [[hora(d1, '10:00'), hora(d1, '12:00')]],
    libresEsperadas: 1, exitosEsperados: 1,
  }));
  resultados.push(await escenario(`Escenario 2 · 2 unidades, 3 solicitantes, misma ventana (${d2})`, {
    participantes, producto: PRODUCTO_2,
    ventanas: [[hora(d2, '10:00'), hora(d2, '12:00')]],
    libresEsperadas: 2, exitosEsperados: 2,
  }));
  resultados.push(await escenario(`Escenario 3 · 1 unidad, ventanas contiguas 10:00–12:00 y 12:00–14:00 (${d3})`, {
    participantes: participantes.slice(0, 2), producto: PRODUCTO_1,
    ventanas: [[hora(d3, '10:00'), hora(d3, '12:00')], [hora(d3, '12:00'), hora(d3, '14:00')]],
    libresEsperadas: 1, exitosEsperados: 2,
  }));
  resultados.push(await escenario(`Escenario 4 · lote de 18, 3 solicitantes de 7 piezas, misma ventana (${d4})`, {
    participantes, producto: PRODUCTO_LOTE, cantidad: 7,
    ventanas: [[hora(d4, '10:00'), hora(d4, '12:00')]],
    libresEsperadas: 18, exitosEsperados: 2,
  }));
} catch (e) {
  salir(e.message);
}

const todos = resultados.every(Boolean);
console.log(`\n${todos ? '✔ Los 4 escenarios cumplen.' : '✖ Al menos un escenario NO cumple.'}`);
console.log(`Recuerda: un administrador debe rechazar las solicitudes con el propósito «${PROPOSITO}».`);
process.exit(todos ? 0 : 1);
