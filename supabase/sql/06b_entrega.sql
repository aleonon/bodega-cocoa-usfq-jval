-- =====================================================================
--  06b_entrega.sql · Bodega COCOA 2.0 · CA-10.1 a CA-10.5 (spec 02, RC2-02)
--  Entrega con checklist (`aprobada` → `en_prestamo`) y devolución
--  (`en_prestamo` → `devuelta`), ambas desde /admin → Solicitudes.
--  Se ejecuta DESPUÉS de 04_reservas.sql (la versión que trae las columnas
--  delivered_* y returned_* y el aviso 'request_delivered'), en
--  Supabase > SQL Editor. No depende de 05, 06 ni 07.
--  Idempotente: solo `create or replace` y permisos. No borra filas.
--
--  Contenido:
--   1. Comprobaciones previas.
--   2. Función privada: el checklist marcado coincide con los ítems.
--   3. RPC deliver_request y return_request (solo administradores).
--   4. Permisos.
--
--  Reglas:
--   - El checklist llega como la lista de equipos marcados con su cantidad,
--     [{"product_id": 10, "quantity": 2}, …]. Debe coincidir EXACTAMENTE con
--     los ítems de la solicitud: si falta uno, «marca todos»; si sobra uno o
--     una cantidad no coincide (alguien editó la solicitud mientras se
--     revisaba), «no coincide, recarga». Así nadie confirma una lista vieja.
--   - La entrega NO exige que el inicio sea futuro: lo normal es entregar el
--     día del retiro, con la ventana ya empezada. Pero SÍ exige que la ventana
--     no haya terminado: después del fin, sus reservas ya no protegen las
--     unidades y otra solicitud puede tenerlas (hay que editar las fechas).
--     Tampoco cambia las reservas: si se entrega ANTES del inicio, la unidad
--     sale antes de que su reserva empiece (ver P15 en docs/preguntas-abiertas.md).
--   - La devolución desactiva las reservas de la solicitud (como un rechazo):
--     desde ese momento sus unidades quedan libres para otras solicitudes.
--   - private.vencer_pendientes solo toca `pendiente`: una solicitud en
--     préstamo nunca vence sola.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('private.exigir_admin()') is null then
    raise exception 'Falta 04_reservas.sql: ejecútalo antes que este script.';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'requests'
                    and column_name = 'returned_at')
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'admin_requests'
                       and column_name = 'returned_at')
     or not exists (select 1 from pg_constraint c
                     where c.conname = 'email_outbox_kind_check'
                       and pg_get_constraintdef(c.oid) like '%request_delivered%') then
    raise exception 'Falta la versión nueva de 04_reservas.sql (entrega y devolución): vuelve a pegarlo completo antes que este script.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 2. El checklist marcado coincide con los ítems de la solicitud
