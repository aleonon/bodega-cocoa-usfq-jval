// Genera, a partir del catalogo.sql del profesor (completo o demo), dos scripts que
// REEMPLAZAN SOLO LOS DATOS del catálogo y conservan nuestro esquema, políticas, vistas,
// grants y llaves foráneas:
//   supabase/sql/08a_limpiar_pruebas.local.sql   (borra carritos, solicitudes y kit_archive de prueba)
//   supabase/sql/08_catalogo_completo.local.sql  (importa los datos del profesor)
// Los dos quedan fuera de git (*.local.sql). Este archivo no lleva datos: los lee del SQL.
//
// Uso (desde la raíz del repo):
//   node scripts/catalogo-completo/generar.mjs [ruta/al/catalogo.sql]
// Sin ruta usa datos-profesor/catalogo_completo_estudiantes/catalogo.sql.
// Marcha atrás: node scripts/catalogo-completo/generar.mjs data-private/catalogo_demo.sql
//
// Del SQL del profesor se copian TAL CUAL solo los INSERT de las 7 tablas, el UPDATE de
// las URL de las fotos y los setval. Sus DROP ... CASCADE, CREATE, políticas «lectura
// publica», vistas y GRANT se descartan. Cualquier sentencia que no se reconozca detiene
// el generador: mejor fallar que pegar algo que nadie revisó.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TABLAS = ['categories', 'products', 'assets', 'stock_items', 'product_images', 'kits', 'kit_items'];
// Orden seguro para borrar: primero las que apuntan a otras.
export const ORDEN_BORRADO = ['kit_items', 'kits', 'product_images', 'stock_items', 'assets', 'products', 'categories'];
// Tablas nuestras con filas que apuntan al catálogo (04 y 07c). Si tienen filas, se aborta.
export const TABLAS_PRUEBA = ['cart_items', 'request_items', 'asset_reservations', 'stock_reservations', 'kit_archive'];

// Conteos esperados por catálogo (el nombre del parámetro identifica cuál es).
export const CATALOGOS = {
  'catalogo.project_url': {
    nombre: 'catálogo completo',
    filas: { categories: 17, products: 508, assets: 965, stock_items: 179, product_images: 228, kits: 81, kit_items: 578 },
  },
  'demo.project_url': {
    nombre: 'catálogo demo',
    filas: { categories: 13, products: 30, assets: 100, stock_items: 10, product_images: 33, kits: 5, kit_items: 19 },
  },
};

export const URL_EJEMPLO = 'https://TU-PROYECTO.supabase.co';

const V_CATALOGO = 'id,name,slug,description,category,vendor,model_number,serialized_units,stock_units,image_url';
const V_KITS = 'id,name,slug,description,image_url,available_count,items';

/**
 * Parte un script SQL en sentencias. Respeta comillas simples (con '' dentro),
 * comillas dobles, $tag$…$tag$ y comentarios. Devuelve el texto de cada sentencia
 * sin el punto y coma final y sin los comentarios ni espacios del inicio.
 */
export function partirSentencias(sql) {
  const sentencias = [];
  let inicio = 0;
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i];
    if (c === "'" || c === '"') {
      i++;
      while (i < n) {
        if (sql[i] === c) {
          if (sql[i + 1] === c) { i += 2; continue; }
          break;
        }
        i++;
      }
      if (i >= n) throw new Error('Comilla sin cerrar en el SQL del profesor.');
      i++;
    } else if (c === '-' && sql[i + 1] === '-') {
      while (i < n && sql[i] !== '\n') i++;
    } else if (c === '/' && sql[i + 1] === '*') {
      const fin = sql.indexOf('*/', i + 2);
      if (fin < 0) throw new Error('Comentario /* sin cerrar en el SQL del profesor.');
      i = fin + 2;
    } else if (c === '$') {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i, i + 64));
      if (m) {
        const fin = sql.indexOf(m[0], i + m[0].length);
        if (fin < 0) throw new Error(`Bloque ${m[0]} sin cerrar en el SQL del profesor.`);
        i = fin + m[0].length;
      } else {
        i++;
      }
    } else if (c === ';') {
      const texto = limpiarInicio(sql.slice(inicio, i));
      if (texto) sentencias.push(texto);
      i++;
      inicio = i;
    } else {
      i++;
    }
  }
  const resto = limpiarInicio(sql.slice(inicio));
  if (resto) throw new Error('El SQL del profesor termina con una sentencia sin punto y coma.');
  return sentencias;
}

