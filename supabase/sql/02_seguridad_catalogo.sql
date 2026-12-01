-- =====================================================================
--  02_seguridad_catalogo.sql · Bodega COCOA 2.0 · CA-2.3
--  Se ejecuta DESPUÉS del catálogo del profesor (catalogo_demo.sql), en
--  Supabase > SQL Editor. Es idempotente: se puede volver a ejecutar.
--
--  Problema: el catálogo del profesor deja leer a la clave pública todas las
--  columnas, incluidos costos y números de serie de `assets`. Además, desde
--  2026 Supabase ya no concede permisos automáticos a las tablas nuevas de
--  `public`, así que sin GRANT explícitos el catálogo falla con
--  «permission denied».
--
--  Qué hace:
--   1. Quita TODO privilegio de anon y authenticated sobre las 7 tablas y las
--      2 vistas del catálogo (solo esas: no toca las tablas de 03_cuentas).
--   2. Concede SELECT explícito:
--        - categories, products, product_images, kit_items: todas las columnas.
--        - kits: todas MENOS `discount_pct` y `legacy_carts_count`.
--        - stock_items: todas MENOS `notes` (notas internas; decisión del 30 nov).
--        - assets: SOLO id, product_id y status.
--   3. Vuelve a conceder SELECT sobre v_catalogo y v_kits.
--  Las políticas RLS «lectura publica» del profesor se mantienen tal cual.
--
--  ⚠️ Si se vuelve a ejecutar catalogo_demo.sql (borra y recrea las tablas),
--     hay que volver a ejecutar este script.
-- =====================================================================

begin;

-- 1. Sin privilegios previos (también revoca los privilegios por columna).
revoke all on table
  public.categories, public.products, public.assets, public.stock_items,
  public.product_images, public.kits, public.kit_items,
  public.v_catalogo, public.v_kits
from anon, authenticated;

-- 2. Lectura completa de las tablas sin datos sensibles.
grant select on table
  public.categories, public.products, public.product_images,
  public.kit_items
to anon, authenticated;

-- Kits: todo menos discount_pct (dato comercial) y legacy_carts_count
-- (histórico interno). v_kits no usa ninguna de las dos.
grant select (id, legacy_id, legacy_web_id, name, slug, description, total_count,
              available_count, image_path, image_url, published_on_web, created_at)
  on table public.kits to anon, authenticated;

-- Lotes por cantidad: todo menos las notas internas.
grant select (id, legacy_id, product_id, name, quantity, published_on_web, created_at)
  on table public.stock_items to anon, authenticated;

-- Unidades con serie: nada de cost_price, serial_number, purchased_on,
-- daily_rate, notes ni el resto de columnas internas.
grant select (id, product_id, status) on table public.assets to anon, authenticated;

-- 3. Vistas del profesor (security_invoker: leen con los permisos de arriba).
grant select on table public.v_catalogo, public.v_kits to anon, authenticated;

-- 4. Las políticas «lectura publica» siguen activas: no se tocan.
--    Comprobación rápida (debe devolver 7 filas):
--    select tablename from pg_policies
--     where schemaname = 'public' and policyname = 'lectura publica';

commit;
