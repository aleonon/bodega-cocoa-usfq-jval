-- =====================================================================
--  04_reservas.sql · Bodega COCOA 2.0 · CA-3.1 a CA-3.9 y CA-4.1 a CA-4.7
--  Se ejecuta DESPUÉS de 03_cuentas.sql, en Supabase > SQL Editor.
--  Orden completo: catalogo_demo.sql → 02 → 03 → 04.
--  Idempotente y sin perder datos: `create ... if not exists`,
--  `create or replace`, políticas que se recrean. No borra filas.
--  Si se vuelve a ejecutar catalogo_demo.sql (borra y recrea sus tablas con
--  CASCADE), se pierden las llaves foráneas hacia el catálogo y las vistas
--  admin_requests y my_requests: vuelve a ejecutar 02 y este script, que las
--  recrea (secciones 3 y 9). Hasta entonces /admin no tiene su vista.
--
--  Contenido:
--   1. Comprobaciones previas y btree_gist.
--   2. Tablas: app_settings, carts, cart_items, requests, request_items,
--      asset_reservations, stock_reservations.
--   3. Llaves foráneas hacia el catálogo del profesor (se recrean si faltan).
--   4. Nuevos tipos de aviso en email_outbox.
--   5. Funciones privadas (validación de ventana, disponibilidad, vencimiento,
--      asignación de unidades compartida con 06_editar_solicitud.sql).
--   6. RPC del carrito: get_cart, add_to_cart, remove_from_cart, set_cart_window.
--   7. RPC de disponibilidad y envío: get_availability, expire_requests, submit_request.
--   8. RPC del administrador: approve_request, reject_request (la edición está
--      en 06_editar_solicitud.sql; la entrega y la devolución, en 06b_entrega.sql).
--   9. Vistas admin_requests y my_requests (con las columnas de entrega y
--      devolución al final).
--  10. RLS, GRANT y triggers de segunda barrera.
--
--  Reglas clave:
--   - El carrito NO reserva. Enviar la solicitud retiene unidades concretas.
--   - Unidades con serie: EXCLUDE (asset_id =, during &&) WHERE (active).
--   - Lotes: SELECT … FOR UPDATE del lote + suma de reservas activas solapadas.
--   - Rangos [inicio, fin): dos ventanas contiguas NO chocan.
--   - Nada de esto se modifica desde el cliente salvo con estas funciones.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.products') is null or to_regclass('public.assets') is null
     or to_regclass('public.stock_items') is null or to_regclass('public.kit_items') is null then
    raise exception 'Falta el catálogo del profesor: ejecuta antes catalogo_demo.sql y 02_seguridad_catalogo.sql.';
  end if;
  if to_regclass('public.profiles') is null or to_regprocedure('private.is_admin()') is null then
    raise exception 'Falta 03_cuentas.sql: ejecútalo antes que este script.';
  end if;
end $$;

-- En Supabase las extensiones viven en el esquema `extensions`.
-- Si btree_gist ya existe (en cualquier esquema), no hace nada.
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------------
-- 2. Tablas
-- ---------------------------------------------------------------------

-- Parámetros de negocio. value = 'null' significa «regla desactivada».
-- Las filas con descripción «SUPUESTO» NO las definió el PRD §4.3 ni §4.4.
create table if not exists public.app_settings (
  key          text primary key check (key ~ '^[a-z_]+$'),
  value        jsonb not null default 'null'::jsonb,
  description  text not null
);

insert into public.app_settings (key, value, description) values
  ('cart_minutes',        '60'::jsonb,
     'PRD §4.3 r13: el carrito vive como máximo 60 minutos desde que se crea.'),
  ('slot_minutes',        '30'::jsonb,
     'PRD §4.3 r14: inicio y fin se eligen en intervalos de 30 minutos.'),
  ('timezone',            '"America/Guayaquil"'::jsonb,
     'Zona horaria en la que se interpretan los horarios (UTC−5, sin horario de verano).'),
  ('pickup_first_time',   '"08:30"'::jsonb,
     'PRD §4.3 r15: primer inicio de retiro, hora de Ecuador.'),
  ('pickup_last_time',    '"17:00"'::jsonb,
     'PRD §4.3 r15: último inicio de retiro seleccionable (distinción 17:00/17:20 = supuesto del equipo E23-05).'),
  ('min_advance_minutes', '0'::jsonb,
     'PRD §4.3 r18: sin antelación mínima; solo se exige que el inicio sea futuro.'),
  ('pickup_weekdays',     'null'::jsonb,
     'SUPUESTO (desactivado): el PRD habla de «días hábiles habilitados» sin decir cuáles. Para activarlo: arreglo ISO, p. ej. [1,2,3,4,5] (lunes a viernes).'),
  ('blocked_dates',       'null'::jsonb,
     'SUPUESTO (desactivado): no hay calendario de feriados ni días bloqueados (PRD r16, S20). Para activarlo: arreglo de fechas, p. ej. ["2026-12-25"].'),
  ('return_first_time',   'null'::jsonb,
     'SUPUESTO (desactivado): el PRD r15–r16 dice que la devolución NO asume el horario de retiro y no define otro. Formato "HH:MM".'),
  ('return_last_time',    'null'::jsonb,
     'SUPUESTO (desactivado): ver return_first_time. Formato "HH:MM".'),
  ('max_duration_days',   'null'::jsonb,
     'SUPUESTO (desactivado): el PRD r19 dice «hasta un semestre» sin cifra exacta. Número entero de días.')
on conflict (key) do nothing;

-- Carrito: uno por persona. No reserva nada.
create table if not exists public.carts (
  id          bigint generated always as identity primary key,
  user_id     uuid not null unique references public.profiles (id) on delete cascade,
  start_at    timestamptz,
  end_at      timestamptz,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  constraint carts_ventana check (
    (start_at is null and end_at is null)
    or (start_at is not null and end_at is not null and end_at > start_at)),
  constraint carts_vence_despues check (expires_at > created_at)
);

-- Ítems del carrito: un producto O un kit (exactamente uno).
create table if not exists public.cart_items (
  id          bigint generated always as identity primary key,
  cart_id     bigint not null references public.carts (id) on delete cascade,
  product_id  bigint,   -- FK al catálogo en la sección 3
  kit_id      bigint,   -- FK al catálogo en la sección 3
  quantity    integer not null check (quantity > 0),
  constraint cart_items_un_item check (num_nonnulls(product_id, kit_id) = 1)
);
create unique index if not exists cart_items_producto_unico
  on public.cart_items (cart_id, product_id) where product_id is not null;
create unique index if not exists cart_items_kit_unico
  on public.cart_items (cart_id, kit_id) where kit_id is not null;

