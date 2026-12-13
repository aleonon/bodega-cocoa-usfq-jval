-- =====================================================================
--  03_cuentas.sql · Bodega COCOA 2.0 · CA-1.1 a CA-1.7
--  Se ejecuta DESPUÉS de 02_seguridad_catalogo.sql, en Supabase > SQL Editor.
--  Idempotente y sin perder datos: `create ... if not exists`,
--  `create or replace function`, `create or replace trigger` y políticas que se
--  recrean. No borra filas.
--
--  Contenido:
--   1. Esquema `private` (NO se expone a la Data API) con las funciones auxiliares.
--   2. Tablas: allowed_email_domains, admin_emails, profiles, audit_log, email_outbox.
--   3. Hook «Before User Created»: public.hook_restrict_signup_by_email_domain.
--   4. Triggers sobre auth.users: crear el perfil y, al confirmar el código, pasar a
--      «pendiente» (o promover / habilitar y anular la contraseña temporal).
--   5. RLS, GRANT explícitos y el trigger que protege status y user_type.
--   6. RPC del administrador: approve_account, reject_account, disable_account, enable_account.
--
--  Ciclo de una cuenta: sin_verificar → pendiente → habilitado | rechazado | deshabilitado.
--  Autenticarse NO equivale a poder reservar: solo `habilitado` reserva.
--  Los permisos NUNCA salen de user_metadata: de ahí solo se toman full_name y career.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Esquema privado (no agregarlo a «Exposed schemas» de la Data API)
-- ---------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
-- authenticated necesita USAGE para que las políticas puedan llamar a
-- private.is_admin(); como el esquema no está expuesto, no hay RPC directa.
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------
-- 2. Tablas
-- ---------------------------------------------------------------------

-- Dominios de correo permitidos y el tipo de usuario que corresponde a cada uno.
create table if not exists public.allowed_email_domains (
  domain     text primary key check (domain = lower(btrim(domain)) and domain <> ''),
  user_type  text not null check (user_type in ('estudiante', 'docente_personal'))
);
insert into public.allowed_email_domains (domain, user_type) values
  ('estud.usfq.edu.ec', 'estudiante'),
  ('usfq.edu.ec',       'docente_personal')
on conflict (domain) do nothing;

-- Correos de los administradores. Se cargan desde el SQL Editor
-- (ver 03b_admins.ejemplo.sql); el cliente no tiene ningún acceso.
create table if not exists public.admin_emails (
  email       text primary key check (email = lower(btrim(email)) and email like '_%@_%'),
  created_at  timestamptz not null default now()
);

-- Perfil de cada persona registrada. Lo crea un trigger, nunca el cliente.
create table if not exists public.profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  email             text not null unique check (email = lower(email)),
  full_name         text check (char_length(full_name) <= 120),
  career            text check (char_length(career) <= 120),
  user_type         text not null
                    check (user_type in ('estudiante', 'docente_personal', 'administrador')),
  status            text not null default 'sin_verificar'
                    check (status in ('sin_verificar', 'pendiente', 'habilitado',
                                      'rechazado', 'deshabilitado')),
  rejection_reason  text check (rejection_reason is null
                                or char_length(btrim(rejection_reason)) between 5 and 500),
  reviewed_by       uuid references public.profiles (id) on delete set null,
  reviewed_at       timestamptz,
  created_at        timestamptz not null default now()
);

-- Auditoría de acciones sensibles. Solo la escriben funciones; nadie la edita.
create table if not exists public.audit_log (
  id            bigint generated always as identity primary key,
  actor_id      uuid,                    -- null = acción del sistema (trigger)
  action        text not null,
  target_table  text not null,
  target_id     text not null,
  details       jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

-- Bandeja de salida de correos. Aquí NO se envía nada: otro proceso la leerá.
create table if not exists public.email_outbox (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('account_pending', 'account_approved',
                                            'account_rejected', 'account_disabled')),
  to_email    text,
  to_role     text check (to_role in ('administradores')),
  payload     jsonb not null default '{}'::jsonb,
  status      text not null default 'pendiente'
              check (status in ('pendiente', 'enviado', 'fallido')),
  attempts    integer not null default 0,
  last_error  text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  constraint email_outbox_un_destinatario check (num_nonnulls(to_email, to_role) = 1)
);