-- ---------------------------------------------------------------------
-- Sin SECURITY DEFINER: solo la llaman deliver_request y return_request, que
-- ya validaron el rol. p_que: 'la entrega' o 'la devolución' (para el mensaje).
-- Firma anterior (lista de product_id sin cantidad): se borra si existe.
drop function if exists private.exigir_checklist(bigint, bigint[], text);
create or replace function private.exigir_checklist(p_req_id bigint, p_marcados jsonb, p_que text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_marcados is null or jsonb_typeof(p_marcados) <> 'array' or jsonb_array_length(p_marcados) = 0 then
    raise exception 'Marca todos los equipos antes de confirmar %.', p_que using errcode = '22023';
  end if;
  -- Forma: objetos con product_id y quantity enteros, sin productos repetidos.
  if jsonb_array_length(p_marcados) > 1000
     or exists (select 1 from jsonb_array_elements(p_marcados) e
                 where jsonb_typeof(e) <> 'object'
                    or jsonb_typeof(e -> 'product_id') is distinct from 'number'
                    or jsonb_typeof(e -> 'quantity') is distinct from 'number'
                    or (e ->> 'product_id') !~ '^[0-9]{1,18}$'
                    or (e ->> 'quantity') !~ '^[0-9]{1,9}$')
     or (select count(distinct e ->> 'product_id') from jsonb_array_elements(p_marcados) e)
        <> jsonb_array_length(p_marcados) then
    raise exception 'La lista marcada no coincide con los equipos de la solicitud. Recarga e inténtalo de nuevo.'
      using errcode = '22023';
  end if;
  -- Sobra un producto o una cantidad no coincide: la solicitud cambió.
  if exists (select 1 from jsonb_array_elements(p_marcados) e
              where not exists (select 1 from public.request_items ri
                                 where ri.request_id = p_req_id
                                   and ri.product_id = (e ->> 'product_id')::bigint
                                   and ri.quantity = (e ->> 'quantity')::integer)) then
    raise exception 'La lista marcada no coincide con los equipos de la solicitud. Recarga e inténtalo de nuevo.'
      using errcode = '22023';
  end if;
  -- Falta marcar un producto de la solicitud.
  if exists (select 1 from public.request_items ri
              where ri.request_id = p_req_id
                and not exists (select 1 from jsonb_array_elements(p_marcados) e
                                 where (e ->> 'product_id')::bigint = ri.product_id)) then
    raise exception 'Marca todos los equipos antes de confirmar %.', p_que using errcode = '22023';
  end if;
end;
$$;

-- Nombre que se muestra del administrador: su nombre o, si no tiene, su correo.
create or replace function private.nombre_visible(p_uid uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(nullif(btrim(p.full_name), ''), p.email) from public.profiles p where p.id = p_uid;
$$;

-- ---------------------------------------------------------------------
-- 3. RPC del administrador
-- ---------------------------------------------------------------------

-- Firmas anteriores (lista de product_id sin cantidad): se borran si existen.
drop function if exists public.deliver_request(bigint, bigint[]);
drop function if exists public.return_request(bigint, bigint[]);

-- Entrega (CA-10.2): `aprobada` → `en_prestamo`, con todo el checklist marcado.
-- p_checked_items: [{"product_id": 10, "quantity": 2}, …], los ítems marcados.
create or replace function public.deliver_request(p_id bigint, p_checked_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.exigir_admin();
  v_req     public.requests;
  v_ahora   timestamptz := now();
  v_nombre  text;
  v_correo  text;
  v_items   jsonb;
begin
  -- Bloquea la solicitud: una entrega y una edición, aprobación o devolución de
  -- la misma solicitud van una detrás de otra.
  select * into v_req from public.requests r where r.id = p_id for update;
  if not found then
    raise exception 'No encontramos esa solicitud.' using errcode = 'P0002';
  end if;
  if v_req.status <> 'aprobada' then
    raise exception 'La solicitud está «%» y no se puede entregar.', v_req.status
      using errcode = '22023';
  end if;
  -- Después del fin sus reservas ya no cubren las unidades: otra solicitud
  -- puede tenerlas. Primero se editan las fechas (edit_request).
  if v_ahora >= v_req.end_at then
    raise exception 'La ventana de esta solicitud ya terminó. Edita sus fechas antes de entregarla.'
      using errcode = '22023';
  end if;

  perform private.exigir_checklist(p_id, p_checked_items, 'la entrega');

  update public.requests r
     set status = 'en_prestamo', delivered_by = v_uid, delivered_at = v_ahora
   where r.id = p_id;

  select coalesce(jsonb_agg(jsonb_build_object('product_id', ri.product_id,
                                               'product', p.name,
                                               'quantity', ri.quantity) order by p.name), '[]'::jsonb)
    into v_items
    from public.request_items ri
    join public.products p on p.id = ri.product_id
   where ri.request_id = p_id;

  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (v_uid, 'request_delivered', 'requests', p_id::text,
          jsonb_build_object('desde', 'aprobada', 'hacia', 'en_prestamo',
                             'delivered_at', v_ahora,
                             'antes_del_inicio', v_ahora < v_req.start_at,
                             'items', v_items));

  -- Aviso a la persona (sin unidades concretas ni series).
  select p.email into v_correo from public.profiles p where p.id = v_req.user_id;
  insert into public.email_outbox (kind, to_email, payload)
  values ('request_delivered', v_correo,
          jsonb_build_object('request_id', p_id, 'delivered_at', v_ahora,
                             'start_at', v_req.start_at, 'end_at', v_req.end_at,
                             'items', v_items));

  -- Lo que quedó registrado: con esto se arma el comprobante en PDF (CA-10.3).
  v_nombre := private.nombre_visible(v_uid);
  return jsonb_build_object('ok', true, 'request_id', p_id, 'status', 'en_prestamo',
                            'delivered_by', v_uid, 'delivered_by_name', v_nombre,
                            'delivered_at', v_ahora,
                            'start_at', v_req.start_at, 'end_at', v_req.end_at,
                            'items', v_items);
end;
$$;

-- Devolución (CA-10.4): `en_prestamo` → `devuelta`, con todo el checklist
-- marcado. Libera las unidades desde este momento.
create or replace function public.return_request(p_id bigint, p_checked_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := private.exigir_admin();
  v_req       public.requests;
  v_ahora     timestamptz := now();
  v_nombre    text;
  v_series    integer;
  v_lotes     integer;
begin
  select * into v_req from public.requests r where r.id = p_id for update;
  if not found then
    raise exception 'No encontramos esa solicitud.' using errcode = 'P0002';
  end if;
  if v_req.status <> 'en_prestamo' then
    raise exception 'La solicitud está «%» y no se puede recibir.', v_req.status
      using errcode = '22023';
  end if;

  perform private.exigir_checklist(p_id, p_checked_items, 'la devolución');

  update public.requests r
     set status = 'devuelta', returned_by = v_uid, returned_at = v_ahora
   where r.id = p_id;

  -- Libera las unidades (igual que reject_request): las reservas quedan como
  -- historial, inactivas, y dejan de contar para EXCLUDE y para los lotes.
  with x as (
    update public.asset_reservations ar set active = false
     where ar.request_id = p_id and ar.active
    returning 1
  ) select count(*)::integer into v_series from x;
  with x as (
    update public.stock_reservations sr set active = false
     where sr.request_id = p_id and sr.active
    returning sr.quantity
  ) select coalesce(sum(x.quantity), 0)::integer into v_lotes from x;

  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (v_uid, 'request_returned', 'requests', p_id::text,
          jsonb_build_object('desde', 'en_prestamo', 'hacia', 'devuelta',
                             'returned_at', v_ahora,
                             'despues_del_fin', v_ahora > v_req.end_at,
                             'unidades_liberadas', v_series + v_lotes,
                             'items', (select coalesce(jsonb_agg(jsonb_build_object(
                                                 'product_id', ri.product_id,
                                                 'quantity', ri.quantity) order by ri.product_id), '[]'::jsonb)
                                         from public.request_items ri where ri.request_id = p_id)));

  v_nombre := private.nombre_visible(v_uid);
  return jsonb_build_object('ok', true, 'request_id', p_id, 'status', 'devuelta',
                            'returned_by', v_uid, 'returned_by_name', v_nombre,
                            'returned_at', v_ahora);
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Permisos: solo authenticated ejecuta las RPC; el rol se valida dentro
--    (CA-10.5). La función privada no la ejecuta nadie desde la Data API.
-- ---------------------------------------------------------------------
revoke all on function
  private.exigir_checklist(bigint, jsonb, text),
  private.nombre_visible(uuid)
from public, anon, authenticated;

revoke all on function
  public.deliver_request(bigint, jsonb),
  public.return_request(bigint, jsonb)
from public, anon;
grant execute on function
  public.deliver_request(bigint, jsonb),
  public.return_request(bigint, jsonb)
to authenticated;

commit;
