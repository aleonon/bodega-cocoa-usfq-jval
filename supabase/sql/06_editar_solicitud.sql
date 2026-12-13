-- =====================================================================
--  06_editar_solicitud.sql · Bodega COCOA 2.0 · CA-9.1 a CA-9.5 (spec 02, RC2-01)
--  El administrador edita fechas e ítems de una solicitud `pendiente` o
--  `aprobada`. Reemplaza la regla anterior «el administrador no edita» (CA-4.4).
--  Se ejecuta DESPUÉS de 04_reservas.sql (la versión que trae
--  private.asignar_unidades y el aviso 'request_edited'), en Supabase > SQL Editor.
--  Idempotente: solo `create or replace` y permisos. No borra filas.
--
--  Contenido:
--   1. Comprobaciones previas.
--   2. RPC edit_request (solo administradores).
--   3. Permisos.
--
--  Garantías (las mismas que submit_request):
--   - UNA transacción: si un equipo no cabe en la nueva ventana, no cambia nada.
--   - Las unidades se reasignan con private.asignar_unidades (04): mismo orden de
--     bloqueo (productos por id; lotes FOR UPDATE por id) y misma restricción
--     EXCLUDE para las unidades con serie.
--   - El estado se conserva: una aprobada sigue aprobada.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('private.asignar_unidades(bigint, tstzrange)') is null
     or to_regprocedure('private.exigir_admin()') is null
     or to_regprocedure('private.validar_ventana(timestamptz, timestamptz)') is null then
    raise exception 'Falta la versión nueva de 04_reservas.sql: vuelve a pegarlo completo antes que este script.';
  end if;
  if not exists (select 1 from pg_constraint c
                  where c.conname = 'email_outbox_kind_check'
                    and pg_get_constraintdef(c.oid) like '%request_edited%') then
    raise exception 'Falta la versión nueva de 04_reservas.sql (aviso request_edited): vuelve a pegarlo completo antes que este script.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 2. edit_request
