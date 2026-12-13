-- =====================================================================
--  07_cuentas_admin.sql · Bodega COCOA 2.0 · CA-8.1, CA-8.5, CA-8.6 (spec 02)
--  Se ejecuta DESPUÉS de 03_cuentas.sql (y de 04/05 si ya están). Idempotente.
--
--  «Crear cuenta» desde el panel SIN service_role (decisión RC2-04): el administrador
--  PREAUTORIZA un correo USFQ. Cuando esa persona entra por primera vez con su código,
--  el trigger de confirmación de 03 (private.aplicar_confirmacion) ve la
--  preautorización vigente y la cuenta nace `habilitado`, con el nombre dado. En esa
--  misma operación se anula la contraseña temporal que Supabase Auth le pone a la
--  cuenta (regla anti «toma previa»). Una cuenta creada ya confirmada CON
--  contraseña (p. ej. desde el panel) no se habilita por esta vía.
--  admin_crear_cuenta sobre una cuenta que ya está `pendiente` la habilita como
--  approve_account y no toca auth.users. Riesgo aceptado (12 dic 2026): si alguien
--  registró antes ese correo con una contraseña suya, esa contraseña la borra Supabase
--  Auth cuando el dueño pide su código (ClearUnconfirmedPassword, no comprobado en el
--  servicio alojado); si no la borrara, sobreviviría a esta habilitación.
--
--  Contenido:
--   1. Tabla public.preauthorized_emails (solo la lee un administrador).
--   2. RPC admin_crear_cuenta(p_email, p_nombre) y admin_revocar_preautorizacion(p_email).
--   3. Permisos.
--
--  El aviso «COCOA creó tu cuenta» usa kind = 'account_approved' con
--  payload.asunto y payload.origen = 'preautorizacion' (sin profile_id si la persona
--  aún no tiene cuenta). No se agrega un kind nuevo porque la restricción
--  email_outbox_kind_check la redefine 04 (la tabla es de 03): si 07 la cambiara y
--  luego se volviera a pegar 04, fallaría. CONTRATO DEL EMISOR: si
--  payload.origen = 'preautorizacion', usar payload.asunto y no la plantilla de
--  «cuenta aprobada».
-- =====================================================================

begin;

do $$
begin
  if to_regprocedure('private.tipo_por_correo(text)') is null or to_regclass('public.profiles') is null then
    raise exception 'Falta 03_cuentas.sql: ejecútalo antes que este script.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Correos preautorizados
-- ---------------------------------------------------------------------
create table if not exists public.preauthorized_emails (
  email       text primary key check (email = lower(btrim(email)) and email like '_%@_%'),
  full_name   text not null check (char_length(full_name) between 1 and 120),
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  used_at     timestamptz,
  revoked_at  timestamptz,
  constraint preauthorized_emails_usada_o_revocada check (used_at is null or revoked_at is null)
);

alter table public.preauthorized_emails enable row level security;
revoke all on table public.preauthorized_emails from public, anon, authenticated;
-- El administrador ve la lista (solo lectura). Los cambios, únicamente por las RPC.
grant select on table public.preauthorized_emails to authenticated;
drop policy if exists "administrador: leer preautorizaciones" on public.preauthorized_emails;
create policy "administrador: leer preautorizaciones" on public.preauthorized_emails
  for select to authenticated using ((select private.is_admin()));

-- Quita espacios, tabuladores y saltos de línea de los extremos (CA-8.6).
-- También el espacio sin quiebre (U+00A0), igual que .trim() en el cliente.
create or replace function private.recortar(p_texto text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(regexp_replace(coalesce(p_texto, ''), '^[[:space:]' || chr(160) || ']+|[[:space:]' || chr(160) || ']+$', '', 'g'), '');
$$;

-- Nombre nunca en blanco, ni por un insert directo (la tabla puede existir de antes).
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'preauthorized_emails_nombre_no_vacio') then
    alter table public.preauthorized_emails add constraint preauthorized_emails_nombre_no_vacio
      check (private.recortar(full_name) is not null);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 2. RPC del administrador
-- ---------------------------------------------------------------------

