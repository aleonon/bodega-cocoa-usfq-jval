-- =====================================================================
--  07b_calificaciones.sql · Bodega COCOA 2.0 · CA-8.2, CA-8.3, CA-8.5, CA-8.6 (spec 02)
--  Se ejecuta DESPUÉS de 03_cuentas.sql (necesita private.caracteres_visibles). Idempotente:
--  `create ... if not exists`, `create or replace function` y políticas que se recrean.
--
--  Contenido:
--   1. account_ratings: calificación de 1 a 5 estrellas, observación opcional y
--      motivos rápidos (CA-8.2).
--   2. account_sanctions: multas y sanciones, vigente → cumplida (CA-8.3).
--   3. RPC del administrador: admin_calificar_cuenta, admin_registrar_sancion,
--      admin_cumplir_sancion, admin_historial_cuenta, admin_promedios_calificacion.
--
--  Solo el administrador lee o escribe esto: la persona evaluada NO ve nada (CA-8.2).
--  Calificar o sancionar NO cambia el estado de la cuenta ni bloquea reservas
--  (CA-8.3): bloquear es disable_account (03).
-- =====================================================================

begin;

do $$
begin
  if to_regprocedure('private.caracteres_visibles(text)') is null or to_regclass('public.profiles') is null then
    raise exception 'Falta 03_cuentas.sql (versión con private.caracteres_visibles): ejecútalo antes que este script.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Tablas
-- ---------------------------------------------------------------------
create table if not exists public.account_ratings (
  id             bigint generated always as identity primary key,
  profile_id     uuid not null references public.profiles (id) on delete cascade,
  stars          smallint not null check (stars between 1 and 5),
  -- Opcional (solo estrellas). Si se escribe: de 5 a 500 caracteres visibles (CA-8.6).
  observation    text check (observation is null
                             or (private.caracteres_visibles(observation) >= 5
                                 and char_length(observation) <= 500)),
  quick_reasons  text[] not null default '{}'::text[]
                 check (quick_reasons <@ array['retraso', 'dano', 'accesorio_faltante',
                                               'incumplimiento_normas', 'trato']::text[]),
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now()
);
create index if not exists account_ratings_profile_idx on public.account_ratings (profile_id);

create table if not exists public.account_sanctions (
  id           bigint generated always as identity primary key,
  profile_id   uuid not null references public.profiles (id) on delete cascade,
  kind         text not null check (kind in ('multa', 'sancion')),
  description  text not null check (private.caracteres_visibles(description) >= 5
                                    and char_length(description) <= 500),
  amount_usd   numeric(10, 2) check (amount_usd is null or amount_usd >= 0),
  status       text not null default 'vigente' check (status in ('vigente', 'cumplida')),
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  resolved_by  uuid references public.profiles (id) on delete set null,
  resolved_at  timestamptz,
  constraint account_sanctions_cumplida check ((status = 'cumplida') = (resolved_at is not null))
);
create index if not exists account_sanctions_profile_idx on public.account_sanctions (profile_id);

-- ---------------------------------------------------------------------
-- 2. RLS y GRANT explícitos: solo el administrador lee; nadie escribe directo.
-- ---------------------------------------------------------------------
alter table public.account_ratings   enable row level security;
alter table public.account_sanctions enable row level security;
revoke all on table public.account_ratings, public.account_sanctions from public, anon, authenticated;
revoke all on sequence public.account_ratings_id_seq, public.account_sanctions_id_seq
  from public, anon, authenticated;
grant select on table public.account_ratings, public.account_sanctions to authenticated;

drop policy if exists "administrador: leer calificaciones" on public.account_ratings;
create policy "administrador: leer calificaciones" on public.account_ratings
  for select to authenticated using ((select private.is_admin()));
drop policy if exists "administrador: leer sanciones" on public.account_sanctions;
create policy "administrador: leer sanciones" on public.account_sanctions
  for select to authenticated using ((select private.is_admin()));

-- ---------------------------------------------------------------------
-- 3. RPC del administrador
-- ---------------------------------------------------------------------