function limpiarInicio(texto) {
  let t = texto;
  for (;;) {
    const antes = t;
    t = t.replace(/^\s+/, '').replace(/^--[^\n]*(\n|$)/, '');
    if (t === antes) return t.trimEnd();
  }
}

/** Clasifica y valida el SQL del profesor. Lanza Error con un mensaje claro si algo no cuadra. */
export function analizar(sql) {
  const conteoComentado = {};
  for (const m of sql.matchAll(/^-- (\w+) \((\d+) filas\)/gm)) conteoComentado[m[1]] = Number(m[2]);

  const parametro = /select\s+set_config\('([a-z_]+\.project_url)'/i.exec(sql)?.[1];
  if (!parametro || !CATALOGOS[parametro]) {
    throw new Error(`No reconozco el catálogo: el parámetro de la URL es ${parametro ?? '(ninguno)'}; ` +
      `espero uno de ${Object.keys(CATALOGOS).join(', ')}.`);
  }
  const esperado = CATALOGOS[parametro];

  const inserts = Object.fromEntries(TABLAS.map((t) => [t, []]));
  const updates = [];
  const setvals = {};
  for (const s of partirSentencias(sql)) {
    const bajo = s.toLowerCase();
    // Para clasificar: espacios repetidos fuera de los datos da igual (los INSERT se copian intactos).
    const cabeza = bajo.slice(0, 400).replace(/\s+/g, ' ');
    const ins = /^insert into public\.([a-z_]+) \(/.exec(bajo);
    const sv = /^select setval\(pg_get_serial_sequence\('public\.([a-z_]+)', 'id'\)/.exec(bajo);
    if (ins) {
      if (!TABLAS.includes(ins[1])) throw new Error(`INSERT en una tabla que no es del catálogo: ${ins[1]}.`);
      inserts[ins[1]].push(s);
    } else if (/^update public\.(product_images|kits)\s+set (url|image_url) = rtrim\(current_setting\('[a-z_]+\.project_url'\)/.test(bajo)) {
      if (!bajo.includes(`current_setting('${parametro}')`)) throw new Error('El UPDATE de las URL usa otro parámetro.');
      updates.push(s);
    } else if (sv) {
      if (!TABLAS.includes(sv[1]) || setvals[sv[1]]) throw new Error(`setval inesperado: ${sv[1]}.`);
      setvals[sv[1]] = s;
    } else if (/^select set_config\('[a-z_]+\.project_url'/.test(cabeza)
      || /^(begin|commit)$/.test(cabeza)
      || /^drop (view|table) if exists public\./.test(cabeza)
      || /^create (table|index|view) /.test(cabeza)
      || /^grant select on public\.v_catalogo, public\.v_kits to anon, authenticated$/.test(cabeza)
      || (/^do \$\$/.test(bajo) && bajo.includes('lectura publica') && !bajo.includes('insert') && !bajo.includes('delete'))) {
      // Esquema, vistas y seguridad del profesor: se descartan (los nuestros ya existen).
    } else {
      throw new Error(`Sentencia que no reconozco en el SQL del profesor (no se genera nada):\n${s.slice(0, 200)}`);
    }
  }

  for (const t of TABLAS) {
    if (inserts[t].length === 0) throw new Error(`Faltan los INSERT de ${t}.`);
    if (!setvals[t]) throw new Error(`Falta el setval de ${t}.`);
    if (conteoComentado[t] !== esperado.filas[t]) {
      throw new Error(`El ${esperado.nombre} debería traer ${esperado.filas[t]} filas en ${t} y el archivo dice ` +
        `${conteoComentado[t] ?? '(nada)'}. Revisa que sea el ZIP correcto.`);
    }
  }
  if (updates.length !== 2) throw new Error(`Esperaba 2 UPDATE de URL de fotos y hay ${updates.length}.`);
  return { parametro, esperado, inserts, updates, setvals };
}

const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

/** Script 08: importación. */
export function generarImportacion(sql, { origen = 'catalogo.sql' } = {}) {
  const { parametro, esperado, inserts, updates, setvals } = analizar(sql);
  const tablas7 = lista(TABLAS);
  const regs = `array[${TABLAS.map((t) => `'public.${t}'::regclass`).join(', ')}]`;
  const firma = `
    insert into _cocoa_firma
    select 'politicas', coalesce(string_agg(tablename || ':' || policyname || ':' || permissive || ':' || cmd
                                            || ':' || array_to_string(roles, '+'), ',' order by tablename, policyname), '')
      from pg_policies where schemaname = 'public' and tablename in (${tablas7})
    union all
    select 'llaves', coalesce(string_agg(conrelid::regclass || '.' || conname, ',' order by conrelid::regclass::text, conname), '')
      from pg_constraint
     where contype = 'f'
       and (conrelid = any (${regs}) or confrelid = any (${regs}))
    union all
    select 'disparadores', coalesce(string_agg(tgrelid::regclass || '.' || tgname, ',' order by tgrelid::regclass::text, tgname), '')
      from pg_trigger where not tgisinternal and tgrelid = any (${regs})
    union all
    select 'permisos', coalesce(string_agg(grantee || ':' || table_name || ':' || column_name || ':' || privilege_type, ','
                                           order by grantee, table_name, column_name, privilege_type), '')
      from information_schema.column_privileges
     where table_schema = 'public' and grantee in ('anon', 'authenticated')
       and table_name in (${tablas7}, 'v_catalogo', 'v_kits')
    union all
    select 'rls', coalesce(string_agg(relname || ':' || relrowsecurity, ',' order by relname), '')
      from pg_class where oid = any (${regs})`;

  const partes = [];
  partes.push(`-- =====================================================================
--  08_catalogo_completo.local.sql · Bodega COCOA 2.0 · GENERADO, NO EDITAR NI COMMITEAR
--  Fuente: ${origen} (${esperado.nombre}). Generador: scripts/catalogo-completo/generar.mjs
--
--  Reemplaza SOLO los datos de las 7 tablas del catálogo. NO borra ni recrea tablas,
--  vistas, políticas ni permisos: conserva 02, 04 y 07c tal como están.
--  Antes: pega y ejecuta 08a_limpiar_pruebas.local.sql (si no, este script se detiene).
--  Todo va en una transacción: si una comprobación falla, no cambia nada.
-- =====================================================================
-- ╔══════════════════════════════════════════════════════════════════╗
-- ║  ⚙️  ÚNICO CAMBIO: pega aquí la "Project URL" de TU proyecto        ║
-- ║     (Supabase > Project Settings > API > Project URL)              ║
-- ╚══════════════════════════════════════════════════════════════════╝
select set_config('${parametro}', '${URL_EJEMPLO}', false);

begin;

-- 1. Guardias: nuestra cadena debe estar, la URL puesta y sin datos de prueba.
do $$
declare
  v_url  text := current_setting('${parametro}', true);
  v_hay  text;
begin
  if to_regclass('public.cart_items') is null or to_regclass('public.kit_archive') is null
     or to_regclass('public.v_catalogo') is null or to_regclass('public.v_kits') is null then
    raise exception 'Falta la cadena de COCOA (04_reservas y 07c_kits_admin) o las vistas del catálogo. No se cambió nada.';
  end if;
  if v_url is null or v_url = '${URL_EJEMPLO}' or v_url !~ '^https://' or v_url ~ '/rest/v1' then
    raise exception 'Pon tu Project URL en la línea ⚙️ (https://<ref>.supabase.co, sin /rest/v1). No se cambió nada.';
  end if;
  select string_agg(t, ', ') into v_hay from (
${TABLAS_PRUEBA.map((t) => `    select '${t}' t where exists (select 1 from public.${t})`).join('\n    union all\n')}
  ) x;
  if v_hay is not null then
    raise exception 'Hay datos de prueba que apuntan al catálogo actual (%). Primero ejecuta 08a_limpiar_pruebas.local.sql. No se cambió nada.', v_hay;
  end if;
end $$;

-- 2. Foto de políticas, llaves, disparadores, permisos y RLS, para compararla al final.
create temp table _cocoa_firma (tipo text, valor text) on commit drop;
create temp table _cocoa_firma_antes (tipo text, valor text) on commit drop;
${firma.replace('insert into _cocoa_firma', 'insert into _cocoa_firma_antes')};

-- 3. Borrar los datos actuales (sin TRUNCATE ni CASCADE, en orden seguro).
${ORDEN_BORRADO.map((t) => `delete from public.${t};`).join('\n')}

-- 4. Datos del profesor (INSERT copiados tal cual, con sus ids).`);
  for (const t of TABLAS) partes.push(`-- ${t} (${esperado.filas[t]} filas)\n${inserts[t].map((s) => `${s};`).join('\n')}`);
  partes.push(`-- 5. URL públicas de las fotos (bucket 'catalogo').\n${updates.map((s) => `${s};`).join('\n')}`);
  partes.push(`-- 6. Contadores de identidad tras los ids explícitos.\n${TABLAS.map((t) => `${setvals[t]};`).join('\n')}`);
  partes.push(`-- 7. Comprobaciones: si algo no cuadra, se deshace TODO.
${firma};

do $$
declare
  r       record;
  v_n     bigint;
begin
  for r in select * from (values ${TABLAS.map((t) => `('${t}', ${esperado.filas[t]})`).join(', ')}) e (tabla, filas) loop
    execute format('select count(*) from public.%I', r.tabla) into v_n;
    if v_n <> r.filas then
      raise exception 'La tabla % quedó con % filas y debían ser %. Se deshizo todo.', r.tabla, v_n, r.filas;
    end if;
  end loop;

  for r in select a.tipo, a.valor antes, d.valor despues
             from _cocoa_firma_antes a join _cocoa_firma d using (tipo)
            where a.valor is distinct from d.valor loop
    raise exception 'Cambiaron los/las % del catálogo. Se deshizo todo.', r.tipo;
  end loop;
  if (select count(*) from _cocoa_firma) <> 5 then
    raise exception 'No se pudo comparar la seguridad del catálogo. Se deshizo todo.';
  end if;

  if has_column_privilege('anon', 'public.assets', 'cost_price', 'select')
     or has_column_privilege('anon', 'public.assets', 'serial_number', 'select')
     or has_column_privilege('anon', 'public.assets', 'notes', 'select') then
    raise exception 'anon podría leer costos, series o notas de assets. Vuelve a ejecutar 02_seguridad_catalogo.sql. Se deshizo todo.';
  end if;
  if not has_table_privilege('anon', 'public.v_catalogo', 'select')
     or not has_table_privilege('anon', 'public.v_kits', 'select') then
    raise exception 'anon ya no puede leer v_catalogo o v_kits. Se deshizo todo.';
  end if;

  if (select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns
       where table_schema = 'public' and table_name = 'v_catalogo') is distinct from '${V_CATALOGO}' then
    raise exception 'v_catalogo no tiene las columnas esperadas. Se deshizo todo.';
  end if;
  if (select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns
       where table_schema = 'public' and table_name = 'v_kits') is distinct from '${V_KITS}' then
    raise exception 'v_kits no tiene las columnas esperadas. Se deshizo todo.';
  end if;

  if exists (select 1 from public.product_images where url not like current_setting('${parametro}') || '%')
     or exists (select 1 from public.kits where image_path is not null and image_url not like current_setting('${parametro}') || '%') then
    raise exception 'Hay URL de fotos que no usan tu Project URL. Se deshizo todo.';
  end if;

  raise notice 'Catálogo reemplazado: ${TABLAS.map((t) => `${esperado.filas[t]} ${t}`).join(', ')}.';
end $$;

commit;
`);
  return partes.join('\n\n');
}

/** Script 08a: limpieza de datos de prueba que apuntan al catálogo. No depende del catálogo. */
export function generarLimpieza() {
  const orden = ['stock_reservations', 'asset_reservations', 'request_items', 'requests', 'cart_items', 'carts', 'kit_archive'];
  return `-- =====================================================================
--  08a_limpiar_pruebas.local.sql · Bodega COCOA 2.0 · GENERADO, NO COMMITEAR
--  Generador: scripts/catalogo-completo/generar.mjs
--
--  Borra los datos de PRUEBA que apuntan al catálogo, para poder reemplazarlo con
--  08_catalogo_completo.local.sql. Borra COMPLETAS estas tablas, en este orden:
--    ${orden.join(', ')}.
--  NO toca cuentas (auth.users, profiles), audit_log, email_outbox, calificaciones,
--  sanciones, app_settings ni el catálogo. Una sola transacción.
--  ⚠️ Se pierden TODAS las solicitudes y carritos. Úsalo solo antes de producción.
-- =====================================================================
begin;

do $$
declare
  t    text;
  v_n  bigint;
begin
  if to_regclass('public.kit_archive') is null or to_regclass('public.requests') is null then
    raise exception 'Falta la cadena de COCOA (04_reservas y 07c_kits_admin). No se cambió nada.';
  end if;
  foreach t in array array[${lista(orden)}] loop
    execute format('delete from public.%I', t);
    get diagnostics v_n = row_count;
    raise notice 'Borradas % filas de %.', v_n, t;
  end loop;
  foreach t in array array[${lista(orden)}] loop
    execute format('select count(*) from public.%I', t) into v_n;
    if v_n <> 0 then
      raise exception 'La tabla % no quedó vacía. Se deshizo todo.', t;
    end if;
  end loop;
end $$;

commit;
`;
}

// ---------------------------------------------------------------- línea de comandos
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SALIDA_IMPORTACION = 'supabase/sql/08_catalogo_completo.local.sql';
const SALIDA_LIMPIEZA = 'supabase/sql/08a_limpiar_pruebas.local.sql';

function ignoradoPorGit(rel) {
  try {
    execFileSync('git', ['check-ignore', '-q', rel], { cwd: raiz, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function principal() {
  const entrada = path.resolve(process.argv[2] ?? path.join(raiz, 'datos-profesor/catalogo_completo_estudiantes/catalogo.sql'));
  if (!fs.existsSync(entrada)) {
    console.error(`No encuentro ${entrada}. Descomprime el ZIP del profesor en datos-profesor/.`);
    process.exit(1);
  }
  for (const rel of [SALIDA_IMPORTACION, SALIDA_LIMPIEZA]) {
    if (!ignoradoPorGit(rel)) {
      console.error(`${rel} no está ignorado por git: no escribo datos que podrían subirse.`);
      process.exit(1);
    }
  }
  const sql = fs.readFileSync(entrada, 'utf8');
  let importacion;
  try {
    importacion = generarImportacion(sql, { origen: path.basename(entrada) });
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  fs.writeFileSync(path.join(raiz, SALIDA_LIMPIEZA), generarLimpieza());
  fs.writeFileSync(path.join(raiz, SALIDA_IMPORTACION), importacion);
  const { esperado } = analizar(sql);
  console.log(`Listo (${esperado.nombre}):\n  ${SALIDA_LIMPIEZA}\n  ${SALIDA_IMPORTACION}`);
  console.log('Pon tu Project URL en la línea ⚙️ del 08 antes de pegarlo.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal();
