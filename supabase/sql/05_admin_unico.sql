-- =====================================================================
--  05_admin_unico.sql · Bodega COCOA 2.0 · CA-1.5 y CA-1.7
--  Se ejecuta DESPUÉS de 03_cuentas.sql, en Supabase > SQL Editor.
--  Idempotente: solo `create or replace function` y permisos. No cambia datos.
--
--  Crea private.fijar_administrador_unico(p_email): deja a UNA persona como
--  única administradora. Esa persona ya debe haber entrado con su código: si
--  no, la función aborta sin cambiar nada: nunca baja al administrador actual si
--  el nuevo no puede ocupar su lugar. Límite conocido: si un administrador ejecuta
--  disable_account sobre el nuevo justo mientras esto corre, puede quedar
--  deshabilitado (cambiar_estado_cuenta no lo impide); se arregla volviendo a
--  ejecutar esta función. Este archivo no lleva ningún correo real: la llamada
--  va en una copia local ignorada por git (ver docs/supabase-pasos-manuales.md):
--
--    select * from private.fijar_administrador_unico('<correo>');
--
--  Por qué funciona con el trigger protector de profiles (cocoa_proteger_perfil):
--  ese trigger solo bloquea cambios de status / user_type cuando current_user es
--  `authenticated` o `anon`. Esta función es SECURITY DEFINER, así que dentro de
--  ella current_user es su dueño (postgres), como en aplicar_confirmacion y
--  cambiar_estado_cuenta. El trigger no se desactiva ni se modifica.
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.profiles') is null or to_regclass('public.admin_emails') is null
     or to_regprocedure('private.tipo_por_correo(text)') is null then
    raise exception 'Falta 03_cuentas.sql: ejecútalo antes que este script.';
  end if;
end $$;