-- ---------------------------------------------------------------------
-- 3. Funciones auxiliares (privadas)
-- ---------------------------------------------------------------------

-- ¿La persona que llama es administradora habilitada?
create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
     where p.id = (select auth.uid())
       and p.user_type = 'administrador'
       and p.status = 'habilitado'
  );
$$;

-- ¿La persona que llama tiene la cuenta habilitada (puede reservar)?
create or replace function private.is_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
     where p.id = (select auth.uid())
       and p.status = 'habilitado'
  );
$$;

-- Tipo de usuario según el correo, o null si el correo no es válido.
-- Reglas: exactamente un «@», parte local no vacía y sin «+», dominio exacto.
create or replace function private.tipo_por_correo(p_correo text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_correo text := lower(btrim(coalesce(p_correo, '')));
  v_partes text[] := string_to_array(v_correo, '@');
  v_tipo   text;
begin
  if coalesce(array_length(v_partes, 1), 0) <> 2
     or v_partes[1] = '' or strpos(v_partes[1], '+') > 0 then
    return null;
  end if;
  select d.user_type into v_tipo
    from public.allowed_email_domains d
   where d.domain = v_partes[2];
  return v_tipo;
end;
$$;

-- CA-8.6: cuántos caracteres VISIBLES tiene un texto. btrim no quita tabuladores ni
-- saltos de línea; aquí se quitan también controles, espacios Unicode, caracteres de
-- ancho cero, de formato y de relleno (no depende del locale). La usan reject_account,
-- disable_account y 07b_calificaciones.sql. En el cliente, la misma lista está en
-- client/src/utils/texto.ts (caracteresVisibles). reject_request (04) tiene su copia.
create or replace function private.caracteres_visibles(p_texto text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select char_length(regexp_replace(coalesce(p_texto, ''),
    '[\s\u0001-\u001f\u007f-\u00a0\u00ad\u034f\u115f-\u1160\u1680\u17b4-\u17b5\u180e\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0\U000e0000-\U000e007f]', '', 'g'));
$$;

-- ---------------------------------------------------------------------
-- 4. Hook «Before User Created» (lo llama Supabase Auth como supabase_auth_admin)
--    Escrito desde cero: no copia el ejemplo de la documentación.
-- ---------------------------------------------------------------------
create or replace function public.hook_restrict_signup_by_email_domain(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_correo  text := lower(btrim(coalesce(event -> 'user' ->> 'email', '')));
  v_partes  text[] := string_to_array(v_correo, '@');
begin
  if coalesce(array_length(v_partes, 1), 0) = 2
     and v_partes[1] <> ''
     and strpos(v_partes[1], '+') = 0
     and exists (select 1 from public.allowed_email_domains d where d.domain = v_partes[2])
  then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object(
    'error', jsonb_build_object(
      'message',   'Usa tu correo USFQ (…@estud.usfq.edu.ec o …@usfq.edu.ec).',
      'http_code', 403
    )
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Triggers sobre auth.users
-- ---------------------------------------------------------------------

-- Al confirmar el correo: admin_emails → administrador habilitado; preautorizado
-- (07) → habilitado; cualquier otro → pendiente y aviso a los administradores.
--
-- Regla anti «toma previa» (seguridad, sin id propio en la spec): Supabase Auth le pone una contraseña temporal
-- aleatoria a toda cuenta nueva creada con código, así que «no tener contraseña» no
-- sirve para reconocerlas. La promoción y la preautorización se aplican SOLO cuando
-- la persona confirma su correo (p_por_codigo = true): el trigger BEFORE de abajo
-- anula la contraseña en esa misma operación, para que nadie que haya registrado
-- antes el correo con una contraseña suya conserve el acceso. Una cuenta creada ya
-- confirmada CON contraseña (p. ej. desde el panel) entra con p_por_codigo = false y
-- sigue la aprobación manual. Devuelve true si promovió o habilitó la cuenta.
drop function if exists private.aplicar_confirmacion(uuid);  -- firma anterior
create or replace function private.aplicar_confirmacion(p_id uuid, p_por_codigo boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_correo        text;
  v_estado        text;
  v_es_admin      boolean;
  v_nombre_pre    text;
  v_preautorizada integer := 0;
begin
  select p.email, p.status into v_correo, v_estado
    from public.profiles p where p.id = p_id for update;
  if not found or v_estado <> 'sin_verificar' then
    return false;  -- ya se procesó: no repetir
  end if;

  v_es_admin := exists (select 1 from public.admin_emails a where a.email = v_correo);

  -- Preautorización (07_cuentas_admin.sql, CA-8.1): si el administrador creó la cuenta
  -- para este correo y sigue vigente (ni usada ni revocada), la cuenta nace habilitada
  -- con el nombre dado. La tabla es del 07: con to_regclass y EXECUTE, si el 07 no
  -- está aplicado este script funciona igual. Un correo de admin_emails nunca entra
  -- aquí: sigue por la promoción a administrador de abajo.
  if p_por_codigo and not v_es_admin
     and to_regclass('public.preauthorized_emails') is not null then
    execute 'update public.preauthorized_emails
                set used_at = now()
              where email = $1 and used_at is null and revoked_at is null
             returning full_name'
      into v_nombre_pre using v_correo;
    get diagnostics v_preautorizada = row_count;
  end if;
  if v_preautorizada = 1 then
    update public.profiles
       set status = 'habilitado',
           full_name = coalesce(nullif(left(v_nombre_pre, 120), ''), full_name),
           reviewed_at = now()
     where id = p_id;
    insert into public.audit_log (actor_id, action, target_table, target_id, details)
    values (null, 'preauthorized_first_login', 'profiles', p_id::text,
            jsonb_build_object('desde', 'sin_verificar', 'hacia', 'habilitado', 'email', v_correo));
    return true;
  end if;

  if v_es_admin and p_por_codigo then
    update public.profiles
       set user_type = 'administrador', status = 'habilitado', reviewed_at = now()
     where id = p_id;
    insert into public.audit_log (actor_id, action, target_table, target_id, details)
    values (null, 'admin_bootstrap', 'profiles', p_id::text,
            jsonb_build_object('motivo', 'correo en admin_emails'));
    return true;
  end if;

  update public.profiles set status = 'pendiente' where id = p_id;
  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (null, 'account_verified', 'profiles', p_id::text,
          jsonb_build_object('desde', 'sin_verificar', 'hacia', 'pendiente',
            'admin_no_promovido', v_es_admin));
  insert into public.email_outbox (kind, to_role, payload)
  values ('account_pending', 'administradores',
          jsonb_build_object('profile_id', p_id, 'email', v_correo));
  return false;
end;
$$;

-- Tras insertar en auth.users: crea el perfil.
create or replace function private.crear_perfil()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tipo text := private.tipo_por_correo(new.email);
begin
  -- Segunda barrera por si el hook estuviera desactivado.
  if v_tipo is null then
    raise exception 'Usa tu correo USFQ (…@estud.usfq.edu.ec o …@usfq.edu.ec).'
      using errcode = '42501';
  end if;

  insert into public.profiles (id, email, full_name, career, user_type)
  values (
    new.id,
    lower(btrim(new.email)),
    nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120), ''),
    nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'career', '')), 120), ''),
    v_tipo
  )
  on conflict (id) do nothing;

  -- Usuarios creados ya confirmados (p. ej. desde el panel). Nadie confirmó un código:
  -- solo cuentan como «por código» si se crearon SIN contraseña (nadie la conoce). Con
  -- contraseña, la cuenta sigue la aprobación manual.
  if new.email_confirmed_at is not null then
    perform private.aplicar_confirmacion(new.id, coalesce(new.encrypted_password, '') = '');
  end if;
  return new;