-- Solicitudes. Solo las funciones cambian su estado.
create table if not exists public.requests (
  id                bigint generated always as identity primary key,
  user_id           uuid not null references public.profiles (id) on delete restrict,
  status            text not null default 'pendiente'
                    check (status in ('pendiente', 'aprobada', 'en_prestamo', 'devuelta',
                                      'rechazada', 'cancelada', 'vencida')),
  start_at          timestamptz not null,
  end_at            timestamptz not null,
  purpose           text check (purpose is null or char_length(purpose) <= 500),
  rejection_reason  text check (rejection_reason is null
                                or char_length(btrim(rejection_reason)) between 5 and 500),
  created_at        timestamptz not null default now(),
  resolved_by       uuid references public.profiles (id) on delete set null,
  resolved_at       timestamptz,
  constraint requests_fin_despues check (end_at > start_at)
);
-- Entrega y devolución (CA-10.2, CA-10.4): las llenan SOLO deliver_request y
-- return_request (06b_entrega.sql). Se agregan aquí porque las vistas de la
-- sección 9 las exponen. Sin CHECK que las ate al estado: filas anteriores o
-- cambiadas a mano desde el SQL Editor podrían no cumplirlo.
alter table public.requests add column if not exists delivered_by uuid
  references public.profiles (id) on delete set null;
alter table public.requests add column if not exists delivered_at timestamptz;
alter table public.requests add column if not exists returned_by uuid
  references public.profiles (id) on delete set null;
alter table public.requests add column if not exists returned_at timestamptz;
create index if not exists requests_user_idx on public.requests (user_id);
create index if not exists requests_pendientes_idx on public.requests (start_at)
  where status = 'pendiente';

-- Ítems de la solicitud: ya expandidos (un kit se guarda como sus componentes).
create table if not exists public.request_items (
  id          bigint generated always as identity primary key,
  request_id  bigint not null references public.requests (id) on delete cascade,
  product_id  bigint not null,   -- FK al catálogo en la sección 3
  quantity    integer not null check (quantity > 0),
  constraint request_items_unico unique (request_id, product_id)
);

-- Reserva de unidades con serie. La restricción EXCLUDE impide que una misma
-- unidad tenga dos reservas activas que se solapen. Rangos [inicio, fin).
create table if not exists public.asset_reservations (
  id          bigint generated always as identity primary key,
  request_id  bigint not null references public.requests (id) on delete cascade,
  asset_id    bigint not null,   -- FK al catálogo en la sección 3
  during      tstzrange not null
              check (not isempty(during) and lower_inc(during) and not upper_inc(during)
                     and not lower_inf(during) and not upper_inf(during)),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  constraint asset_reservations_unica unique (request_id, asset_id),
  constraint asset_reservations_sin_solape
    exclude using gist (asset_id with =, during with &&) where (active)
);

-- Reserva de lotes por cantidad. La suma de reservas activas solapadas de un
-- lote no puede pasar de stock_items.quantity (lo garantiza submit_request
-- con un bloqueo de fila sobre el lote).
create table if not exists public.stock_reservations (
  id             bigint generated always as identity primary key,
  request_id     bigint not null references public.requests (id) on delete cascade,
  stock_item_id  bigint not null,   -- FK al catálogo en la sección 3
  quantity       integer not null check (quantity > 0),
  during         tstzrange not null
                 check (not isempty(during) and lower_inc(during) and not upper_inc(during)
                        and not lower_inf(during) and not upper_inf(during)),
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  constraint stock_reservations_unica unique (request_id, stock_item_id)
);
create index if not exists stock_reservations_activas_idx
  on public.stock_reservations using gist (stock_item_id, during) where (active);

-- ---------------------------------------------------------------------
-- 3. Llaves foráneas hacia el catálogo (se recrean si se perdieron)
--    Se crean NOT VALID y luego se validan: si hay filas huérfanas (por
--    ejemplo, tras reimportar un catálogo distinto) el script no se detiene,
--    deja la llave para las filas nuevas y avisa con un WARNING.
-- ---------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('cart_items',         'cart_items_product_id_fkey',            'product_id',    'products',    'cascade'),
      ('cart_items',         'cart_items_kit_id_fkey',                'kit_id',        'kits',        'cascade'),
      ('request_items',      'request_items_product_id_fkey',         'product_id',    'products',    'restrict'),
      ('asset_reservations', 'asset_reservations_asset_id_fkey',      'asset_id',      'assets',      'restrict'),
      ('stock_reservations', 'stock_reservations_stock_item_id_fkey', 'stock_item_id', 'stock_items', 'restrict')
    ) as t (tabla, nombre, columna, destino, al_borrar)
  loop
    if not exists (select 1 from pg_constraint c
                    where c.conname = r.nombre
                      and c.conrelid = format('public.%I', r.tabla)::regclass) then
      execute format(
        'alter table public.%I add constraint %I foreign key (%I) references public.%I (id) on delete %s not valid',
        r.tabla, r.nombre, r.columna, r.destino, r.al_borrar);
      begin
        execute format('alter table public.%I validate constraint %I', r.tabla, r.nombre);
      exception when foreign_key_violation then
        raise warning 'La llave % de % quedó sin validar: hay filas que apuntan a % inexistentes.',
          r.nombre, r.tabla, r.destino;
      end;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 4. Nuevos tipos de aviso en email_outbox (tabla del 03)
-- ---------------------------------------------------------------------
alter table public.email_outbox drop constraint if exists email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check
  check (kind in ('account_pending', 'account_approved', 'account_rejected', 'account_disabled',
                  'request_submitted', 'request_approved', 'request_rejected',
                  'request_edited',      -- lo usa 06_editar_solicitud.sql
                  'request_delivered')); -- lo usa 06b_entrega.sql

-- ---------------------------------------------------------------------
-- 5. Funciones privadas (no se exponen a la Data API)
-- ---------------------------------------------------------------------

-- Valor de un parámetro de app_settings ('null'::jsonb si no existe).
create or replace function private.setting(p_key text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce((select s.value from public.app_settings s where s.key = p_key), 'null'::jsonb);
$$;

-- Exige una sesión con cuenta habilitada. Devuelve el uid.
create or replace function private.exigir_habilitado()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_estado text;
begin
  if v_uid is null then
    raise exception 'Necesitas iniciar sesión.' using errcode = '42501';
  end if;
  select p.status into v_estado from public.profiles p where p.id = v_uid;
  if v_estado = 'habilitado' then
    return v_uid;
  elsif v_estado = 'pendiente' then
    raise exception 'Tu cuenta está en revisión; podrás solicitar cuando COCOA la habilite.'
      using errcode = '42501';
  elsif v_estado = 'sin_verificar' then
    raise exception 'Verifica tu correo para continuar.' using errcode = '42501';
  else
    raise exception 'Tu cuenta no está habilitada para solicitar equipos.' using errcode = '42501';
  end if;
end;
$$;

-- Exige una sesión de administrador habilitado. Devuelve el uid.
create or replace function private.exigir_admin()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Necesitas iniciar sesión.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p
                  where p.id = v_uid and p.user_type = 'administrador' and p.status = 'habilitado') then
    raise exception 'Solo un administrador de COCOA puede hacer esto.' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

