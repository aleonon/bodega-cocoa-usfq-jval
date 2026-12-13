-- =====================================================================
--  07c_kits_admin.sql · Bodega COCOA 2.0 · CA-11.1 a CA-11.4 (spec 02)
--  Se ejecuta DESPUÉS de 07b_calificaciones.sql (necesita 03 y 04). Idempotente.
--
--  El administrador crea y edita kits (nombre, descripción y equipos × cantidad) y los
--  archiva o restaura. No cambia el SQL del profesor ni sus columnas: escribe filas en
--  sus tablas kits y kit_items (el catálogo las lee por v_kits) y guarda el archivado
--  en una tabla aparte.
--
--  Contenido:
--   1. public.kit_archive: qué kits están archivados.
--   2. Política RESTRICTIVA de lectura en kits: un kit archivado no se ve (v_kits es
--      security_invoker, así que lo oculta sola). Los GRANT por columna de 02 (CA-2.3)
--      no cambian.
--   3. Trigger en cart_items: un kit archivado no se puede agregar al carrito (las
--      funciones de 04 no se tocan). Archivar también lo quita de los carritos.
--   4. RPC del administrador: admin_listar_kits, admin_guardar_kit, admin_archivar_kit.
--
--  CA-11.3: las solicitudes ya enviadas guardan el kit EXPANDIDO en request_items
--  (submit_request, 04), así que editar o archivar un kit no las cambia.
--
--  Los ids nuevos se calculan como max(id) + 1 con la tabla bloqueada, y después se
--  adelanta la identidad (setval) para que un insert futuro sin id no choque.
--
--  Editar un kit reemplaza sus filas de kit_items: las nuevas llevan source = 'admin' y
--  asset_id vacío. Las filas anteriores completas quedan en audit_log (details.antes).
--  kits.total_count y kits.available_count (campos de tienda del profesor) no se recalculan.
-- =====================================================================

begin;

do $$
begin
  if to_regprocedure('private.caracteres_visibles(text)') is null then
    raise exception 'Falta 03_cuentas.sql (versión con private.caracteres_visibles): ejecútalo antes que este script.';
  end if;
  if to_regclass('public.cart_items') is null then
    raise exception 'Falta 04_reservas.sql: ejecútalo antes que este script.';
  end if;
  if to_regclass('public.kits') is null or to_regclass('public.kit_items') is null then
    raise exception 'Falta el catálogo del profesor (kits y kit_items).';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Archivado
-- ---------------------------------------------------------------------
create table if not exists public.kit_archive (
  kit_id       bigint primary key references public.kits (id) on delete cascade,
  archived_at  timestamptz not null default now(),
  archived_by  uuid references public.profiles (id) on delete set null
);
alter table public.kit_archive enable row level security;
revoke all on table public.kit_archive from public, anon, authenticated;
-- Solo kit_id, para que la política de kits pueda consultarla con el rol de quien lee.
-- Saber qué kit está archivado no es un dato sensible; quién y cuándo, no se expone.
grant select (kit_id) on table public.kit_archive to anon, authenticated;
drop policy if exists "lectura del archivado" on public.kit_archive;
create policy "lectura del archivado" on public.kit_archive
  for select to anon, authenticated using (true);

-- ---------------------------------------------------------------------
-- 2. Un kit archivado no se ve en el catálogo (CA-11.2)
-- ---------------------------------------------------------------------
-- RESTRICTIVA: se combina con AND con la «lectura publica» del profesor.
drop policy if exists "kits: ocultar archivados" on public.kits;
create policy "kits: ocultar archivados" on public.kits
  as restrictive for select to anon, authenticated
  using (not exists (select 1 from public.kit_archive a where a.kit_id = kits.id));

-- ---------------------------------------------------------------------
-- 3. Un kit archivado no se puede pedir (CA-11.2)
-- ---------------------------------------------------------------------
-- SECURITY DEFINER sin validar rol a propósito: es un trigger (no se llama por RPC) y
-- necesita FOR SHARE sobre kits, que el rol del estudiante no tiene.
-- El FOR SHARE se pone en fila con el FOR UPDATE de admin_archivar_kit: si alguien
-- archiva a la vez, esto espera y luego ve el archivado; si esto va primero, archivar
-- espera y su DELETE ve la fila nueva del carrito. Así un kit archivado nunca se queda
-- en un carrito.
create or replace function private.rechazar_kit_archivado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kit_id is null then
    return new;
  end if;
  perform 1 from public.kits k where k.id = new.kit_id for share;
  if exists (select 1 from public.kit_archive a where a.kit_id = new.kit_id) then
    raise exception 'Este kit ya no está disponible.' using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace trigger cocoa_kit_archivado
  before insert or update of kit_id, quantity on public.cart_items
  for each row execute function private.rechazar_kit_archivado();

-- ---------------------------------------------------------------------
-- 4. RPC del administrador
-- ---------------------------------------------------------------------

