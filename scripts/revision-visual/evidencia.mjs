// Abre cada URL en Chrome headless y extrae lo visible (para la auditoría).
const [puerto, base] = process.argv.slice(2);
const pestaña = await (await fetch(`http://127.0.0.1:${puerto}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(pestaña.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let n = 0; const p = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && p.has(m.id)) { p.get(m.id)(m); p.delete(m.id); } });
const cmd = (method, params = {}) => new Promise((r) => { const id = ++n; p.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const evalua = async (expr) => (await cmd('Runtime.evaluate', { expression: expr, returnByValue: true })).result.result.value;
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
const LISTA = `(() => { const r = [...document.querySelectorAll('section')].find(s => s.querySelector('h2')?.textContent === 'Equipos');
  const tarjetas = r ? [...r.querySelectorAll('article')] : [];
  return { equipos: tarjetas.length, nombres: tarjetas.slice(0, 4).map(a => a.querySelector('h3').textContent),
    conFoto: tarjetas.filter(a => a.querySelector('img')).length, pendientes: tarjetas.filter(a => a.textContent.includes('Fotografía pendiente')).length,
    vacio: !!r?.textContent.includes('No encontramos equipos con esos filtros'),
    kits: [...document.querySelectorAll('section')].find(s => s.querySelector('h2')?.textContent === 'Kits')?.querySelectorAll('article').length ?? 0,
    prohibido: document.body.innerText.match(/\\$|precio|costo|n[uú]mero de serie|serial|comprar/gi) ?? [], series: document.body.innerText.match(/[^\\n]*serie[^\\n]*/gi) ?? [], busqueda: document.querySelector('input')?.value };
})()`;
const FICHA = `(() => ({ h1: document.querySelector('h1')?.textContent,
  datos: [...document.querySelectorAll('dt')].map(dt => dt.textContent + ': ' + dt.nextElementSibling.textContent),
  fotos: [...document.querySelectorAll('main img')].map(i => i.alt),
  componentes: [...document.querySelectorAll('main li')].map(li => li.textContent) }))()`;
for (const [ruta, expr] of [['/catalogo', LISTA], ['/catalogo?q=tascam', LISTA], ['/catalogo?q=TASCAM', LISTA],
  ['/catalogo?q=tripode', LISTA], ['/catalogo?categoria=grabadoras-y-mezcladoras', LISTA], ['/catalogo?q=zzzz', LISTA],
  ['/catalogo/tascam-dr-40', FICHA], ['/kits/kit-sony-pxw-z90v-1', FICHA]]) {
  await cmd('Page.navigate', { url: base + ruta });
  await espera(5000);
  console.log(ruta, JSON.stringify(await evalua(expr)));
}
await fetch(`http://127.0.0.1:${puerto}/json/close/${pestaña.id}`);
ws.close();
