// Captura con emulación real de ancho (CDP, sin dependencias). Uso:
// node capturar.mjs <puertoDevtools> <salida.png> <url> <ancho> [alto]
import fs from 'node:fs';
const [puerto, salida, url, ancho, alto = '900'] = process.argv.slice(2);
const pestaña = await (await fetch(`http://127.0.0.1:${puerto}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(pestaña.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let n = 0; const pendientes = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pendientes.has(m.id)) { pendientes.get(m.id)(m); pendientes.delete(m.id); } });
const cmd = (method, params = {}) => new Promise((r) => { const id = ++n; pendientes.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
await cmd('Emulation.setDeviceMetricsOverride', { width: +ancho, height: +alto, deviceScaleFactor: 1, mobile: +ancho < 600 });
await cmd('Page.enable');
await cmd('Page.navigate', { url });
await espera(6000);
const medir = await cmd('Runtime.evaluate', { returnByValue: true, expression: `(() => {
  const d = document.documentElement;
  const anchos = [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1)
    .slice(0, 5).map(e => e.tagName.toLowerCase() + '.' + (e.className||'').toString().split(' ')[0] + ' →' + Math.round(e.getBoundingClientRect().right));
  return { innerWidth, scrollWidth: d.scrollWidth, alto: d.scrollHeight, desbordan: anchos, h1: document.querySelector('h1')?.textContent };
})()` });
console.log(JSON.stringify(medir.result.result.value));
const altoTotal = Math.min(medir.result.result.value.alto, 6000);
await cmd('Emulation.setDeviceMetricsOverride', { width: +ancho, height: altoTotal, deviceScaleFactor: 1, mobile: +ancho < 600 });
await espera(1500);
const img = await cmd('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(salida, Buffer.from(img.result.data, 'base64'));
await fetch(`http://127.0.0.1:${puerto}/json/close/${pestaña.id}`);
ws.close();