-- ---------------------------------------------------------------------
-- p_items: arreglo JSON de productos con su cantidad, p. ej.
--   [{"product_id": 10, "quantity": 2}, {"product_id": 5, "quantity": 6}]
-- Un producto repetido se suma. Los kits no se editan como tales: una solicitud
-- ya guarda sus componentes (CA-3.8, CA-11.3).
-- p_reason: motivo opcional (hasta 500 caracteres); va al historial y al aviso.
create or replace function public.edit_request(
  p_id      bigint,
  p_start   timestamptz,
  p_end     timestamptz,
  p_items   jsonb,
  p_reason  text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := private.exigir_admin();
  v_motivo    text := nullif(btrim(coalesce(p_reason, '')), '');
  v_req       public.requests;
  v_nuevos    jsonb;
  v_antes     jsonb;
  v_despues   jsonb;
  v_cambios   jsonb;
  v_correo    text;
begin
  -- Forma de la lista (antes de tocar nada).
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Agrega al menos un equipo a la solicitud.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'Una solicitud puede tener como máximo 200 equipos.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
              where jsonb_typeof(e) <> 'object'
                 or jsonb_typeof(e -> 'product_id') is distinct from 'number'
                 or jsonb_typeof(e -> 'quantity') is distinct from 'number'
                 or (e ->> 'product_id') !~ '^[0-9]{1,18}$'
                 or (e ->> 'quantity') !~ '^-?[0-9]{1,9}$') then
    raise exception 'Cada equipo necesita un producto y una cantidad entera.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e where (e ->> 'quantity')::integer < 1) then
    raise exception 'La cantidad debe ser al menos 1.' using errcode = '22023';
  end if;
  -- Tope por renglón antes de sumar (evita desbordar el entero con repetidos).
  if exists (select 1 from jsonb_array_elements(p_items) e where (e ->> 'quantity')::integer > 1000) then
    raise exception 'La cantidad es demasiado grande.' using errcode = '22023';
  end if;

  -- Lista normalizada: un renglón por producto, en orden de id.
  select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'quantity', x.quantity)
                   order by x.product_id)
    into v_nuevos
    from (select (e ->> 'product_id')::bigint as product_id,
                 sum((e ->> 'quantity')::integer)::integer as quantity
            from jsonb_array_elements(p_items) e
           group by 1) x;

  if exists (select 1 from jsonb_to_recordset(v_nuevos) as x (product_id bigint, quantity integer)
              where x.quantity > 1000) then
    raise exception 'La cantidad es demasiado grande.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_to_recordset(v_nuevos) as x (product_id bigint, quantity integer)
              where not exists (select 1 from public.products p where p.id = x.product_id)) then
    raise exception 'No encontramos ese equipo.' using errcode = 'P0002';
  end if;

  if char_length(v_motivo) > 500 then
    raise exception 'El motivo no puede pasar de 500 caracteres.' using errcode = '22023';
  end if;

  -- Vence lo pendiente cuyo inicio ya llegó (incluida esta solicitud).
  perform private.vencer_pendientes();

  -- Bloquea la solicitud: dos ediciones, o una edición y una aprobación o
  -- rechazo, de la misma solicitud van una detrás de otra.
  select * into v_req from public.requests r where r.id = p_id for update;
  if not found then
    raise exception 'No encontramos esa solicitud.' using errcode = 'P0002';
  end if;
  -- CA-9.4
  if v_req.status not in ('pendiente', 'aprobada') then
    raise exception 'Esta solicitud ya no se puede editar.' using errcode = '22023';
  end if;

  -- Cómo estaba (ventana, ítems con nombre y unidades retenidas).
  v_antes := jsonb_build_object(
    'start_at', v_req.start_at, 'end_at', v_req.end_at,
    'items', coalesce((select jsonb_agg(jsonb_build_object('product_id', ri.product_id,
                                                           'product', p.name,
                                                           'quantity', ri.quantity)
                                        order by ri.product_id)
                         from public.request_items ri
                         join public.products p on p.id = ri.product_id
                        where ri.request_id = p_id), '[]'::jsonb),
    'asset_ids', coalesce((select jsonb_agg(ar.asset_id order by ar.asset_id)
                             from public.asset_reservations ar
                            where ar.request_id = p_id and ar.active), '[]'::jsonb),
    'stock', coalesce((select jsonb_agg(jsonb_build_object('stock_item_id', sr.stock_item_id,
                                                           'quantity', sr.quantity)
                                        order by sr.stock_item_id)
                         from public.stock_reservations sr
                        where sr.request_id = p_id and sr.active), '[]'::jsonb));

  if v_req.start_at = p_start and v_req.end_at = p_end
     and v_nuevos = (select coalesce(jsonb_agg(jsonb_build_object('product_id', ri.product_id,
                                                                  'quantity', ri.quantity)
                                               order by ri.product_id), '[]'::jsonb)
                       from public.request_items ri where ri.request_id = p_id) then
    raise exception 'No hay cambios para guardar.' using errcode = '22023';
  end if;

  -- Mismas reglas de ventana que set_cart_window (CA-3.3).
  perform private.validar_ventana(p_start, p_end);

  -- Libera TODAS las reservas de la solicitud. Se borran (no se desactivan):
  -- las llaves únicas (request_id, asset_id) y (request_id, stock_item_id)
  -- impedirían volver a asignar la misma unidad o lote. El historial queda en
  -- audit_log. Lo borrado deja de contar para otras transacciones al confirmar.
  delete from public.asset_reservations ar where ar.request_id = p_id;
  delete from public.stock_reservations sr where sr.request_id = p_id;

  delete from public.request_items ri where ri.request_id = p_id;
  insert into public.request_items (request_id, product_id, quantity)
  select p_id, x.product_id, x.quantity
    from jsonb_to_recordset(v_nuevos) as x (product_id bigint, quantity integer);

  -- El estado NO cambia: una aprobada sigue aprobada (CA-9.1).
  update public.requests r set start_at = p_start, end_at = p_end where r.id = p_id;

  -- Reasigna con la misma lógica que submit_request. Si algo no cabe, lanza
  -- «Ese equipo ya no está disponible en esas fechas. Equipo: …» y se deshace
  -- todo lo anterior de esta llamada (CA-9.2).
  perform private.asignar_unidades(p_id, tstzrange(p_start, p_end, '[)'));

  -- Cómo quedó.
  v_despues := jsonb_build_object(
    'start_at', p_start, 'end_at', p_end,
    'items', (select jsonb_agg(jsonb_build_object('product_id', ri.product_id,
                                                  'product', p.name,
                                                  'quantity', ri.quantity)
                               order by ri.product_id)
                from public.request_items ri
                join public.products p on p.id = ri.product_id
               where ri.request_id = p_id),
    'asset_ids', coalesce((select jsonb_agg(ar.asset_id order by ar.asset_id)
                             from public.asset_reservations ar
                            where ar.request_id = p_id and ar.active), '[]'::jsonb),
    'stock', coalesce((select jsonb_agg(jsonb_build_object('stock_item_id', sr.stock_item_id,
                                                           'quantity', sr.quantity)
                                        order by sr.stock_item_id)
                         from public.stock_reservations sr
                        where sr.request_id = p_id and sr.active), '[]'::jsonb));

  -- Resumen de lo que cambió, para el aviso a la persona (CA-9.3).
  with a as (
    select * from jsonb_to_recordset(v_antes -> 'items') as x (product_id bigint, product text, quantity integer)
  ), d as (
    select * from jsonb_to_recordset(v_despues -> 'items') as x (product_id bigint, product text, quantity integer)
  ), j as (
    select coalesce(d.product_id, a.product_id) as product_id,
           coalesce(d.product, a.product) as product,
           a.quantity as antes, d.quantity as despues
      from a full join d on d.product_id = a.product_id
  )
  select jsonb_build_object(
           'fechas', not (v_req.start_at = p_start and v_req.end_at = p_end),
           'agregados', coalesce((select jsonb_agg(jsonb_build_object('product_id', j.product_id,
                                    'product', j.product, 'quantity', j.despues) order by j.product_id)
                                    from j where j.antes is null), '[]'::jsonb),
           'quitados', coalesce((select jsonb_agg(jsonb_build_object('product_id', j.product_id,
                                    'product', j.product, 'quantity', j.antes) order by j.product_id)
                                   from j where j.despues is null), '[]'::jsonb),
           'cantidades', coalesce((select jsonb_agg(jsonb_build_object('product_id', j.product_id,
                                    'product', j.product, 'antes', j.antes, 'despues', j.despues)
                                    order by j.product_id)
                                     from j where j.antes is not null and j.despues is not null
                                      and j.antes <> j.despues), '[]'::jsonb))
    into v_cambios;

  -- CA-9.1: qué había y qué quedó.
  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (v_uid, 'request_edited', 'requests', p_id::text,
          jsonb_build_object('estado', v_req.status, 'motivo', v_motivo,
                             'antes', v_antes, 'despues', v_despues, 'cambios', v_cambios));

  -- CA-9.3: aviso a la persona (sin unidades concretas).
  select p.email into v_correo from public.profiles p where p.id = v_req.user_id;
  insert into public.email_outbox (kind, to_email, payload)
  values ('request_edited', v_correo,
          jsonb_build_object('request_id', p_id, 'estado', v_req.status, 'motivo', v_motivo,
            'antes', v_antes - 'asset_ids' - 'stock',
            'despues', v_despues - 'asset_ids' - 'stock',
            'cambios', v_cambios));

  return jsonb_build_object('ok', true, 'request_id', p_id, 'status', v_req.status,
                            'start_at', p_start, 'end_at', p_end,
                            'items', v_despues -> 'items');
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Permisos: solo authenticated la ejecuta; el rol se valida dentro.
-- ---------------------------------------------------------------------
revoke all on function public.edit_request(bigint, timestamptz, timestamptz, jsonb, text)
  from public, anon;
grant execute on function public.edit_request(bigint, timestamptz, timestamptz, jsonb, text)
  to authenticated;

commit;