-- Todos los kits (también los archivados), con sus equipos sumados por producto.
-- Sin campos de tienda (discount_pct, legacy_carts_count, available_count).
create or replace function public.admin_listar_kits()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Necesitas iniciar sesión.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = auth.uid()
                   and p.user_type = 'administrador' and p.status = 'habilitado') then
    raise exception 'Solo un administrador de COCOA puede hacer esto.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', k.id, 'nombre', k.name, 'slug', k.slug, 'descripcion', k.description,
             'image_url', k.image_url,
             'archivado', a.kit_id is not null, 'archivado_el', a.archived_at,
             'componentes', coalesce((
               select jsonb_agg(jsonb_build_object('product_id', c.product_id, 'producto', c.nombre,
                                                   'cantidad', c.cantidad) order by c.nombre)
                 from (select ki.product_id, pr.name as nombre, sum(ki.quantity)::int as cantidad
                         from public.kit_items ki
                         join public.products pr on pr.id = ki.product_id
                        where ki.kit_id = k.id
                        group by ki.product_id, pr.name) c), '[]'::jsonb))
           order by a.kit_id is not null, k.name, k.id)
      from public.kits k
      left join public.kit_archive a on a.kit_id = k.id), '[]'::jsonb);
end;
$$;

-- Crea (p_id null) o actualiza un kit con su lista de equipos, todo en una transacción.
-- p_componentes: [{"product_id": 13, "quantity": 2}, …]. Devuelve {"id", "slug"}.
create or replace function public.admin_guardar_kit(
  p_id bigint, p_nombre text, p_descripcion text, p_componentes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor   uuid := auth.uid();
  v_nombre  text := btrim(coalesce(p_nombre, ''), E' \t\r\n');
  v_desc    text := nullif(btrim(coalesce(p_descripcion, ''), E' \t\r\n'), '');
  v_elem    jsonb;
  v_lista   jsonb := '[]'::jsonb;
  v_id      bigint := p_id;
  v_slug    text;
  v_base    text;
  v_n       integer := 1;
  v_max     bigint;
  v_antes   jsonb;
begin
  if v_actor is null then
    raise exception 'Necesitas iniciar sesión.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_actor
                   and p.user_type = 'administrador' and p.status = 'habilitado') then
    raise exception 'Solo un administrador de COCOA puede hacer esto.' using errcode = '42501';
  end if;

  -- Datos del kit (CA-8.6: el nombre debe tener caracteres visibles).
  if private.caracteres_visibles(v_nombre) < 1 then
    raise exception 'Escribe el nombre del kit.' using errcode = '22023';
  end if;
  if char_length(v_nombre) > 120 then
    raise exception 'El nombre no puede pasar de 120 caracteres.' using errcode = '22023';
  end if;
  if v_desc is not null and private.caracteres_visibles(v_desc) = 0 then
    v_desc := null;  -- solo espacios o tabuladores: sin descripción
  end if;
  if v_desc is not null and char_length(v_desc) > 2000 then
    raise exception 'La descripción no puede pasar de 2000 caracteres.' using errcode = '22023';
  end if;

  -- Equipos: lista no vacía de {product_id, quantity} con cantidades enteras de 1 a 99.
  if p_componentes is null or jsonb_typeof(p_componentes) <> 'array' or jsonb_array_length(p_componentes) = 0 then
    raise exception 'Agrega al menos un equipo al kit.' using errcode = '22023';
  end if;
  for v_elem in select e from jsonb_array_elements(p_componentes) e loop
    if jsonb_typeof(v_elem) <> 'object'
       or jsonb_typeof(v_elem -> 'product_id') is distinct from 'number'
       or (v_elem ->> 'product_id') !~ '^[0-9]{1,18}$' then
      raise exception 'Hay un equipo que no es válido.' using errcode = '22023';
    end if;
    if jsonb_typeof(v_elem -> 'quantity') is distinct from 'number'
       or (case when (v_elem ->> 'quantity') ~ '^[0-9]{1,2}$'
                then (v_elem ->> 'quantity')::int not between 1 and 99
                else true end) then
      raise exception 'La cantidad de cada equipo debe ser un número entero de 1 a 99.' using errcode = '22023';
    end if;
  end loop;
  -- Suma los productos repetidos.
  select coalesce(jsonb_agg(jsonb_build_object('product_id', x.product_id, 'quantity', x.cantidad)
                            order by x.product_id), '[]'::jsonb)
    into v_lista
    from (select (e ->> 'product_id')::bigint as product_id, sum((e ->> 'quantity')::int) as cantidad
            from jsonb_array_elements(p_componentes) e group by 1) x;
  if exists (select 1 from jsonb_array_elements(v_lista) e where (e ->> 'quantity')::int > 99) then
    raise exception 'La cantidad de cada equipo debe ser un número entero de 1 a 99.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_lista) e
              where not exists (select 1 from public.products pr where pr.id = (e ->> 'product_id')::bigint)) then
    raise exception 'Uno de los equipos ya no existe en el catálogo.' using errcode = 'P0002';
  end if;

  -- Dos guardados a la vez se ponen en fila (y los ids max + 1 no chocan).
  lock table public.kits, public.kit_items in share row exclusive mode;

  if v_id is null then
    -- Slug único: minúsculas, sin tildes, guiones. Si choca: -2, -3…
    v_base := left(btrim(regexp_replace(
                translate(lower(v_nombre), 'áàäâéèëêíìïîóòöôúùüûñç', 'aaaaeeeeiiiioooouuuunc'),
                '[^a-z0-9]+', '-', 'g'), '-'), 60);
    v_base := btrim(v_base, '-');  -- el corte a 60 puede dejar un guion al final
    if v_base = '' then v_base := 'kit'; end if;
    v_slug := v_base;
    while exists (select 1 from public.kits k where k.slug = v_slug) loop
      v_n := v_n + 1;
      v_slug := v_base || '-' || v_n;
    end loop;
    select coalesce(max(k.id), 0) + 1 into v_id from public.kits k;
    insert into public.kits (id, name, slug, description)
    values (v_id, v_nombre, v_slug, v_desc);
  else
    select jsonb_build_object('nombre', k.name, 'descripcion', k.description, 'componentes', coalesce((
             select jsonb_agg(jsonb_build_object('id', ki.id, 'product_id', ki.product_id, 'asset_id', ki.asset_id,
                                                 'quantity', ki.quantity, 'source', ki.source) order by ki.id)
               from public.kit_items ki where ki.kit_id = k.id), '[]'::jsonb)), k.slug
      into v_antes, v_slug
      from public.kits k where k.id = v_id for update;
    if not found then
      raise exception 'No encontramos ese kit.' using errcode = 'P0002';
    end if;
    update public.kits set name = v_nombre, description = v_desc where id = v_id;
    delete from public.kit_items ki where ki.kit_id = v_id;
  end if;

  select coalesce(max(ki.id), 0) into v_max from public.kit_items ki;
  insert into public.kit_items (id, kit_id, product_id, quantity, source)
  select v_max + row_number() over (order by (e ->> 'product_id')::bigint),
         v_id, (e ->> 'product_id')::bigint, (e ->> 'quantity')::int, 'admin'
    from jsonb_array_elements(v_lista) e;

  -- Adelanta las identidades para que un insert futuro sin id no choque.
  perform setval(pg_get_serial_sequence('public.kits', 'id'), (select max(k.id) from public.kits k));
  perform setval(pg_get_serial_sequence('public.kit_items', 'id'), (select max(ki.id) from public.kit_items ki));

  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (v_actor, case when p_id is null then 'kit_created' else 'kit_updated' end, 'kits', v_id::text,
          jsonb_build_object('nombre', v_nombre, 'componentes', v_lista, 'antes', v_antes));

  return jsonb_build_object('id', v_id, 'slug', v_slug);