-- Califica una cuenta (CA-8.2). Devuelve el id de la calificación.
create or replace function public.admin_calificar_cuenta(
  p_id uuid, p_estrellas integer, p_observacion text default null, p_motivos text[] default '{}'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  v_obs    text := nullif(btrim(coalesce(p_observacion, '')), '');
  v_motivos text[] := coalesce(p_motivos, '{}'::text[]);
  v_nuevo  bigint;
begin
  if v_actor is null then
    raise exception 'Necesitas iniciar sesión.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_actor
                   and p.user_type = 'administrador' and p.status = 'habilitado') then
    raise exception 'Solo un administrador de COCOA puede hacer esto.' using errcode = '42501';
  end if;
  if p_id = v_actor then
    raise exception 'No puedes calificar ni sancionar tu propia cuenta.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_id) then
    raise exception 'No encontramos esa cuenta.' using errcode = 'P0002';
  end if;
  if p_estrellas is null or p_estrellas not between 1 and 5 then
    raise exception 'Elige de 1 a 5 estrellas.' using errcode = '22023';
  end if;
  -- Observación opcional; si tiene algo pero solo espacios o tabuladores, cuenta como vacía
  -- y se rechaza (CA-8.6): no se guarda en silencio una observación «en blanco».
  if p_observacion is not null and p_observacion <> '' and private.caracteres_visibles(p_observacion) < 5 then
    raise exception 'Escribe una observación de al menos 5 caracteres o déjala vacía.' using errcode = '22023';
  end if;
  if v_obs is not null and char_length(v_obs) > 500 then
    raise exception 'La observación no puede pasar de 500 caracteres.' using errcode = '22023';
  end if;
  if not (v_motivos <@ array['retraso', 'dano', 'accesorio_faltante', 'incumplimiento_normas', 'trato']::text[]) then
    raise exception 'Hay un motivo rápido que no existe.' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct m order by m), '{}'::text[]) into v_motivos from unnest(v_motivos) m;

  insert into public.account_ratings (profile_id, stars, observation, quick_reasons, created_by)
  values (p_id, p_estrellas, v_obs, v_motivos, v_actor)
  returning id into v_nuevo;

  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (v_actor, 'rate_account', 'profiles', p_id::text,
          jsonb_build_object('rating_id', v_nuevo, 'estrellas', p_estrellas, 'motivos', to_jsonb(v_motivos)));
  return v_nuevo;
end;
$$;

-- Registra una multa o sanción (CA-8.3). No cambia el estado de la cuenta.
create or replace function public.admin_registrar_sancion(
  p_id uuid, p_tipo text, p_descripcion text, p_monto numeric default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_desc  text := btrim(coalesce(p_descripcion, ''));
  v_nuevo bigint;
begin
  if v_actor is null then
    raise exception 'Necesitas iniciar sesión.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_actor
                   and p.user_type = 'administrador' and p.status = 'habilitado') then
    raise exception 'Solo un administrador de COCOA puede hacer esto.' using errcode = '42501';
  end if;
  if p_id = v_actor then
    raise exception 'No puedes calificar ni sancionar tu propia cuenta.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_id) then
    raise exception 'No encontramos esa cuenta.' using errcode = 'P0002';
  end if;
  if p_tipo is null or p_tipo not in ('multa', 'sancion') then
    raise exception 'Elige si es una multa o una sanción.' using errcode = '22023';
  end if;
  if private.caracteres_visibles(p_descripcion) < 5 then
    raise exception 'Escribe una descripción de al menos 5 caracteres.' using errcode = '22023';
  end if;
  if char_length(v_desc) > 500 then
    raise exception 'La descripción no puede pasar de 500 caracteres.' using errcode = '22023';
  end if;
  if p_monto is not null and p_monto < 0 then
    raise exception 'El monto no puede ser negativo.' using errcode = '22023';
  end if;
  -- Sin redondeo silencioso: 99999999.995 no se convierte en otro monto (CA-8.3).
  if p_monto is not null and p_monto <> round(p_monto, 2) then
    raise exception 'El monto puede tener como máximo 2 decimales.' using errcode = '22023';
  end if;
  if p_monto is not null and p_monto > 99999.99 then
    raise exception 'El monto no puede pasar de 99999.99 dólares.' using errcode = '22023';
  end if;

  insert into public.account_sanctions (profile_id, kind, description, amount_usd, created_by)
  values (p_id, p_tipo, v_desc, p_monto, v_actor)
  returning id into v_nuevo;

  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (v_actor, 'register_sanction', 'profiles', p_id::text,
          jsonb_build_object('sanction_id', v_nuevo, 'tipo', p_tipo, 'monto_usd', p_monto::numeric(10, 2)));
  return v_nuevo;