end;
$$;

-- Al confirmar el correo con el código (email_confirmed_at pasa de nulo a no nulo).
-- Es BEFORE UPDATE: si la cuenta se promueve o se habilita, la contraseña se anula en
-- la MISMA fila y la MISMA operación de Supabase Auth (sin un segundo UPDATE sobre
-- auth.users, así que no hay recursión ni un instante con la contraseña vieja).
create or replace function private.al_confirmar_correo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.aplicar_confirmacion(new.id, true) then
    if coalesce(new.encrypted_password, '') <> '' then
      new.encrypted_password := '';
      insert into public.audit_log (actor_id, action, target_table, target_id, details)
      values (null, 'password_cleared_on_confirm', 'auth.users', new.id::text, '{}'::jsonb);
    end if;
  end if;
  return new;
end;
$$;

-- Antes de cambiar el correo en auth.users: el nuevo también debe ser USFQ.
-- Sin esto, una cuenta aprobada podría cambiar su correo a otro dominio (el hook
-- «Before User Created» solo actúa en el alta) y seguir habilitada.
create or replace function private.al_cambiar_correo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tipo text := private.tipo_por_correo(new.email);
begin
  if v_tipo is null then
    raise exception 'Usa tu correo USFQ (…@estud.usfq.edu.ec o …@usfq.edu.ec).'
      using errcode = '42501';
  end if;
  update public.profiles p
     set email     = lower(btrim(new.email)),
         user_type = case when p.user_type = 'administrador' then p.user_type else v_tipo end
   where p.id = new.id;
  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (null, 'email_changed', 'profiles', new.id::text,
          jsonb_build_object('antes', old.email, 'despues', lower(btrim(new.email))));
  return new;
