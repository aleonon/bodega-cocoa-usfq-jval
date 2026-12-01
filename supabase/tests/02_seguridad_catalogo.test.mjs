// CA-2.3 · El catálogo se lee con la clave pública, pero sin costos, series ni notas.
// Necesita el SQL del profesor en data-private/catalogo_demo.sql (no está en git).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nuevaBase, como, debeFallar, leer, RUTA_CATALOGO } from './ayudas.mjs';

const hayCatalogo = fs.existsSync(RUTA_CATALOGO);
const opciones = hayCatalogo ? {} : { skip: 'falta data-private/catalogo_demo.sql (no se versiona)' };
let db;

before(async () => {
  if (!hayCatalogo) return;
  db = await nuevaBase();
  await db.exec(fs.readFileSync(RUTA_CATALOGO, 'utf8'));
});

test('sin el script 02 (valor nuevo de Supabase), anon no lee v_catalogo', opciones, async () => {
  const msg = await como(db, 'anon', null, () => debeFallar(db.query('select count(*) from public.v_catalogo')));
  assert.match(msg, /permission denied/);
});

test('el script 02 es idempotente (se ejecuta dos veces)', opciones, async () => {
  const script = leer('supabase/sql/02_seguridad_catalogo.sql');
  await db.exec(script);
  await db.exec(script);
});

test('anon lee v_catalogo (30 productos) y v_kits', opciones, async () => {
  await como(db, 'anon', null, async () => {
    const c = await db.query('select count(*)::int n from public.v_catalogo');
    assert.equal(c.rows[0].n, 30);
    const k = await db.query('select count(*)::int n from public.v_kits');
    assert.ok(k.rows[0].n > 0);
  });
});

for (const col of ['cost_price', 'serial_number', 'notes', 'purchased_on', 'daily_rate']) {
  test(`anon y authenticated NO leen assets.${col}`, opciones, async () => {
    for (const rol of ['anon', 'authenticated']) {
      const msg = await como(db, rol, null, () => debeFallar(db.query(`select ${col} from public.assets`)));
      assert.match(msg, /permission denied/);
    }
  });
}

test('anon NO puede hacer select * en assets ni leer stock_items.notes', opciones, async () => {
  await como(db, 'anon', null, async () => {
    assert.match(await debeFallar(db.query('select * from public.assets')), /permission denied/);
    assert.match(await debeFallar(db.query('select notes from public.stock_items')), /permission denied/);
  });
});

test('anon sí lee assets(id, product_id, status) y el resto del catálogo', opciones, async () => {
  await como(db, 'anon', null, async () => {
    const a = await db.query('select id, product_id, status from public.assets');
    assert.equal(a.rows.length, 100);
    for (const t of ['categories', 'products', 'product_images', 'kit_items']) {
      await db.query(`select * from public.${t} limit 1`);
    }
    await db.query('select id, name, slug, available_count, image_url from public.kits limit 1');
    await db.query('select id, product_id, name, quantity from public.stock_items limit 1');
  });
});

const COLUMNAS_KITS_PUBLICAS = ['id', 'legacy_id', 'legacy_web_id', 'name', 'slug', 'description',
  'total_count', 'available_count', 'image_path', 'image_url', 'published_on_web', 'created_at'];

for (const col of ['discount_pct', 'legacy_carts_count']) {
  test(`anon y authenticated NO leen kits.${col}`, opciones, async () => {
    for (const rol of ['anon', 'authenticated']) {
      const msg = await como(db, rol, null, () => debeFallar(db.query(`select ${col} from public.kits`)));
      assert.match(msg, /permission denied/);
    }
  });
}

test('anon y authenticated no hacen select * en kits, pero sí leen el resto de columnas', opciones, async () => {
  for (const rol of ['anon', 'authenticated']) {
    await como(db, rol, null, async () => {
      assert.match(await debeFallar(db.query('select * from public.kits')), /permission denied/);
      const r = await db.query(`select ${COLUMNAS_KITS_PUBLICAS.join(', ')} from public.kits`);
      assert.equal(r.rows.length, 5);
    });
  }
});

test('los privilegios de kits por columna son exactamente los públicos', opciones, async () => {
  for (const rol of ['anon', 'authenticated']) {
    const r = await db.query(`select column_name from information_schema.column_privileges
      where grantee = $1 and table_schema = 'public' and table_name = 'kits'
        and privilege_type = 'SELECT' order by column_name`, [rol]);
    assert.deepEqual(r.rows.map((x) => x.column_name), [...COLUMNAS_KITS_PUBLICAS].sort());
  }
});

test('volver a ejecutar el 02 quita privilegios de más que ya existían sobre kits', opciones, async () => {
  // Como en una base real donde corrió la versión anterior del 02 (select completo).
  await db.exec(`grant select on public.kits to anon, authenticated;
                 grant select (discount_pct, legacy_carts_count) on public.kits to anon, authenticated;`);
  await db.exec(leer('supabase/sql/02_seguridad_catalogo.sql'));
  for (const rol of ['anon', 'authenticated']) {
    const t = await db.query(`select privilege_type from information_schema.role_table_grants
      where grantee = $1 and table_schema = 'public' and table_name = 'kits'`, [rol]);
    assert.deepEqual(t.rows, []);
    const c = await db.query(`select column_name from information_schema.column_privileges
      where grantee = $1 and table_name = 'kits' and column_name in ('discount_pct', 'legacy_carts_count')`, [rol]);
    assert.deepEqual(c.rows, []);
  }
});

test('el select del cliente sobre v_kits funciona como anon y como authenticated', opciones, async () => {
  // Mismas columnas que COLUMNAS_KIT en client/src/api/catalogo.ts.
  for (const rol of ['anon', 'authenticated']) {
    const r = await como(db, rol, null, () =>
      db.query('select id, name, slug, description, image_url, items from public.v_kits order by name'));
    assert.equal(r.rows.length, 5);
    assert.ok(r.rows.every((k) => Array.isArray(k.items) && k.items.length > 0));
  }
});

test('anon no puede escribir en el catálogo', opciones, async () => {
  await como(db, 'anon', null, async () => {
    assert.match(await debeFallar(db.query(`update public.assets set status = 'baja'`)), /permission denied/);
    assert.match(await debeFallar(db.query(`delete from public.products`)), /permission denied/);
  });
});

test('se mantienen las 7 políticas «lectura publica» del profesor', opciones, async () => {
  const r = await db.query(`select count(*)::int n from pg_policies
                             where schemaname = 'public' and policyname = 'lectura publica'`);
  assert.equal(r.rows[0].n, 7);
});

test('orden real: catálogo → 02 → 03 → 02 otra vez no borra los permisos del 03', opciones, async () => {
  await db.exec(leer('supabase/sql/03_cuentas.sql'));
  await db.exec(leer('supabase/sql/02_seguridad_catalogo.sql'));
  const r = await db.query(`select privilege_type from information_schema.role_table_grants
                             where grantee = 'authenticated' and table_schema = 'public'
                               and table_name = 'profiles'`);
  assert.deepEqual(r.rows.map((x) => x.privilege_type), ['SELECT']);
  const c = await db.query(`select count(*)::int n from information_schema.column_privileges
                             where grantee = 'authenticated' and table_name = 'profiles'
                               and privilege_type = 'UPDATE'`);
  assert.equal(c.rows[0].n, 2); // full_name y career
  await como(db, 'anon', null, async () => {
    assert.match(await debeFallar(db.query('select cost_price from public.assets')), /permission denied/);
  });
});
