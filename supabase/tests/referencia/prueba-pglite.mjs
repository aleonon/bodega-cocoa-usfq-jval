// REFERENCIA verificada el 30 nov 2026 con @electric-sql/pglite (Postgres en Node, sin Docker).
// Resultado de esa corrida: el SQL del profesor carga (30 productos); con el valor nuevo de Supabase
// (sin GRANT automático) anon NO puede leer v_catalogo; con los GRANT del script 02 sí puede, y NO puede
// leer cost_price ni serial_number; la restricción EXCLUDE rechaza solapes y permite intervalos contiguos;
// el conteo de stock bajo bloqueo de fila rechaza lo que excede el lote (probado en secuencia, no en paralelo).
// LÍMITES: PGlite NO es Supabase (sin Auth ni Storage) y aquí no se probó concurrencia real.
// Uso: node prueba-pglite.mjs data-private/catalogo_demo.sql
// Claude Code: léelo, reutiliza su estructura y amplíalo; no lo trates como prueba final.
// Prueba local (PGlite = Postgres en Node). NO es Supabase: no hay Auth, Storage ni pooler.
// Verifica: (1) el SQL del profesor carga, (2) permisos por columna + vistas security_invoker,
// (3) restricción de exclusión sobre tstzrange, (4) conteo de stock bajo bloqueo de fila.
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import fs from 'node:fs';

const SQL = fs.readFileSync(process.argv[2], 'utf8')
  .replace("https://TU-PROYECTO.supabase.co", "https://demo.supabase.co");

const db = new PGlite({ extensions: { btree_gist } });
const ok = (m) => console.log('  OK  ', m);
const bad = (m) => { console.log('  FALLA', m); process.exitCode = 1; };
async function intenta(sql, esperaError, etiqueta) {
  try { const r = await db.exec(sql); if (esperaError) bad(etiqueta + ' (debía fallar y no falló)'); else ok(etiqueta); return r; }
  catch (e) { if (esperaError) ok(etiqueta + ' -> ' + e.message.split('\n')[0]); else bad(etiqueta + ' -> ' + e.message); }
}

// Roles como en Supabase. Simulamos el valor por defecto NUEVO: sin GRANT automático a tablas.
await db.exec(`create role anon nologin; create role authenticated nologin;
  grant usage on schema public to anon, authenticated;`);
await db.exec(`create extension if not exists btree_gist;`);

console.log('1) Carga del SQL del profesor');
await intenta(SQL, false, 'catalogo_demo.sql se ejecuta completo');
let r = await db.query('select count(*)::int n from products'); console.log('     productos:', r.rows[0].n);

console.log('2) Sin GRANT a tablas (valor por defecto nuevo de Supabase): ¿funciona el catálogo?');
await db.exec('set role anon');
await intenta('select count(*) from v_catalogo', true, 'anon lee v_catalogo con el SQL tal cual');
await db.exec('reset role');

console.log('3) Endurecimiento propuesto');
await db.exec(`
  revoke all on all tables in schema public from anon, authenticated;
  grant select on public.categories, public.products, public.stock_items,
                  public.product_images, public.kits, public.kit_items to anon, authenticated;
  grant select (id, product_id, status) on public.assets to anon, authenticated;
  grant select on public.v_catalogo, public.v_kits to anon, authenticated;`);
await db.exec('set role anon');
await intenta('select count(*) from v_catalogo', false, 'anon lee v_catalogo');
await intenta('select count(*) from v_kits', false, 'anon lee v_kits');
await intenta('select cost_price from assets', true, 'anon NO lee cost_price');
await intenta('select serial_number from assets', true, 'anon NO lee serial_number');
await intenta('select * from assets', true, 'anon NO puede select * en assets');
await intenta('select id, product_id, status from assets limit 1', false, 'anon sí lee id, product_id, status');
await db.exec('reset role');
r = await db.query("select name, serialized_units, stock_units from v_catalogo order by name limit 3");
console.log('     ejemplo v_catalogo:', JSON.stringify(r.rows));

console.log('4) Restricción de exclusión sobre unidades con serie');
await db.exec(`
  create table asset_reservations (
    id bigint generated always as identity primary key,
    asset_id bigint not null references assets(id),
    during tstzrange not null,
    active boolean not null default true,
    constraint no_overlap exclude using gist (asset_id with =, during with &&) where (active)
  );`);
const t = (a, b) => `tstzrange('${a}','${b}','[)')`;
await intenta(`insert into asset_reservations(asset_id, during) values (1, ${t('2026-12-03 09:00-05','2026-12-03 12:00-05')})`, false, 'primera reserva de la unidad 1');
await intenta(`insert into asset_reservations(asset_id, during) values (1, ${t('2026-12-03 11:00-05','2026-12-03 14:00-05')})`, true, 'solape rechazado');
await intenta(`insert into asset_reservations(asset_id, during) values (1, ${t('2026-12-03 12:00-05','2026-12-03 14:00-05')})`, false, 'contigua [12:00,14:00) permitida');
await intenta(`insert into asset_reservations(asset_id, during) values (2, ${t('2026-12-03 11:00-05','2026-12-03 13:00-05')})`, false, 'otra unidad, mismo horario, permitida');
await db.exec(`update asset_reservations set active=false where asset_id=1 and during && ${t('2026-12-03 11:00-05','2026-12-03 11:30-05')}`);
await intenta(`insert into asset_reservations(asset_id, during) values (1, ${t('2026-12-03 10:00-05','2026-12-03 11:30-05')})`, false, 'al desactivar la reserva, el horario queda libre');

console.log('5) Stock por cantidad (suma de reservas solapadas ≤ cantidad del lote)');
await db.exec(`
  create table stock_reservations (
    id bigint generated always as identity primary key,
    stock_item_id bigint not null references stock_items(id),
    quantity int not null check (quantity > 0),
    during tstzrange not null,
    active boolean not null default true
  );
  create function reserve_stock(p_stock bigint, p_qty int, p_during tstzrange) returns boolean
  language plpgsql as $$
  declare total int; usado int;
  begin
    select quantity into total from stock_items where id = p_stock for update;  -- serializa por lote
    select coalesce(sum(quantity),0) into usado from stock_reservations
      where stock_item_id = p_stock and active and during && p_during;
    if usado + p_qty > total then return false; end if;
    insert into stock_reservations(stock_item_id, quantity, during) values (p_stock, p_qty, p_during);
    return true;
  end $$;`);
// lote 3: Avenger Steel Baby Stand, cantidad 18
const q = async (n, a, b) => (await db.query(`select reserve_stock(3, ${n}, ${t(a, b)}) ok`)).rows[0].ok;
console.log('     18 pedidos de 10, luego 8 en el mismo horario:', await q(10, '2026-12-04 09:00-05', '2026-12-04 12:00-05'), await q(8, '2026-12-04 10:00-05', '2026-12-04 11:00-05'), '| 1 más:', await q(1, '2026-12-04 10:00-05', '2026-12-04 11:00-05'), '| otro horario:', await q(18, '2026-12-04 12:00-05', '2026-12-04 15:00-05'));
console.log(process.exitCode ? '\nRESULTADO: hubo fallas' : '\nRESULTADO: todo lo comprobado pasó');
