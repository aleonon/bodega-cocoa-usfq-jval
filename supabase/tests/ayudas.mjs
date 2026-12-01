// Utilidades para las pruebas de SQL con PGlite (Postgres en Node, sin Docker).
// PGlite NO es Supabase: aquí se SIMULA lo mínimo de Supabase que usan nuestros scripts:
//   - roles anon, authenticated y supabase_auth_admin, sin GRANT automáticos a tablas
//     (el valor por defecto nuevo de Supabase, 2026);
//   - esquema auth con la tabla auth.users (solo las columnas que usamos) y auth.uid(),
//     que lee el claim `sub` como lo hace Supabase (request.jwt.claims).
// Lo que no se puede comprobar aquí (Auth real, el hook llamado por GoTrue, correo,
// concurrencia) se dice en el reporte.
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
export const raiz = path.resolve(aqui, '..', '..');
export const leer = (rel) => fs.readFileSync(path.join(raiz, rel), 'utf8');
export const RUTA_CATALOGO = path.join(raiz, 'data-private', 'catalogo_demo.sql');

const SIMULACION_SUPABASE = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role supabase_auth_admin nologin noinherit;
  -- supabase_auth_admin NO recibe aquí USAGE en public: lo concede 03_cuentas.sql.
  -- (Ojo: PGlite deja USAGE de public a PUBLIC, así que esto no prueba su ausencia.)
  grant usage on schema public to anon, authenticated;

  create schema auth;
  create table auth.users (
    id                  uuid primary key default gen_random_uuid(),
    email               text,
    email_confirmed_at  timestamptz,
    encrypted_password  text,
    raw_user_meta_data  jsonb not null default '{}'::jsonb,
    raw_app_meta_data   jsonb not null default '{}'::jsonb,
    created_at          timestamptz not null default now(),
    updated_at          timestamptz
  );
  -- Igual que en Supabase: el sub sale de request.jwt.claim.sub o de request.jwt.claims.
  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    )::uuid
  $$;
  grant usage on schema auth to anon, authenticated, supabase_auth_admin;
  grant execute on function auth.uid() to anon, authenticated, supabase_auth_admin;
  grant all on table auth.users to supabase_auth_admin;
  create extension if not exists btree_gist;
`;

export async function nuevaBase() {
  const db = new PGlite({ extensions: { btree_gist } });
  await db.exec(SIMULACION_SUPABASE);
  return db;
}

// Ejecuta `fn` con un rol y, opcionalmente, un usuario (claims) y vuelve a postgres.
export async function como(db, rol, uid, fn) {
  const claims = uid ? JSON.stringify({ sub: uid, role: rol }) : '';
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims]);
  await db.exec(`set role ${rol}`);
  try { return await fn(); }
  finally {
    await db.exec('reset role');
    await db.query(`select set_config('request.jwt.claims', '', false)`);
  }
}

// Devuelve el mensaje de error de una consulta que debe fallar; lanza si no falla.
export async function debeFallar(promesa) {
  try { await promesa; } catch (e) { return e.message; }
  throw new Error('La consulta debía fallar y no falló');
}