end;
$$;

create or replace trigger cocoa_al_cambiar_correo
  before update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function private.al_cambiar_correo();

create or replace trigger cocoa_al_crear_usuario
  after insert on auth.users
  for each row execute function private.crear_perfil();

-- Antes era AFTER. CREATE OR REPLACE lo cambia a BEFORE sin DROP TRIGGER (que exigiría
-- ser dueño de auth.users; CREATE OR REPLACE solo pide el privilegio TRIGGER).
create or replace trigger cocoa_al_confirmar_correo
  before update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function private.al_confirmar_correo();

-- ---------------------------------------------------------------------
-- 6. Protecciones en profiles y audit_log
-- ---------------------------------------------------------------------

-- Bloquea cambios de campos administrativos hechos directamente por el cliente.
-- Dentro de las RPC (security definer) current_user es el dueño de la función,
-- no `authenticated`, así que esta comprobación no se puede falsificar.
create or replace function private.proteger_perfil()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and (
       new.id               is distinct from old.id
    or new.email            is distinct from old.email
    or new.user_type        is distinct from old.user_type
    or new.status           is distinct from old.status
    or new.rejection_reason is distinct from old.rejection_reason
    or new.reviewed_by      is distinct from old.reviewed_by
    or new.reviewed_at      is distinct from old.reviewed_at
    or new.created_at       is distinct from old.created_at
  ) then
    raise exception 'No puedes cambiar el estado ni el tipo de tu cuenta.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace trigger cocoa_proteger_perfil
  before update on public.profiles
  for each row execute function private.proteger_perfil();

create or replace function private.audit_log_inmutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'El registro de auditoría no se puede modificar ni borrar.'
    using errcode = '42501';
end;
$$;

