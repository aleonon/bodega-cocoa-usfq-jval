// Uso: node scripts/revision-visual/medir.mjs <puertoDevtools> <url> <ancho> <salida.png>
// Imprime: ancho de página, controles < 44 px y, si hay buscador, su posición tras hacer scroll.
// Mide en Chrome headless (CDP) una URL a un ancho: desborde, buscador fijo tras scroll y controles < 44 px.
import fs from 'node:fs';
const [puerto, url, ancho, salida] = process.argv.slice(2);
const t = await (await fetch(`http://127.0.0.1:${puerto}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let n = 0; const p = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && p.has(m.id)) { p.get(m.id)(m); p.delete(m.id); } });
const cmd = (method, params = {}) => new Promise((r) => { const id = ++n; p.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const evalua = async (e) => (await cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result.result.value;
await cmd('Emulation.setDeviceMetricsOverride', { width: +ancho, height: 844, deviceScaleFactor: 1, mobile: +ancho < 600 });
await cmd('Page.enable');
await cmd('Page.navigate', { url });
await espera(6000);
const r = await evalua(`(async () => {
  const visibles = [...document.querySelectorAll('a, button, input, [role=tab]')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden'; });
  const chicos = visibles.filter(e => { const b = e.getBoundingClientRect(); return b.height < 44 || b.width < 44; })
    .map(e => (e.tagName + ' «' + (e.getAttribute('aria-label') || e.textContent || e.placeholder || '').trim().slice(0, 30) + '» ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height)));
  const h1 = document.querySelector('h1')?.textContent;
  const tarjetas = document.querySelectorAll('main article, main li a').length;
  const base = { innerWidth, scrollWidth: document.documentElement.scrollWidth, h1, tarjetas, chicos: [...new Set(chicos)].slice(0, 12) };
  const busca = document.querySelector('[role=search]');
  if (busca) {
    window.scrollTo(0, 2000); await new Promise(r => setTimeout(r, 400));
    const b = busca.getBoundingClientRect(); const nav = document.querySelector('header').getBoundingClientRect();
    base.buscadorTrasScroll = { scrollY: Math.round(scrollY), top: Math.round(b.top), bottom: Math.round(b.bottom), navBottom: Math.round(nav.bottom), visible: b.top >= 0 && b.bottom <= innerHeight, tapadoPorNav: b.top < nav.bottom - 1 };
    window.scrollTo(0, 0); await new Promise(r => setTimeout(r, 300));
  }
  return base;
})()`);
console.log(JSON.stringify(r));
const alto = Math.min(await evalua('document.documentElement.scrollHeight'), 5000);
await cmd('Emulation.setDeviceMetricsOverride', { width: +ancho, height: alto, deviceScaleFactor: 1, mobile: +ancho < 600 });
await espera(1200);
fs.writeFileSync(salida, Buffer.from((await cmd('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
await fetch(`http://127.0.0.1:${puerto}/json/close/${t.id}`); ws.close();