-- Crea una cuenta por preautorización (CA-8.1). Devuelve
-- {"resultado": "preautorizada"} o {"resultado": "habilitada"} (si ya estaba pendiente).
create or replace function public.admin_crear_cuenta(p_email text, p_nombre text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  v_correo text := lower(private.recortar(p_email));
  v_nombre text := private.recortar(p_nombre);
  v_perfil public.profiles%rowtype;
  v_pre    public.preauthorized_emails%rowtype;
  v_con_perfil boolean;
  v_filas      integer;
begin
  if v_actor is null then
    raise exception 'Necesitas iniciar sesión.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_actor
                   and p.user_type = 'administrador' and p.status = 'habilitado') then
    raise exception 'Solo un administrador de COCOA puede hacer esto.' using errcode = '42501';
  end if;

  -- Mismo criterio que el hook de registro: un «@», sin «+», dominio USFQ exacto.
  if v_correo is null or private.tipo_por_correo(v_correo) is null then
    raise exception 'El correo debe ser USFQ (…@estud.usfq.edu.ec o …@usfq.edu.ec).' using errcode = '22023';
  end if;
  if v_nombre is null then
    raise exception 'Escribe el nombre de la persona.' using errcode = '22023';
  end if;
  -- Los administradores se cargan en admin_emails (03b/05), no por aquí.
  if exists (select 1 from public.admin_emails a where a.email = v_correo) then
    raise exception 'Ese correo es de un administrador: no hace falta crearle una cuenta.' using errcode = '22023';
  end if;
  if char_length(v_nombre) > 120 then
    raise exception 'El nombre no puede pasar de 120 caracteres.' using errcode = '22023';
  end if;

  select * into v_pre from public.preauthorized_emails e where e.email = v_correo for update;
  if found and v_pre.used_at is null and v_pre.revoked_at is null then
    raise exception 'Ese correo ya está preautorizado y espera su primer ingreso.' using errcode = '22023';
  end if;

  select * into v_perfil from public.profiles p where p.email = v_correo for update;
  v_con_perfil := found; -- FOUND cambia con cada sentencia: se guarda aquí
  if v_con_perfil and v_perfil.status = 'habilitado' then
    raise exception 'Ese correo ya tiene una cuenta habilitada.' using errcode = '22023';
  end if;
  if v_con_perfil and v_perfil.status in ('rechazado', 'deshabilitado') then
    raise exception 'Ese correo ya tiene una cuenta %. Revísala en la lista de cuentas.',
      case v_perfil.status when 'rechazado' then 'rechazada' else 'deshabilitada' end
      using errcode = '22023';
  end if;

  -- Preautorización nueva o reactivada (solo si la anterior se revocó o se usó). Si otro
  -- administrador la acaba de crear en paralelo, el WHERE no actualiza nada y se avisa.
  insert into public.preauthorized_emails (email, full_name, created_by, created_at, used_at, revoked_at)
  values (v_correo, v_nombre, v_actor, now(), null, null)
  on conflict (email) do update
     set full_name = excluded.full_name, created_by = excluded.created_by,
         created_at = excluded.created_at, used_at = null, revoked_at = null
   where public.preauthorized_emails.used_at is not null or public.preauthorized_emails.revoked_at is not null;
  get diagnostics v_filas = row_count;
  if v_filas = 0 then
    raise exception 'Ese correo ya está preautorizado y espera su primer ingreso.' using errcode = '22023';
  end if;

  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (v_actor, 'admin_create_account', 'preauthorized_emails', v_correo,
          jsonb_build_object('nombre', v_nombre));

  -- Ya tenía una cuenta pendiente: se habilita ahora (como approve_account).
  if v_con_perfil and v_perfil.status = 'pendiente' then
    update public.profiles
       set status = 'habilitado', reviewed_by = v_actor, reviewed_at = now(),
           full_name = coalesce(nullif(btrim(full_name), ''), v_nombre)
     where id = v_perfil.id;
    update public.preauthorized_emails set used_at = now() where email = v_correo;
    insert into public.audit_log (actor_id, action, target_table, target_id, details)
    values (v_actor, 'approve_account', 'profiles', v_perfil.id::text,
            jsonb_build_object('desde', 'pendiente', 'hacia', 'habilitado', 'motivo', 'creada por el administrador'));
    insert into public.email_outbox (kind, to_email, payload)
    values ('account_approved', v_correo,
            jsonb_build_object('asunto', 'COCOA creó tu cuenta', 'origen', 'preautorizacion',
                               'profile_id', v_perfil.id, 'nombre', v_nombre));
    return jsonb_build_object('resultado', 'habilitada');
  end if;

  insert into public.email_outbox (kind, to_email, payload)
  values ('account_approved', v_correo,
          jsonb_build_object('asunto', 'COCOA creó tu cuenta', 'origen', 'preautorizacion', 'nombre', v_nombre));
  return jsonb_build_object('resultado', 'preautorizada');
end;
$$;

-- Revoca una preautorización que todavía espera su primer ingreso (CA-8.1).
create or replace function public.admin_revocar_preautorizacion(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  v_correo text := lower(private.recortar(p_email));
begin
  if v_actor is null then
    raise exception 'Necesitas iniciar sesión.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_actor
                   and p.user_type = 'administrador' and p.status = 'habilitado') then
    raise exception 'Solo un administrador de COCOA puede hacer esto.' using errcode = '42501';
  end if;

  update public.preauthorized_emails e
     set revoked_at = now()
   where e.email = v_correo and e.used_at is null and e.revoked_at is null;
  if not found then
    raise exception 'No hay una preautorización pendiente para ese correo.' using errcode = 'P0002';
  end if;

  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (v_actor, 'admin_revoke_preauthorization', 'preauthorized_emails', v_correo, '{}'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Permisos
-- ---------------------------------------------------------------------
revoke all on function private.recortar(text) from public, anon, authenticated;
revoke all on function public.admin_crear_cuenta(text, text), public.admin_revocar_preautorizacion(text)
  from public, anon;
grant execute on function public.admin_crear_cuenta(text, text), public.admin_revocar_preautorizacion(text)
  to authenticated;

commit;