create or replace trigger cocoa_audit_log_inmutable
  before update or delete on public.audit_log
  for each row execute function private.audit_log_inmutable();

create or replace trigger cocoa_audit_log_sin_truncate
  before truncate on public.audit_log
  for each statement execute function private.audit_log_inmutable();

-- ---------------------------------------------------------------------
-- 7. RLS y GRANT explícitos
-- ---------------------------------------------------------------------
alter table public.allowed_email_domains enable row level security;
alter table public.admin_emails          enable row level security;
alter table public.profiles              enable row level security;
alter table public.audit_log             enable row level security;
alter table public.email_outbox          enable row level security;

revoke all on table
  public.allowed_email_domains, public.admin_emails, public.profiles,
  public.audit_log, public.email_outbox
from public, anon, authenticated;
revoke all on sequence public.audit_log_id_seq, public.email_outbox_id_seq
from public, anon, authenticated;

-- El hook corre como supabase_auth_admin y solo lee los dominios.
grant select on table public.allowed_email_domains to supabase_auth_admin;
drop policy if exists "auth lee dominios" on public.allowed_email_domains;
create policy "auth lee dominios" on public.allowed_email_domains
  for select to supabase_auth_admin using (true);

-- profiles: leer la propia fila (o todas si es administrador); editar solo
-- full_name y career de la propia fila. Sin INSERT ni DELETE.
grant select on table public.profiles to authenticated;
grant update (full_name, career) on table public.profiles to authenticated;

drop policy if exists "perfil propio: leer" on public.profiles;
create policy "perfil propio: leer" on public.profiles
  for select to authenticated using (id = (select auth.uid()));

drop policy if exists "administrador: leer perfiles" on public.profiles;
create policy "administrador: leer perfiles" on public.profiles
  for select to authenticated using ((select private.is_admin()));

drop policy if exists "perfil propio: editar" on public.profiles;
create policy "perfil propio: editar" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- audit_log: solo lectura para administradores.
grant select on table public.audit_log to authenticated;
drop policy if exists "administrador: leer auditoría" on public.audit_log;
create policy "administrador: leer auditoría" on public.audit_log
  for select to authenticated using ((select private.is_admin()));

-- admin_emails y email_outbox: sin GRANT ni políticas para el cliente.

-- ---------------------------------------------------------------------
-- 8. RPC del administrador
-- ---------------------------------------------------------------------