end;
$$;

-- vigente → cumplida (CA-8.3).
create or replace function public.admin_cumplir_sancion(p_sancion bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  v_perfil uuid;
begin
  if v_actor is null then
    raise exception 'Necesitas iniciar sesión.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_actor
                   and p.user_type = 'administrador' and p.status = 'habilitado') then
    raise exception 'Solo un administrador de COCOA puede hacer esto.' using errcode = '42501';
  end if;

  update public.account_sanctions s
     set status = 'cumplida', resolved_by = v_actor, resolved_at = now()
   where s.id = p_sancion and s.status = 'vigente'
  returning s.profile_id into v_perfil;
  if not found then
    if exists (select 1 from public.account_sanctions s where s.id = p_sancion) then
      raise exception 'Esa sanción ya estaba marcada como cumplida.' using errcode = '22023';
    end if;
    raise exception 'No encontramos esa sanción.' using errcode = 'P0002';
  end if;

  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (v_actor, 'resolve_sanction', 'profiles', v_perfil::text,
          jsonb_build_object('sanction_id', p_sancion));
end;
$$;

-- Historial de una persona: calificaciones y sanciones, de la más reciente a la más
-- antigua, con el nombre de quien las registró. Es una lectura: no deja audit_log.
create or replace function public.admin_historial_cuenta(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Necesitas iniciar sesión.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_actor
                   and p.user_type = 'administrador' and p.status = 'habilitado') then
    raise exception 'Solo un administrador de COCOA puede hacer esto.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'calificaciones', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'estrellas', r.stars, 'observacion', r.observation,
               'motivos', to_jsonb(r.quick_reasons), 'autor', a.full_name, 'fecha', r.created_at)
             order by r.created_at desc, r.id desc)
        from public.account_ratings r
        left join public.profiles a on a.id = r.created_by
       where r.profile_id = p_id), '[]'::jsonb),
    'sanciones', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'tipo', s.kind, 'descripcion', s.description, 'monto_usd', s.amount_usd,
               'estado', s.status, 'autor', a.full_name, 'fecha', s.created_at,
               'cumplida_por', c.full_name, 'cumplida_el', s.resolved_at)
             order by s.created_at desc, s.id desc)
        from public.account_sanctions s
        left join public.profiles a on a.id = s.created_by
        left join public.profiles c on c.id = s.resolved_by
       where s.profile_id = p_id), '[]'::jsonb)
  );
end;
$$;

-- Promedio de estrellas por persona (para la lista de cuentas).
create or replace function public.admin_promedios_calificacion()
returns table (profile_id uuid, promedio numeric, total integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null then
    raise exception 'Necesitas iniciar sesión.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = auth.uid()
                   and p.user_type = 'administrador' and p.status = 'habilitado') then
    raise exception 'Solo un administrador de COCOA puede hacer esto.' using errcode = '42501';
  end if;
  return query
    select r.profile_id, round(avg(r.stars), 1), count(*)::integer
      from public.account_ratings r
     group by r.profile_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Permisos de ejecución
-- ---------------------------------------------------------------------
revoke all on function
  public.admin_calificar_cuenta(uuid, integer, text, text[]),
  public.admin_registrar_sancion(uuid, text, text, numeric),
  public.admin_cumplir_sancion(bigint),
  public.admin_historial_cuenta(uuid),
  public.admin_promedios_calificacion()
from public, anon;
grant execute on function
  public.admin_calificar_cuenta(uuid, integer, text, text[]),
  public.admin_registrar_sancion(uuid, text, text, numeric),
  public.admin_cumplir_sancion(bigint),
  public.admin_historial_cuenta(uuid),
  public.admin_promedios_calificacion()
to authenticated;

commit;