end;
$$;

-- Archiva (p_archivar = true) o restaura un kit. Archivar lo quita de los carritos.
create or replace function public.admin_archivar_kit(p_id bigint, p_archivar boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor     uuid := auth.uid();
  v_carritos  integer := 0;
begin
  if v_actor is null then
    raise exception 'Necesitas iniciar sesión.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_actor
                   and p.user_type = 'administrador' and p.status = 'habilitado') then
    raise exception 'Solo un administrador de COCOA puede hacer esto.' using errcode = '42501';
  end if;
  if p_archivar is null then
    raise exception 'Indica si quieres archivar o restaurar el kit.' using errcode = '22023';
  end if;
  perform 1 from public.kits k where k.id = p_id for update;
  if not found then
    raise exception 'No encontramos ese kit.' using errcode = 'P0002';
  end if;

  if p_archivar then
    insert into public.kit_archive (kit_id, archived_by) values (p_id, v_actor)
    on conflict (kit_id) do nothing;
    if not found then
      raise exception 'Ese kit ya estaba archivado.' using errcode = '22023';
    end if;
    -- El carrito no reserva: se quita el kit de los carritos que lo tenían.
    delete from public.cart_items ci where ci.kit_id = p_id;
    get diagnostics v_carritos = row_count;
  else
    delete from public.kit_archive a where a.kit_id = p_id;
    if not found then
      raise exception 'Ese kit no estaba archivado.' using errcode = '22023';
    end if;
  end if;

  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (v_actor, case when p_archivar then 'kit_archived' else 'kit_restored' end, 'kits', p_id::text,
          case when p_archivar then jsonb_build_object('quitado_de_carritos', v_carritos) else '{}'::jsonb end);
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Permisos de ejecución
-- ---------------------------------------------------------------------
revoke all on function private.rechazar_kit_archivado() from public, anon, authenticated;
revoke all on function
  public.admin_listar_kits(),
  public.admin_guardar_kit(bigint, text, text, jsonb),
  public.admin_archivar_kit(bigint, boolean)
from public, anon;
grant execute on function
  public.admin_listar_kits(),
  public.admin_guardar_kit(bigint, text, text, jsonb),
  public.admin_archivar_kit(bigint, boolean)
to authenticated;

commit;