-- Cambio de estado común. Lo llaman solo las RPC de abajo, que ya validaron
-- al administrador; aquí se vuelven a comprobar la transición y la cuenta propia.
create or replace function private.cambiar_estado_cuenta(
  p_actor   uuid,
  p_id      uuid,
  p_desde   text[],
  p_hacia   text,
  p_motivo  text,
  p_accion  text,
  p_correo  text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_perfil  public.profiles%rowtype;
  v_motivo  text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  if p_actor is null then
    raise exception 'Necesitas iniciar sesión.' using errcode = '42501';
  end if;
  if p_id = p_actor then
    raise exception 'No puedes cambiar el estado de tu propia cuenta.' using errcode = '42501';
  end if;

  select * into v_perfil from public.profiles where id = p_id for update;
  if not found then
    raise exception 'No encontramos esa cuenta.' using errcode = 'P0002';
  end if;
  if not (v_perfil.status = any (p_desde)) then
    raise exception 'La cuenta está «%» y no puede pasar a «%».', v_perfil.status, p_hacia
      using errcode = '22023';
  end if;

  update public.profiles
     set status           = p_hacia,
         rejection_reason = case when p_hacia in ('rechazado', 'deshabilitado') then v_motivo end,
         reviewed_by      = p_actor,
         reviewed_at      = now()
   where id = p_id;
  if not found then
    raise exception 'No se pudo actualizar la cuenta.' using errcode = 'P0001';
  end if;

  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (p_actor, p_accion, 'profiles', p_id::text,
          jsonb_build_object('desde', v_perfil.status, 'hacia', p_hacia, 'motivo', v_motivo));

  insert into public.email_outbox (kind, to_email, payload)
  values (p_correo, v_perfil.email,
          jsonb_build_object('profile_id', p_id, 'accion', p_accion, 'motivo', v_motivo));
end;
$$;

-- pendiente → habilitado
create or replace function public.approve_account(p_id uuid)
returns void
language plpgsql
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
  perform private.cambiar_estado_cuenta(v_actor, p_id, array['pendiente'], 'habilitado',
                                        null, 'approve_account', 'account_approved');
end;
$$;

-- pendiente → rechazado (motivo obligatorio, mínimo 5 caracteres)
create or replace function public.reject_account(p_id uuid, p_reason text)
returns void
language plpgsql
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
  -- CA-8.6: cuenta solo caracteres visibles (private.caracteres_visibles).
  if private.caracteres_visibles(p_reason) < 5 then
    raise exception 'Escribe un motivo de al menos 5 caracteres.' using errcode = '22023';
  end if;
  if char_length(btrim(p_reason)) > 500 then
    raise exception 'El motivo no puede pasar de 500 caracteres.' using errcode = '22023';
  end if;
  perform private.cambiar_estado_cuenta(v_actor, p_id, array['pendiente'], 'rechazado',
                                        p_reason, 'reject_account', 'account_rejected');
end;
$$;

-- habilitado → deshabilitado (motivo obligatorio, mínimo 5 caracteres)
create or replace function public.disable_account(p_id uuid, p_reason text)
returns void
language plpgsql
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
  -- CA-8.6: cuenta solo caracteres visibles, igual que reject_account.
  if private.caracteres_visibles(p_reason) < 5 then
    raise exception 'Escribe un motivo de al menos 5 caracteres.' using errcode = '22023';
  end if;
  if char_length(btrim(p_reason)) > 500 then
    raise exception 'El motivo no puede pasar de 500 caracteres.' using errcode = '22023';
  end if;
  perform private.cambiar_estado_cuenta(v_actor, p_id, array['habilitado'], 'deshabilitado',
                                        p_reason, 'disable_account', 'account_disabled');
end;
$$;

-- deshabilitado | rechazado → habilitado
create or replace function public.enable_account(p_id uuid)
returns void
language plpgsql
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
  perform private.cambiar_estado_cuenta(v_actor, p_id, array['deshabilitado', 'rechazado'],
                                        'habilitado', null, 'enable_account', 'account_approved');
end;
$$;

-- ---------------------------------------------------------------------
-- 9. Permisos de ejecución (por defecto PUBLIC puede ejecutar cualquier función)
-- ---------------------------------------------------------------------
revoke all on function public.hook_restrict_signup_by_email_domain(jsonb)
  from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;  -- lo pide la doc de Auth Hooks
grant execute on function public.hook_restrict_signup_by_email_domain(jsonb)
  to supabase_auth_admin;

revoke all on function private.is_admin(), private.is_enabled() from public, anon;
grant execute on function private.is_admin(), private.is_enabled() to authenticated;

revoke all on function
  private.tipo_por_correo(text),
  private.caracteres_visibles(text),
  private.aplicar_confirmacion(uuid, boolean),
  private.crear_perfil(),
  private.al_confirmar_correo(),
  private.al_cambiar_correo(),
  private.proteger_perfil(),
  private.audit_log_inmutable(),
  private.cambiar_estado_cuenta(uuid, uuid, text[], text, text, text, text)
from public, anon, authenticated;

revoke all on function
  public.approve_account(uuid),
  public.reject_account(uuid, text),
  public.disable_account(uuid, text),
  public.enable_account(uuid)
from public, anon;
grant execute on function
  public.approve_account(uuid),
  public.reject_account(uuid, text),
  public.disable_account(uuid, text),
  public.enable_account(uuid)
to authenticated;

commit;