-- Reglas de la ventana de retiro y devolución (CA-3.3, PRD §4.3).
-- Las reglas con valor 'null' en app_settings están desactivadas (SUPUESTO).
create or replace function private.validar_ventana(p_start timestamptz, p_end timestamptz)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_tz        text := coalesce(private.setting('timezone') #>> '{}', 'America/Guayaquil');
  v_slot      integer := (private.setting('slot_minutes') #>> '{}')::integer;
  v_antes     integer := coalesce((private.setting('min_advance_minutes') #>> '{}')::integer, 0);
  v_ret_ini   time := (private.setting('pickup_first_time') #>> '{}')::time;
  v_ret_fin   time := (private.setting('pickup_last_time') #>> '{}')::time;
  v_dev_ini   time := (private.setting('return_first_time') #>> '{}')::time;
  v_dev_fin   time := (private.setting('return_last_time') #>> '{}')::time;
  v_dias      jsonb := private.setting('pickup_weekdays');
  v_bloq      jsonb := private.setting('blocked_dates');
  v_max_dias  integer := (private.setting('max_duration_days') #>> '{}')::integer;
  v_ini       timestamp;
  v_fin       timestamp;
begin
  if p_start is null or p_end is null then
    raise exception 'Elige la fecha y hora de inicio y de fin.' using errcode = '22023';
  end if;
  if p_end <= p_start then
    raise exception 'La fecha de fin debe ser posterior a la de inicio.' using errcode = '22023';
  end if;
  if p_start <= now() + make_interval(mins => v_antes) then
    raise exception 'El inicio debe ser en el futuro.' using errcode = '22023';
  end if;

  v_ini := p_start at time zone v_tz;
  v_fin := p_end at time zone v_tz;

  if v_slot is not null and (
       mod(extract(epoch from v_ini), v_slot * 60) <> 0
    or mod(extract(epoch from v_fin), v_slot * 60) <> 0) then
    raise exception 'Elige horas en intervalos de % minutos (por ejemplo, 10:00 o 10:30).', v_slot
      using errcode = '22023';
  end if;

  if v_ret_ini is not null and v_ret_fin is not null
     and (v_ini::time < v_ret_ini or v_ini::time > v_ret_fin) then
    raise exception 'Los retiros son de % a % (hora de Ecuador).',
      to_char(v_ret_ini, 'HH24:MI'), to_char(v_ret_fin, 'HH24:MI') using errcode = '22023';
  end if;

  -- SUPUESTO (desactivado por defecto): días de la semana con retiro.
  if jsonb_typeof(v_dias) = 'array'
     and not (v_dias @> to_jsonb(extract(isodow from v_ini)::integer)) then
    raise exception 'COCOA no atiende retiros ese día.' using errcode = '22023';
  end if;

  -- SUPUESTO (desactivado por defecto): feriados y días bloqueados.
  if jsonb_typeof(v_bloq) = 'array'
     and (v_bloq @> to_jsonb(to_char(v_ini, 'YYYY-MM-DD'))
          or v_bloq @> to_jsonb(to_char(v_fin, 'YYYY-MM-DD'))) then
    raise exception 'Ese día COCOA no atiende (feriado o día bloqueado).' using errcode = '22023';
  end if;

  -- SUPUESTO (desactivado por defecto): horario de devolución.
  if v_dev_ini is not null and v_dev_fin is not null
     and (v_fin::time < v_dev_ini or v_fin::time > v_dev_fin) then
    raise exception 'Las devoluciones son de % a % (hora de Ecuador).',
      to_char(v_dev_ini, 'HH24:MI'), to_char(v_dev_fin, 'HH24:MI') using errcode = '22023';
  end if;

  -- SUPUESTO (desactivado por defecto): duración máxima.
  if v_max_dias is not null and p_end - p_start > make_interval(days => v_max_dias) then
    raise exception 'El préstamo no puede durar más de % días.', v_max_dias using errcode = '22023';
  end if;
end;
$$;

-- Unidades del producto sin mirar fechas: con serie «disponible» + lotes.
create or replace function private.unidades_producto(p_product_id bigint)
returns integer
language sql
stable
set search_path = ''
as $$
  select (select count(*) from public.assets a
           where a.product_id = p_product_id and a.status = 'disponible')::integer
       + coalesce((select sum(s.quantity) from public.stock_items s
                    where s.product_id = p_product_id), 0)::integer;
$$;

-- Unidades del producto libres en una ventana (reservas activas que se solapan).
create or replace function private.libres_producto(p_product_id bigint, p_during tstzrange)
returns integer
language sql
stable
set search_path = ''
as $$
  select (select count(*) from public.assets a
           where a.product_id = p_product_id and a.status = 'disponible'
             and not exists (select 1 from public.asset_reservations ar
                              where ar.asset_id = a.id and ar.active
                                and ar.during && p_during))::integer
       + coalesce((select sum(greatest(s.quantity - coalesce((
                     select sum(sr.quantity) from public.stock_reservations sr
                      where sr.stock_item_id = s.id and sr.active
                        and sr.during && p_during), 0), 0))
                    from public.stock_items s
                   where s.product_id = p_product_id), 0)::integer;
$$;

-- Vence las solicitudes pendientes cuyo inicio ya llegó y libera sus reservas.
-- Se llama de forma perezosa; no depende de un proceso programado.
-- Sin SECURITY DEFINER: solo la llaman RPC que ya lo son (y ya validaron la sesión).
create or replace function private.vencer_pendientes()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_ids bigint[];
begin
  with v as (
    update public.requests r
       set status = 'vencida', resolved_at = now()
     where r.status = 'pendiente' and r.start_at <= now()
    returning r.id
  )
  select array_agg(v.id) into v_ids from v;
  if v_ids is null then
    return 0;
  end if;
  -- Sentencias APARTE (no CTE de la misma sentencia): cada una toma una instantánea
  -- nueva y ve las reservas que una edición (edit_request, 06) confirmó mientras
  -- este UPDATE esperaba el bloqueo de la solicitud. En una sola sentencia, esas
  -- reservas nuevas quedarían activas en una solicitud vencida.
  update public.asset_reservations ar set active = false
   where ar.active and ar.request_id = any (v_ids);
  update public.stock_reservations sr set active = false
   where sr.active and sr.request_id = any (v_ids);
  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  select null, 'request_expired', 'requests', x.id::text,
         jsonb_build_object('desde', 'pendiente', 'hacia', 'vencida')
    from unnest(v_ids) as x (id);
  return cardinality(v_ids);
end;
$$;

-- Asigna unidades concretas a los request_items de una solicitud en la ventana
-- dada. La comparten submit_request (04) y edit_request (06): misma lógica, mismo
-- orden de bloqueo y mismo mensaje. Si un ítem no alcanza, lanza el error y la
-- transacción de quien la llamó se deshace completa (todo o nada).
-- Sin SECURITY DEFINER: solo la llaman RPC que ya lo son (y ya validaron la sesión).
-- Supone que la solicitud no tiene reservas propias en conflicto (submit: es nueva;
-- edit: borra antes las suyas).
create or replace function private.asignar_unidades(p_req_id bigint, p_during tstzrange)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_falta  integer;
  v_usado  integer;
  v_toma   integer;
  r        record;
  a        record;
  s        record;
begin
  -- Productos en orden de id (orden de bloqueo estable).
  for r in
    select ri.product_id, ri.quantity, p.name
      from public.request_items ri
      join public.products p on p.id = ri.product_id
     where ri.request_id = p_req_id
     order by ri.product_id
  loop
    v_falta := r.quantity;

    -- 1) Unidades con serie, candidatas por id. El NOT EXISTS solo evita intentos
    --    inútiles; la garantía es la restricción EXCLUDE. Si otra transacción
    --    tomó la unidad, el INSERT espera a que termine: si confirmó, salta
    --    exclusion_violation y se prueba la siguiente; si se deshizo, entra.
    --    No se usa SKIP LOCKED: no hace falta y podría saltar unidades libres.
    for a in
      select x.id
        from public.assets x
       where x.product_id = r.product_id and x.status = 'disponible'
         and not exists (select 1 from public.asset_reservations ar
                          where ar.asset_id = x.id and ar.active and ar.during && p_during)
       order by x.id
    loop
      exit when v_falta = 0;
      begin
        insert into public.asset_reservations (request_id, asset_id, during)
        values (p_req_id, a.id, p_during);
        v_falta := v_falta - 1;
      exception when exclusion_violation then
        null;  -- la tomó otra solicitud: siguiente candidata
      end;
    end loop;

    -- 2) Lotes por cantidad: bloqueo de fila del lote y suma de lo ya reservado.
    if v_falta > 0 then
      for s in
        select si.id, si.quantity
          from public.stock_items si
         where si.product_id = r.product_id
         order by si.id
           for update
      loop
        exit when v_falta = 0;
        select coalesce(sum(sr.quantity), 0)::integer into v_usado
          from public.stock_reservations sr
         where sr.stock_item_id = s.id and sr.active and sr.during && p_during;
        v_toma := least(v_falta, s.quantity - v_usado);
        if v_toma > 0 then
          insert into public.stock_reservations (request_id, stock_item_id, quantity, during)
          values (p_req_id, s.id, v_toma, p_during);
          v_falta := v_falta - v_toma;
        end if;
      end loop;
    end if;

    if v_falta > 0 then
      -- Deshace TODO lo anterior de la llamada (todo o nada).
      raise exception 'Ese equipo ya no está disponible en esas fechas. Equipo: %.', r.name
        using errcode = 'P0001', detail = format('product_id=%s', r.product_id);
    end if;
  end loop;
end;
$$;

-- Carrito vigente de la persona (bloqueado). Si venció, lo borra y lo indica.
-- Sin SECURITY DEFINER: solo la llaman RPC que ya validaron que p_uid = auth.uid().
create or replace function private.carrito_vigente(p_uid uuid, out p_cart_id bigint, out p_vencido boolean)
language plpgsql
set search_path = ''
as $$
declare
  v_vence timestamptz;
begin
  p_vencido := false;
  select c.id, c.expires_at into p_cart_id, v_vence
    from public.carts c where c.user_id = p_uid for update;
  if p_cart_id is not null and v_vence <= now() then
    delete from public.carts c where c.id = p_cart_id;
    p_cart_id := null;
    p_vencido := true;
  end if;
end;
$$;

-- Contenido del carrito con nombres, para devolverlo a la interfaz.
create or replace function private.carrito_json(p_cart_id bigint)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id, 'start_at', c.start_at, 'end_at', c.end_at,
    'created_at', c.created_at, 'expires_at', c.expires_at,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'product_id', ci.product_id, 'kit_id', ci.kit_id,
               'name', coalesce(p.name, k.name), 'quantity', ci.quantity)
             order by ci.id)
        from public.cart_items ci
        left join public.products p on p.id = ci.product_id
        left join public.kits k on k.id = ci.kit_id
       where ci.cart_id = c.id), '[]'::jsonb))
    from public.carts c where c.id = p_cart_id;
$$;

-- ---------------------------------------------------------------------
-- 6. RPC del carrito (el carrito NO reserva)
-- ---------------------------------------------------------------------

-- Abre el carrito. Si venció, lo vacía y avisa (CA-3.2).
create or replace function public.get_cart()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.exigir_habilitado();
  v_cart    public.carts;
  v_cart_id bigint;
  v_vencido boolean;
begin
  select cv.p_cart_id, cv.p_vencido into v_cart_id, v_vencido from private.carrito_vigente(v_uid) cv;
  select * into v_cart from public.carts c where c.id = v_cart_id;
  return jsonb_build_object(
    'cart', case when v_cart.id is null then null else private.carrito_json(v_cart.id) end,
    'aviso', case when v_vencido then 'Tu carrito venció. Vuelve a armarlo.' end);
end;
$$;

-- Agrega un producto o un kit al carrito (suma a lo que ya había).
-- Tope: unidades del catálogo, sin fechas (CA-3.1). No reserva.
create or replace function public.add_to_cart(
  p_product_id bigint default null,
  p_kit_id     bigint default null,
  p_quantity   integer default 1
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.exigir_habilitado();
  v_cart    public.carts;
  v_cart_id bigint;
  v_vencido boolean;
  v_actual  integer;
  v_total   integer;
  v_max     integer;
  v_minutos integer := coalesce((private.setting('cart_minutes') #>> '{}')::integer, 60);
begin
  if num_nonnulls(p_product_id, p_kit_id) <> 1 then
    raise exception 'Elige un equipo o un kit.' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity < 1 then
    raise exception 'La cantidad debe ser al menos 1.' using errcode = '22023';
  end if;
  if p_quantity > 1000 then
    raise exception 'La cantidad es demasiado grande.' using errcode = '22023';
  end if;

  if p_product_id is not null then
    if not exists (select 1 from public.products p where p.id = p_product_id) then
      raise exception 'No encontramos ese equipo.' using errcode = 'P0002';
    end if;
    v_max := private.unidades_producto(p_product_id);
  else
    if not exists (select 1 from public.kit_items ki where ki.kit_id = p_kit_id) then
      raise exception 'No encontramos ese kit.' using errcode = 'P0002';
    end if;
    -- Cuántos kits completos alcanzan: mínimo por componente (sumando filas repetidas).
    select min(private.unidades_producto(x.product_id) / x.cantidad) into v_max
      from (select ki.product_id, sum(ki.quantity)::integer as cantidad
              from public.kit_items ki where ki.kit_id = p_kit_id
             group by ki.product_id) x;
  end if;

  select cv.p_cart_id, cv.p_vencido into v_cart_id, v_vencido from private.carrito_vigente(v_uid) cv;
  select * into v_cart from public.carts c where c.id = v_cart_id;
  if v_cart.id is null then
    insert into public.carts (user_id, created_at, expires_at)
    values (v_uid, now(), now() + make_interval(mins => v_minutos))
    on conflict (user_id) do nothing;
    select * into v_cart from public.carts c where c.user_id = v_uid for update;
  end if;

  select ci.quantity into v_actual from public.cart_items ci
   where ci.cart_id = v_cart.id
     and ci.product_id is not distinct from p_product_id
     and ci.kit_id is not distinct from p_kit_id;
  v_total := coalesce(v_actual, 0) + p_quantity;

  if v_total > v_max then
    if v_max <= 0 then
      raise exception '%', case when p_kit_id is null
        then 'Este equipo no tiene unidades disponibles.'
        else 'Este kit no tiene unidades disponibles.' end using errcode = '22023';
    end if;
    raise exception 'Solo hay % % de este %.', v_max,
      case when v_max = 1 then 'unidad' else 'unidades' end,
      case when p_kit_id is null then 'equipo' else 'kit' end
      using errcode = '22023';
  end if;

  if p_product_id is not null then
    insert into public.cart_items (cart_id, product_id, quantity)
    values (v_cart.id, p_product_id, v_total)
    on conflict (cart_id, product_id) where product_id is not null
    do update set quantity = excluded.quantity;
  else
    insert into public.cart_items (cart_id, kit_id, quantity)
    values (v_cart.id, p_kit_id, v_total)
    on conflict (cart_id, kit_id) where kit_id is not null
    do update set quantity = excluded.quantity;
  end if;

  return jsonb_build_object(
    'cart', private.carrito_json(v_cart.id),
    'aviso', case when v_vencido then 'Tu carrito venció. Vuelve a armarlo.' end);
end;
$$;

-- Quita un producto o un kit del carrito.
create or replace function public.remove_from_cart(
  p_product_id bigint default null,
  p_kit_id     bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.exigir_habilitado();
  v_cart    public.carts;
  v_cart_id bigint;
  v_vencido boolean;
begin
  if num_nonnulls(p_product_id, p_kit_id) <> 1 then
    raise exception 'Elige un equipo o un kit.' using errcode = '22023';
  end if;
  select cv.p_cart_id, cv.p_vencido into v_cart_id, v_vencido from private.carrito_vigente(v_uid) cv;
  select * into v_cart from public.carts c where c.id = v_cart_id;
  if v_cart.id is not null then
    delete from public.cart_items ci
     where ci.cart_id = v_cart.id
       and ci.product_id is not distinct from p_product_id
       and ci.kit_id is not distinct from p_kit_id;
  end if;
  return jsonb_build_object(
    'cart', case when v_cart.id is null then null else private.carrito_json(v_cart.id) end,
    'aviso', case when v_vencido then 'Tu carrito venció. Vuelve a armarlo.' end);
end;
$$;

-- Elige la ventana común de retiro y devolución (CA-3.3).
create or replace function public.set_cart_window(p_start timestamptz, p_end timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.exigir_habilitado();
  v_cart    public.carts;
  v_cart_id bigint;
  v_vencido boolean;
begin
  select cv.p_cart_id, cv.p_vencido into v_cart_id, v_vencido from private.carrito_vigente(v_uid) cv;
  select * into v_cart from public.carts c where c.id = v_cart_id;
  if v_vencido then
    -- No se lanza error: así queda guardado que el carrito vencido se descartó.
    return jsonb_build_object('cart', null, 'aviso', 'Tu carrito venció. Vuelve a armarlo.');
  end if;
  if v_cart.id is null then
    raise exception 'Tu carrito está vacío.' using errcode = '22023';
  end if;
  perform private.validar_ventana(p_start, p_end);
  update public.carts c set start_at = p_start, end_at = p_end where c.id = v_cart.id;
  return jsonb_build_object('cart', private.carrito_json(v_cart.id), 'aviso', null);
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Disponibilidad, vencimiento y envío
-- ---------------------------------------------------------------------

-- Unidades libres por producto en una ventana (CA-3.4). Primero vence lo pendiente.
create or replace function public.get_availability(
  p_product_ids bigint[],
  p_start       timestamptz,
  p_end         timestamptz
)
returns table (product_id bigint, total_units integer, free_units integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.exigir_habilitado();
begin
  if p_start is null or p_end is null then
    raise exception 'Elige la fecha y hora de inicio y de fin.' using errcode = '22023';
  end if;
  if p_end <= p_start then
    raise exception 'La fecha de fin debe ser posterior a la de inicio.' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_product_ids), 0) > 200 then
    raise exception 'Consulta como máximo 200 equipos a la vez.' using errcode = '22023';
  end if;

  perform private.vencer_pendientes();

  return query
    select p.id,
           private.unidades_producto(p.id),
           private.libres_producto(p.id, tstzrange(p_start, p_end, '[)'))
      from public.products p
     where p.id = any (coalesce(p_product_ids, '{}'))
     order by p.id;
end;
$$;

-- Vence a demanda las pendientes cuyo inicio ya llegó. Cuenta habilitada.
create or replace function public.expire_requests()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.exigir_habilitado();
  return private.vencer_pendientes();
end;
$$;

-- Envía el carrito como solicitud. UNA transacción: todo o nada
-- (CA-3.5, CA-3.6, CA-3.7, CA-3.8, CA-3.9).
create or replace function public.submit_request(p_purpose text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.exigir_habilitado();
  v_purpose  text := nullif(btrim(coalesce(p_purpose, '')), '');
  v_cart     public.carts;
  v_cart_id bigint;
  v_vencido  boolean;
  v_during   tstzrange;
  v_req_id   bigint;
begin
  if char_length(v_purpose) > 500 then
    raise exception 'El propósito no puede pasar de 500 caracteres.' using errcode = '22023';
  end if;

  -- Bloquea el carrito de la persona: evita dos envíos simultáneos del mismo carrito.
  select cv.p_cart_id, cv.p_vencido into v_cart_id, v_vencido from private.carrito_vigente(v_uid) cv;
  select * into v_cart from public.carts c where c.id = v_cart_id;
  if v_vencido then
    -- Un error desharía el descarte; se devuelve el aviso sin crear nada.
    return jsonb_build_object('ok', false, 'request_id', null,
                              'aviso', 'Tu carrito venció. Vuelve a armarlo.');
  end if;
  if v_cart.id is null
     or not exists (select 1 from public.cart_items ci where ci.cart_id = v_cart.id) then
    raise exception 'Tu carrito está vacío.' using errcode = '22023';
  end if;
  if v_cart.start_at is null then
    raise exception 'Elige las fechas de retiro y devolución.' using errcode = '22023';
  end if;
  perform private.validar_ventana(v_cart.start_at, v_cart.end_at);

  perform private.vencer_pendientes();

  v_during := tstzrange(v_cart.start_at, v_cart.end_at, '[)');

  insert into public.requests (user_id, start_at, end_at, purpose)
  values (v_uid, v_cart.start_at, v_cart.end_at, v_purpose)
  returning id into v_req_id;

  -- Expande los kits: producto × cantidad del componente × cantidad de kits.
  insert into public.request_items (request_id, product_id, quantity)
  select v_req_id, x.product_id, sum(x.cantidad)::integer
    from (
      select ci.product_id, ci.quantity as cantidad
        from public.cart_items ci
       where ci.cart_id = v_cart.id and ci.product_id is not null
      union all
      select ki.product_id, ki.quantity * ci.quantity
        from public.cart_items ci
        join public.kit_items ki on ki.kit_id = ci.kit_id
       where ci.cart_id = v_cart.id and ci.kit_id is not null
    ) x
   group by x.product_id;

  -- Asigna unidades concretas (todo o nada; ver private.asignar_unidades).
  perform private.asignar_unidades(v_req_id, v_during);

  delete from public.carts c where c.id = v_cart.id;

  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (v_uid, 'request_submitted', 'requests', v_req_id::text,
          jsonb_build_object('start_at', v_cart.start_at, 'end_at', v_cart.end_at,
            'items', (select jsonb_agg(jsonb_build_object('product_id', ri.product_id,
                                                          'quantity', ri.quantity)
                                       order by ri.product_id)
                        from public.request_items ri where ri.request_id = v_req_id)));

  insert into public.email_outbox (kind, to_role, payload)
  values ('request_submitted', 'administradores',
          jsonb_build_object('request_id', v_req_id, 'user_id', v_uid,
            'email', (select p.email from public.profiles p where p.id = v_uid),
            'start_at', v_cart.start_at, 'end_at', v_cart.end_at));

  return jsonb_build_object('ok', true, 'request_id', v_req_id, 'status', 'pendiente',
                            'start_at', v_cart.start_at, 'end_at', v_cart.end_at, 'aviso', null);
end;
$$;

-- ---------------------------------------------------------------------
-- 8. RPC del administrador (solicitud completa: todo o nada). La edición de
--    fechas e ítems (CA-9.x) está en 06_editar_solicitud.sql.
-- ---------------------------------------------------------------------

-- Aprueba una solicitud pendiente con inicio futuro (CA-4.2, CA-4.5, CA-4.7).
create or replace function public.approve_request(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.exigir_admin();
  v_req    public.requests;
  v_nombre text;
  v_correo text;
begin
  -- Primero vence lo pendiente cuyo inicio ya llegó (incluida esta solicitud).
  perform private.vencer_pendientes();

  select * into v_req from public.requests r where r.id = p_id for update;
  if not found then
    raise exception 'No encontramos esa solicitud.' using errcode = 'P0002';
  end if;

  -- CA-4.5: se devuelve (no se lanza) para que quede guardada como vencida.
  if v_req.status = 'vencida' then
    return jsonb_build_object('ok', false, 'status', 'vencida',
      'message', 'La solicitud venció: su inicio ya pasó y no se puede aprobar.');
  end if;
  if v_req.status <> 'pendiente' then
    raise exception 'La solicitud está «%» y no se puede aprobar.', v_req.status
      using errcode = '22023';
  end if;

  -- CA-8.4: la cuenta del solicitante debe seguir habilitada. FOR SHARE evita
  -- cruzarse con un disable_account simultáneo (que toma FOR UPDATE).
  if not exists (select 1 from public.profiles p
                  where p.id = v_req.user_id and p.status = 'habilitado' for share) then
    raise exception 'La cuenta de esta persona no está habilitada.' using errcode = '22023';
  end if;

  -- CA-4.7: cada unidad con serie sigue reservada y en estado «disponible».
  select p.name into v_nombre
    from public.asset_reservations ar
    join public.assets a on a.id = ar.asset_id
    join public.products p on p.id = a.product_id
   where ar.request_id = p_id and (not ar.active or a.status <> 'disponible')
   order by p.name
   limit 1;
  if v_nombre is not null then
    raise exception 'No se puede aprobar: «%» ya no está disponible (mantenimiento o baja). Rechaza la solicitud con un motivo.', v_nombre
      using errcode = '22023';
  end if;

  -- Lotes: se bloquean y se comprueba que lo reservado todavía cabe
  -- (por si el lote se redujo después de enviar).
  -- Mismo orden que private.asignar_unidades (producto y luego lote): evita
  -- interbloqueos con submit_request y edit_request.
  perform 1 from public.stock_items si
   where si.id in (select sr.stock_item_id from public.stock_reservations sr where sr.request_id = p_id)
   order by si.product_id, si.id
     for update;
  -- Se compara el PICO de ocupación simultánea dentro de la ventana (no la
  -- suma de todo lo que se solapa): dos reservas que no coinciden entre sí no
  -- deben sumarse. El pico siempre ocurre al inicio de alguna reserva, así que
  -- basta con medir en esos instantes (recortados a la ventana).
  select p.name into v_nombre
    from public.stock_reservations sr
    join public.stock_items si on si.id = sr.stock_item_id
    join public.products p on p.id = si.product_id
   where sr.request_id = p_id
     and (not sr.active
          or (select max((select coalesce(sum(o2.quantity), 0)
                            from public.stock_reservations o2
                           where o2.stock_item_id = sr.stock_item_id and o2.active
                             and o2.during @> pt.instante))
                from (select greatest(lower(o.during), lower(sr.during)) as instante
                        from public.stock_reservations o
                       where o.stock_item_id = sr.stock_item_id and o.active
                         and o.during && sr.during) pt) > si.quantity)
   order by p.name
   limit 1;
  if v_nombre is not null then
    raise exception 'No se puede aprobar: «%» ya no está disponible (mantenimiento o baja). Rechaza la solicitud con un motivo.', v_nombre
      using errcode = '22023';
  end if;

  -- Cada ítem tiene todas sus unidades retenidas.
  select p.name into v_nombre
    from public.request_items ri
    join public.products p on p.id = ri.product_id
   where ri.request_id = p_id
     and ri.quantity > (
           (select count(*) from public.asset_reservations ar
              join public.assets a on a.id = ar.asset_id
             where ar.request_id = p_id and ar.active and a.product_id = ri.product_id)
         + (select coalesce(sum(sr.quantity), 0) from public.stock_reservations sr
              join public.stock_items si on si.id = sr.stock_item_id
             where sr.request_id = p_id and sr.active and si.product_id = ri.product_id))
   order by p.name
   limit 1;
  if v_nombre is not null then
    raise exception 'No se puede aprobar: «%» ya no está disponible (mantenimiento o baja). Rechaza la solicitud con un motivo.', v_nombre
      using errcode = '22023';
  end if;

  update public.requests r
     set status = 'aprobada', resolved_by = v_uid, resolved_at = now()
   where r.id = p_id;

  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (v_uid, 'request_approved', 'requests', p_id::text,
          jsonb_build_object('desde', 'pendiente', 'hacia', 'aprobada'));

  select p.email into v_correo from public.profiles p where p.id = v_req.user_id;
  insert into public.email_outbox (kind, to_email, payload)
  values ('request_approved', v_correo,
          jsonb_build_object('request_id', p_id, 'start_at', v_req.start_at, 'end_at', v_req.end_at));

  return jsonb_build_object('ok', true, 'status', 'aprobada', 'message', null);
end;
$$;

-- Rechaza una solicitud pendiente con motivo y libera sus unidades (CA-4.3).
create or replace function public.reject_request(p_id bigint, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.exigir_admin();
  v_motivo text := btrim(coalesce(p_reason, ''));
  v_req    public.requests;
  v_correo text;
begin
  -- CA-8.6: cuenta solo caracteres visibles. btrim no quita tabuladores ni saltos
  -- de línea; aquí se quitan también controles, espacios Unicode, caracteres de
  -- ancho cero, de formato y de relleno (no depende del locale).
  if char_length(regexp_replace(v_motivo,
       '[\s\u0001-\u001f\u007f-\u00a0\u00ad\u034f\u115f-\u1160\u1680\u17b4-\u17b5\u180e\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0\U000e0000-\U000e007f]', '', 'g')) < 5 then
    raise exception 'Escribe un motivo de al menos 5 caracteres.' using errcode = '22023';
  end if;
  if char_length(v_motivo) > 500 then
    raise exception 'El motivo no puede pasar de 500 caracteres.' using errcode = '22023';
  end if;

  select * into v_req from public.requests r where r.id = p_id for update;
  if not found then
    raise exception 'No encontramos esa solicitud.' using errcode = 'P0002';
  end if;
  if v_req.status <> 'pendiente' then
    raise exception 'La solicitud está «%» y no se puede rechazar.', v_req.status
      using errcode = '22023';
  end if;

  update public.requests r
     set status = 'rechazada', rejection_reason = v_motivo,
         resolved_by = v_uid, resolved_at = now()
   where r.id = p_id;
  update public.asset_reservations ar set active = false where ar.request_id = p_id and ar.active;
  update public.stock_reservations sr set active = false where sr.request_id = p_id and sr.active;

  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (v_uid, 'request_rejected', 'requests', p_id::text,
          jsonb_build_object('desde', 'pendiente', 'hacia', 'rechazada', 'motivo', v_motivo));

  select p.email into v_correo from public.profiles p where p.id = v_req.user_id;
  insert into public.email_outbox (kind, to_email, payload)
  values ('request_rejected', v_correo,
          jsonb_build_object('request_id', p_id, 'motivo', v_motivo));

  return jsonb_build_object('ok', true, 'status', 'rechazada', 'message', null);
end;
$$;

-- ---------------------------------------------------------------------
-- 9. Vistas (security_invoker: respetan RLS de quien consulta)
-- ---------------------------------------------------------------------

-- Bandeja del administrador (CA-4.1). Un no administrador no ve filas.
create or replace view public.admin_requests with (security_invoker = true) as
select r.id,
       r.status,
       case r.status
         when 'pendiente'   then 'Pendiente de aprobación'
         when 'aprobada'    then 'Aprobada'
         when 'en_prestamo' then 'En préstamo'
         when 'devuelta'    then 'Devuelta'
         when 'rechazada'   then 'Rechazada'
         when 'cancelada'   then 'Cancelada'
         when 'vencida'     then 'Vencida'
       end as status_label,
       r.user_id,
       pr.full_name as requester_name,
       pr.email     as requester_email,
       r.start_at,
       r.end_at,
       r.purpose,
       r.rejection_reason,
       r.created_at,
       r.resolved_by,
       r.resolved_at,
       coalesce((
         select jsonb_agg(jsonb_build_object('product_id', ri.product_id,
                                             'product', p.name,
                                             'quantity', ri.quantity) order by p.name)
           from public.request_items ri
           join public.products p on p.id = ri.product_id
          where ri.request_id = r.id), '[]'::jsonb) as items,
       -- Entrega y devolución (06b). AL FINAL: `create or replace view` solo
       -- permite agregar columnas después de las que ya había.
       r.delivered_by,
       coalesce(nullif(btrim(pe.full_name), ''), pe.email) as delivered_by_name,
       r.delivered_at,
       r.returned_by,
       coalesce(nullif(btrim(pd.full_name), ''), pd.email) as returned_by_name,
       r.returned_at
  from public.requests r
  join public.profiles pr on pr.id = r.user_id
  left join public.profiles pe on pe.id = r.delivered_by
  left join public.profiles pd on pd.id = r.returned_by
 where (select private.is_admin());

-- Solicitudes de la persona que consulta, con su estado.
create or replace view public.my_requests with (security_invoker = true) as
select r.id,
       r.status,
       case r.status
         when 'pendiente'   then 'Pendiente de aprobación'
         when 'aprobada'    then 'Aprobada'
         when 'en_prestamo' then 'En préstamo'
         when 'devuelta'    then 'Devuelta'
         when 'rechazada'   then 'Rechazada'
         when 'cancelada'   then 'Cancelada'
         when 'vencida'     then 'Vencida'
       end as status_label,
       r.start_at,
       r.end_at,
       r.purpose,
       r.rejection_reason,
       r.created_at,
       r.resolved_at,
       coalesce((
         select jsonb_agg(jsonb_build_object('product_id', ri.product_id,
                                             'product', p.name,
                                             'quantity', ri.quantity) order by p.name)
           from public.request_items ri
           join public.products p on p.id = ri.product_id
          where ri.request_id = r.id), '[]'::jsonb) as items,
       -- Cuándo se entregó y se recibió (06b), al final. Esta vista NO expone
       -- quién lo hizo (tampoco resolved_by). OJO: la tabla requests sí deja leer
       -- a la persona sus propias filas completas, con delivered_by, returned_by y
       -- resolved_by (UUID del administrador, sin nombre ni correo). Quitarlas por
       -- columna rompería admin_requests (security_invoker); queda diferido.
       r.delivered_at,
       r.returned_at
  from public.requests r
 where r.user_id = (select auth.uid());

-- ---------------------------------------------------------------------
-- 10. RLS, GRANT y segunda barrera
-- ---------------------------------------------------------------------
alter table public.app_settings       enable row level security;
alter table public.carts              enable row level security;
alter table public.cart_items         enable row level security;
alter table public.requests           enable row level security;
alter table public.request_items      enable row level security;
alter table public.asset_reservations enable row level security;
alter table public.stock_reservations enable row level security;

revoke all on table
  public.app_settings, public.carts, public.cart_items, public.requests,
  public.request_items, public.asset_reservations, public.stock_reservations,
  public.admin_requests, public.my_requests
from public, anon, authenticated;
revoke all on sequence
  public.carts_id_seq, public.cart_items_id_seq, public.requests_id_seq,
  public.request_items_id_seq, public.asset_reservations_id_seq,
  public.stock_reservations_id_seq
from public, anon, authenticated;

-- Parámetros: lectura pública (la interfaz arma el selector de horas con ellos).
grant select on table public.app_settings to anon, authenticated;
drop policy if exists "parámetros: leer" on public.app_settings;
create policy "parámetros: leer" on public.app_settings
  for select to anon, authenticated using (true);

-- Lo demás: solo SELECT a authenticated. Ningún INSERT, UPDATE ni DELETE.
grant select on table
  public.carts, public.cart_items, public.requests, public.request_items,
  public.asset_reservations, public.stock_reservations,
  public.admin_requests, public.my_requests
to authenticated;

drop policy if exists "carrito: propio o administrador" on public.carts;
create policy "carrito: propio o administrador" on public.carts
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists "ítems del carrito: propio o administrador" on public.cart_items;
create policy "ítems del carrito: propio o administrador" on public.cart_items
  for select to authenticated
  using ((select private.is_admin())
         or exists (select 1 from public.carts c
                     where c.id = cart_id and c.user_id = (select auth.uid())));

drop policy if exists "solicitud: propia o administrador" on public.requests;
create policy "solicitud: propia o administrador" on public.requests
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists "ítems de solicitud: propia o administrador" on public.request_items;
create policy "ítems de solicitud: propia o administrador" on public.request_items
  for select to authenticated
  using ((select private.is_admin())
         or exists (select 1 from public.requests r
                     where r.id = request_id and r.user_id = (select auth.uid())));

drop policy if exists "reservas con serie: propia o administrador" on public.asset_reservations;
create policy "reservas con serie: propia o administrador" on public.asset_reservations
  for select to authenticated
  using ((select private.is_admin())
         or exists (select 1 from public.requests r
                     where r.id = request_id and r.user_id = (select auth.uid())));

drop policy if exists "reservas de lote: propia o administrador" on public.stock_reservations;
create policy "reservas de lote: propia o administrador" on public.stock_reservations
  for select to authenticated
  using ((select private.is_admin())
         or exists (select 1 from public.requests r
                     where r.id = request_id and r.user_id = (select auth.uid())));

-- Segunda barrera: aunque alguien concediera de más, el cliente no escribe
-- estas tablas. Dentro de las RPC (security definer) current_user es el dueño.
create or replace function private.proteger_reservas()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    raise exception 'Las solicitudes y reservas solo cambian mediante las funciones de COCOA.'
      using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

create or replace trigger cocoa_proteger_carts
  before insert or update or delete on public.carts
  for each row execute function private.proteger_reservas();
create or replace trigger cocoa_proteger_cart_items
  before insert or update or delete on public.cart_items
  for each row execute function private.proteger_reservas();
create or replace trigger cocoa_proteger_requests
  before insert or update or delete on public.requests
  for each row execute function private.proteger_reservas();
create or replace trigger cocoa_proteger_request_items
  before insert or update or delete on public.request_items
  for each row execute function private.proteger_reservas();
create or replace trigger cocoa_proteger_asset_reservations
  before insert or update or delete on public.asset_reservations
  for each row execute function private.proteger_reservas();
create or replace trigger cocoa_proteger_stock_reservations
  before insert or update or delete on public.stock_reservations
  for each row execute function private.proteger_reservas();
create or replace trigger cocoa_proteger_app_settings
  before insert or update or delete on public.app_settings
  for each row execute function private.proteger_reservas();

-- Permisos de ejecución. Por defecto PUBLIC puede ejecutar cualquier función
-- y Supabase concede EXECUTE a anon y authenticated en `public`.
revoke all on function
  private.setting(text),
  private.exigir_habilitado(),
  private.exigir_admin(),
  private.validar_ventana(timestamptz, timestamptz),
  private.unidades_producto(bigint),
  private.libres_producto(bigint, tstzrange),
  private.vencer_pendientes(),
  private.asignar_unidades(bigint, tstzrange),
  private.carrito_vigente(uuid),
  private.carrito_json(bigint),
  private.proteger_reservas()
from public, anon, authenticated;

revoke all on function
  public.get_cart(),
  public.add_to_cart(bigint, bigint, integer),
  public.remove_from_cart(bigint, bigint),
  public.set_cart_window(timestamptz, timestamptz),
  public.get_availability(bigint[], timestamptz, timestamptz),
  public.expire_requests(),
  public.submit_request(text),
  public.approve_request(bigint),
  public.reject_request(bigint, text)
from public, anon;
grant execute on function
  public.get_cart(),
  public.add_to_cart(bigint, bigint, integer),
  public.remove_from_cart(bigint, bigint),
  public.set_cart_window(timestamptz, timestamptz),
  public.get_availability(bigint[], timestamptz, timestamptz),
  public.expire_requests(),
  public.submit_request(text),
  public.approve_request(bigint),
  public.reject_request(bigint, text)
to authenticated;

commit;