-- Devuelve una fila por cada cosa que hizo, para leerla en el SQL Editor.
-- Todo ocurre en una sola transacción: si algo falla, no queda ningún cambio a
-- medias. Si el correo elegido no puede quedar como administrador habilitado
-- (no tiene cuenta o no confirmó su código), ABORTA antes de tocar nada: nunca
-- baja al administrador actual si el nuevo no puede ocupar su lugar.
-- Si la cuenta ya confirmó y tiene contraseña (Supabase Auth le pone una temporal a
-- las cuentas creadas con código), la ANULA en esta misma llamada: así nadie que haya
-- registrado antes el correo con una contraseña suya conserva el acceso.
create or replace function private.fijar_administrador_unico(p_email text)
returns table (correo text, accion text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_correo      text := lower(btrim(coalesce(p_email, '')));
  v_claims      text := nullif(current_setting('request.jwt.claims', true), '');
  v_rol_jwt     text;
  v_tipo        text;
  v_fila        record;
  v_perfil      public.profiles%rowtype;
  v_confirmado  boolean := false;
  v_con_clave   boolean := false;
  v_impide      text;
begin
  -- 1. Solo desde el SQL Editor. Sin GRANT, el cliente ya no puede ejecutarla;
  --    esto es una segunda barrera: nada de sesiones con JWT de la Data API.
  begin
    v_rol_jwt := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                          case when v_claims is not null then v_claims::jsonb ->> 'role' end);
  exception when others then
    v_rol_jwt := 'ilegible';  -- claims que no son JSON: se rechaza abajo
  end;
  if v_rol_jwt = 'ilegible'
     or (select auth.uid()) is not null
     or v_rol_jwt in ('anon', 'authenticated', 'service_role')
     or session_user in ('authenticator', 'anon', 'authenticated', 'service_role') then
    raise exception 'Esta función solo se ejecuta desde el SQL Editor de Supabase.'
      using errcode = '42501';
  end if;

  -- 2. El correo debe ser de un dominio permitido (misma regla que el registro).
  v_tipo := private.tipo_por_correo(v_correo);
  if v_tipo is null then
    raise exception 'El correo «%» no es de un dominio permitido (allowed_email_domains).', v_correo
      using errcode = '22023';
  end if;

  -- Dos ejecuciones simultáneas se ponen en fila.
  lock table public.admin_emails in exclusive mode;

  -- 3. Chequeo previo, ANTES de cambiar nada: el correo elegido debe tener una
  --    cuenta que ya confirmó su correo. Si no, se aborta y el administrador actual sigue.
  select * into v_perfil from public.profiles p where p.email = v_correo for update;
  if not found then
    v_impide := 'aún no tiene cuenta';
  else
    select u.email_confirmed_at is not null, coalesce(u.encrypted_password, '') <> ''
      into v_confirmado, v_con_clave
      from auth.users u where u.id = v_perfil.id
       for update;
    if not coalesce(v_confirmado, false) then
      v_impide := 'aún no confirma su código';
    end if;
  end if;
  if v_impide is not null then
    raise exception 'No se puede dejar a «%» como administrador: %. No se cambió nada. Esa persona debe entrar primero con su código y luego volver a ejecutar esto.', v_correo, v_impide
      using errcode = '55000';
  end if;

  -- 4. Anula la contraseña (temporal o de quien registró antes el correo): desde
  --    ahora esa cuenta entra solo con código. Este UPDATE no toca email ni
  --    email_confirmed_at, así que no dispara los triggers de 03.
  if v_con_clave then
    update auth.users set encrypted_password = '' where id = v_perfil.id;
    insert into public.audit_log (actor_id, action, target_table, target_id, details)
    values (null, 'password_cleared', 'auth.users', v_perfil.id::text,
            jsonb_build_object('motivo', 'fijar_administrador_unico'));
    correo := v_correo; accion := 'contrasena_anulada'; return next;
  end if;

  -- 5. admin_emails queda con SOLO ese correo.
  for v_fila in
    with borrados as (
      delete from public.admin_emails a where a.email <> v_correo returning a.email
    )
    select b.email from borrados b order by b.email
  loop
    insert into public.audit_log (actor_id, action, target_table, target_id, details)
    values (null, 'admin_email_removed', 'admin_emails', v_fila.email,
            jsonb_build_object('motivo', 'fijar_administrador_unico'));
    correo := v_fila.email; accion := 'quitado_de_admin_emails'; return next;
  end loop;

  insert into public.admin_emails (email) values (v_correo) on conflict (email) do nothing;
  if found then
    insert into public.audit_log (actor_id, action, target_table, target_id, details)
    values (null, 'admin_email_added', 'admin_emails', v_correo,
            jsonb_build_object('motivo', 'fijar_administrador_unico'));
    correo := v_correo; accion := 'agregado_a_admin_emails'; return next;
  end if;

  -- 6. Cualquier otro administrador vuelve al tipo de su dominio; conserva su status.
  for v_fila in
    select p.id, p.email, p.status from public.profiles p
     where p.user_type = 'administrador' and p.email <> v_correo
     order by p.email
     for update
  loop
    v_tipo := private.tipo_por_correo(v_fila.email);
    if v_tipo is null then
      raise exception 'No se puede quitar el rol a «%»: su dominio ya no está en allowed_email_domains. No se cambió nada.', v_fila.email
        using errcode = '22023';
    end if;
    update public.profiles set user_type = v_tipo where id = v_fila.id;
    insert into public.audit_log (actor_id, action, target_table, target_id, details)
    values (null, 'admin_revoked', 'profiles', v_fila.id::text,
            jsonb_build_object('desde', 'administrador', 'hacia', v_tipo,
                               'status', v_fila.status, 'motivo', 'fijar_administrador_unico'));
    correo := v_fila.email; accion := 'quitado_rol_administrador'; return next;
  end loop;

  -- 7. El correo elegido queda administrador habilitado.
  if v_perfil.user_type = 'administrador' and v_perfil.status = 'habilitado' then
    correo := v_correo; accion := 'sin_cambios'; return next;
  else
    update public.profiles
       set user_type = 'administrador', status = 'habilitado',
           rejection_reason = null, reviewed_by = null, reviewed_at = now()
     where id = v_perfil.id;
    insert into public.audit_log (actor_id, action, target_table, target_id, details)
    values (null, 'admin_bootstrap', 'profiles', v_perfil.id::text,
            jsonb_build_object('desde_tipo', v_perfil.user_type, 'desde_status', v_perfil.status,
                               'motivo', 'fijar_administrador_unico'));
    correo := v_correo; accion := 'promovido_a_administrador'; return next;
  end if;

  -- 8. Comprobación final. Si el correo elegido no quedó administrador
  --    habilitado, se aborta todo (segunda barrera del chequeo previo).
  if not exists (select 1 from public.profiles p
                  where p.email = v_correo
                    and p.user_type = 'administrador' and p.status = 'habilitado') then
    raise exception 'No se puede dejar a «%» como administrador: no quedó habilitado. No se cambió nada. Esa persona debe entrar primero con su código y luego volver a ejecutar esto.', v_correo
      using errcode = '55000';
  end if;
  --    Si mientras tanto alguien de la lista anterior confirmó su código y el
  --    trigger lo promovió, también se aborta (sin cambios a medias).
  if exists (select 1 from public.profiles p
              where p.user_type = 'administrador' and p.email <> v_correo) then
    raise exception 'Otra cuenta pasó a administrador mientras se ejecutaba. No se cambió nada: vuelve a ejecutarla.'
      using errcode = '40001';
  end if;
end;
$$;

-- Sin acceso para el cliente: solo el dueño (postgres, el SQL Editor) la ejecuta.
revoke all on function private.fijar_administrador_unico(text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'revoke all on function private.fijar_administrador_unico(text) from service_role';
  end if;
end $$;

commit;
