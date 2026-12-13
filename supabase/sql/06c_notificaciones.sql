-- =====================================================================
--  06c_notificaciones.sql · Bodega COCOA 2.0 · CA-12.1 a CA-12.4, CA-12.6 y CA-12.7
--  (spec 02, RC2-03). CA-12.5 (el enlace pide sesión y vuelve a la pestaña) lo
--  cumple el cliente, en client/src/rutas.tsx; ver docs/notificaciones.md.
--  Correos reales a partir de la cola `email_outbox`.
--  Se ejecuta DESPUÉS de 04_reservas.sql (y de 06 y 06b si los usas), en
--  Supabase > SQL Editor. Luego se pega la copia local 06c_token.local.sql.
--  Idempotente: `add column if not exists`, `create or replace` y permisos.
--  No borra filas.
--
--  Reparto del trabajo:
--   - La BASE decide QUÉ y CUÁNDO: cada aviso lleva destinatario, asunto,
--     texto, ruta del enlace y la hora desde la que puede salir (send_after).
--   - scripts/enviar-correos.mjs (GitHub Actions) solo toma lo vencido, lo
--     envía por SMTP y lo marca. Se identifica con un TOKEN: aquí se guarda
--     solo su hash (sha256), en el esquema privado.
--
--  Contenido:
--   1. Comprobaciones previas.
--   2. Columnas nuevas de email_outbox, estado `omitido` y filas viejas.
--   3. Parámetro admin_reminder_hours y tabla privada del token.
--   4. Horario: private.hora_envio_admin.
--   5. Redacción de cada aviso (trigger BEFORE INSERT en email_outbox).
--   6. Avisos al administrador: solicitud nueva y cuenta por revisar.
--   7. Funciones del script: mail_enqueue_reminders, mail_take_pending, mail_mark.
--   8. Permisos.
--
--  Reglas:
--   - No se agregan tipos (`kind`) nuevos: 04 redefine email_outbox_kind_check
--     y, si aquí se agregaran, volver a pegar el 04 fallaría. Los avisos al
--     administrador usan 'request_submitted' y 'account_pending' con
--     payload.aviso = 'nueva' o 'recordatorio' y un destinatario por fila.
--   - Las filas `to_role = 'administradores'` que siguen dejando submit_request
--     (04) y la confirmación de cuenta (03) entran como `omitido`: las
--     reemplazan los avisos por administrador de la sección 6.
--   - CA-12.7 solo pide avisos al estudiante de cuenta aprobada o rechazada y
--     solicitud aprobada, rechazada o editada. 'account_disabled' y
--     'request_delivered' entran como `omitido` (diferido).
--   - Las filas que ya existían la primera vez que se pega este archivo se
--     marcan `omitido`: eran avisos de pruebas y no deben enviarse jamás.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('private.setting(text)') is null
     or to_regclass('public.requests') is null then
    raise exception 'Falta 04_reservas.sql: ejecútalo antes que este script.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 2. email_outbox: estado `omitido`, columnas nuevas y filas viejas
-- ---------------------------------------------------------------------
alter table public.email_outbox drop constraint if exists email_outbox_status_check;
alter table public.email_outbox add constraint email_outbox_status_check
  check (status in ('pendiente', 'enviado', 'fallido', 'omitido'));

-- Filas viejas: SOLO la primera vez (todavía no existe send_after). Volver a
-- pegar este archivo no entra aquí y no toca avisos nuevos.
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'email_outbox'
                    and column_name = 'send_after') then
    update public.email_outbox
       set status = 'omitido',
           last_error = 'Aviso anterior al envío real de correos (06c): no se envía.'
     where status = 'pendiente';
  end if;
end $$;

alter table public.email_outbox add column if not exists subject text
  check (subject is null or char_length(subject) <= 200);
alter table public.email_outbox add column if not exists body_text text
  check (body_text is null or char_length(body_text) <= 4000);
-- Ruta interna del enlace (el script le antepone SITE_URL). Solo rutas «/…».
alter table public.email_outbox add column if not exists link_path text
  check (link_path is null or (link_path like '/%' and link_path not like '//%'));
-- Hora desde la que el aviso puede salir. Por defecto, en el acto.
alter table public.email_outbox add column if not exists send_after timestamptz
  not null default now();
-- Plazo de reserva del script: mientras no vence, otra ejecución no lo toma.
alter table public.email_outbox add column if not exists claimed_until timestamptz;
-- Clave para no duplicar avisos (p. ej. un recordatorio por solicitud y administrador).
alter table public.email_outbox add column if not exists dedupe_key text;
create unique index if not exists email_outbox_dedupe_key_idx
  on public.email_outbox (dedupe_key);
create index if not exists email_outbox_por_enviar_idx
  on public.email_outbox (send_after, id) where status = 'pendiente';

-- ---------------------------------------------------------------------
-- 3. Parámetro del recordatorio y token del script
-- ---------------------------------------------------------------------
insert into public.app_settings (key, value, description) values
  ('admin_reminder_hours', '6'::jsonb,
     'CA-12.3: horas que una solicitud sigue pendiente antes del recordatorio al administrador (una sola vez). null = sin recordatorio.')
on conflict (key) do nothing;

-- Cuándo se pegó el 06c por primera vez. Las solicitudes anteriores (de
-- pruebas) no reciben recordatorio: sus avisos «nueva» nunca existieron.
create table if not exists private.mail_install (
  id            boolean primary key default true check (id),
  installed_at  timestamptz not null default now()
);
insert into private.mail_install (id) values (true) on conflict (id) do nothing;
alter table private.mail_install enable row level security;
revoke all on table private.mail_install from public, anon, authenticated;

-- Hash del token compartido con scripts/enviar-correos.mjs. Una sola fila.
-- El token en claro vive solo en los secretos de GitHub y en 06c_token.local.sql.
create table if not exists private.mail_token (
  id          boolean primary key default true check (id),
  token_hash  bytea not null,
  updated_at  timestamptz not null default now()
);
alter table private.mail_token enable row level security;
revoke all on table private.mail_token from public, anon, authenticated;

-- Fija o cambia el token. Solo desde el SQL Editor (ver 06c_token.ejemplo.sql).
create or replace function private.set_mail_token(p_token text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    raise exception 'Solo se fija desde el SQL Editor.' using errcode = '42501';
  end if;
  if p_token is null or p_token = 'PEGA_AQUI_EL_TOKEN' then
    raise exception 'Cambia el marcador PEGA_AQUI_EL_TOKEN por el token real (openssl rand -hex 24).'
      using errcode = '22023';
  end if;
  if char_length(p_token) < 32 or p_token !~ '^[0-9A-Za-z_-]+$' then
    raise exception 'El token debe tener al menos 32 caracteres, sin espacios (openssl rand -hex 24).'
      using errcode = '22023';
  end if;
  insert into private.mail_token (id, token_hash, updated_at)
  values (true, sha256(convert_to(p_token, 'UTF8')), now())
  on conflict (id) do update set token_hash = excluded.token_hash, updated_at = now();
end;
$$;

-- Exige el token correcto. La comparan las funciones de la sección 7.
create or replace function private.exigir_token_correo(p_token text)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_hash bytea;
begin
  select t.token_hash into v_hash from private.mail_token t where t.id;
  -- Un solo mensaje para «sin token fijado» y «token incorrecto»: quien llama
  -- con la clave pública no debe saber si el envío está configurado.
  if v_hash is null or p_token is null or sha256(convert_to(p_token, 'UTF8')) <> v_hash then
    raise exception 'Token de correo no válido.' using errcode = '42501';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Horario de los avisos al administrador (CA-12.4)
-- ---------------------------------------------------------------------
-- Entre 06:30 (incluida) y 23:30 (excluida), hora de Ecuador, sale en el acto.
-- Desde las 23:30 y antes de las 06:30, sale a las 06:30 (de ese día o del siguiente).
create or replace function private.hora_envio_admin(p_t timestamptz)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v_zona  text := coalesce(private.setting('timezone') #>> '{}', 'America/Guayaquil');
  v_local timestamp := p_t at time zone v_zona;
begin
  if v_local::time >= time '06:30' and v_local::time < time '23:30' then
    return p_t;
  elsif v_local::time >= time '23:30' then
    return ((v_local::date + 1) + time '06:30') at time zone v_zona;
  else
    return (v_local::date + time '06:30') at time zone v_zona;
  end if;
end;
$$;

-- ¿Es un aviso para el administrador (sujeto al horario)?
create or replace function private.es_aviso_admin(p_kind text, p_payload jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_kind in ('request_submitted', 'account_pending')
     and coalesce(p_payload ->> 'aviso', '') in ('nueva', 'recordatorio');
$$;

-- ---------------------------------------------------------------------
-- 5. Redacción de cada aviso
-- ---------------------------------------------------------------------
-- Fecha y hora en Ecuador, 24 h: «13/12/2026 08:30».
create or replace function private.fecha_correo(p_t timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select to_char(p_t at time zone coalesce(private.setting('timezone') #>> '{}', 'America/Guayaquil'),
                 'DD/MM/YYYY HH24:MI');
$$;

-- Motivo escrito por el administrador, con punto final si no lo trae.
create or replace function private.con_punto(p_texto text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_texto ~ '[.!?…]$' then p_texto else p_texto || '.' end;
$$;

-- Nombre de una persona para el correo al administrador: lo escribe ella misma,
-- así que va entre comillas y sin «://» (evita que el cliente de correo lo
-- convierta en un enlace dentro de un correo de COCOA). Sin nombre, su correo.
create or replace function private.nombre_en_correo(p_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case when coalesce(btrim(pr.full_name), '') = '' then pr.email
              else '«' || replace(btrim(pr.full_name), '://', ': //') || '» (' || pr.email || ')' end
    from public.profiles pr where pr.id = p_id;
$$;

-- Antes de guardar un aviso: decide si sale, cuándo, y redacta asunto, texto y enlace.
-- Sin SECURITY DEFINER: solo insertan en email_outbox funciones que ya lo son.
create or replace function private.preparar_aviso()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  p          jsonb := coalesce(new.payload, '{}'::jsonb);
  v_req      public.requests;
  v_persona  text;
  v_motivo   text := nullif(btrim(coalesce(p ->> 'motivo', '')), '');
  v_horas    text := private.setting('admin_reminder_hours') #>> '{}';
begin
  -- Reemplazados por un aviso por administrador (sección 6) o fuera de CA-12.7.
  if new.to_role is not null then
    new.status := 'omitido';
    new.last_error := 'Reemplazado por un aviso por administrador (06c).';
    return new;
  end if;
  if new.kind in ('account_disabled', 'request_delivered') then
    new.status := 'omitido';
    new.last_error := 'Tipo de aviso sin correo (fuera de CA-12.7).';
    return new;
  end if;

  if private.es_aviso_admin(new.kind, p) then
    new.send_after := private.hora_envio_admin(coalesce(new.created_at, now()));
  end if;

  if new.subject is not null then
    return new;  -- ya viene redactado
  end if;

  if p ? 'request_id' then
    select * into v_req from public.requests r where r.id = (p ->> 'request_id')::bigint;
  end if;

  if new.kind = 'request_submitted' and p ->> 'aviso' = 'nueva' then
    v_persona := private.nombre_en_correo(v_req.user_id);
    new.subject := 'Tienes una solicitud nueva';
    new.body_text := format(
      'Hay una solicitud de reserva nueva (n.º %s) de %s, para retirar el %s y devolver el %s. Está pendiente de tu aprobación.',
      v_req.id, coalesce(v_persona, 'una persona'),
      private.fecha_correo(v_req.start_at), private.fecha_correo(v_req.end_at));
    new.link_path := '/admin?pestana=solicitudes';

  elsif new.kind = 'request_submitted' and p ->> 'aviso' = 'recordatorio' then
    v_persona := private.nombre_en_correo(v_req.user_id);
    new.subject := 'Recordatorio: una solicitud sigue pendiente';
    new.body_text := format(
      'La solicitud n.º %s de %s lleva más de %s horas pendiente de aprobación. El retiro es el %s.',
      v_req.id, coalesce(v_persona, 'una persona'), coalesce(v_horas, '6'),
      private.fecha_correo(v_req.start_at));
    new.link_path := '/admin?pestana=solicitudes';

  elsif new.kind = 'account_pending' and p ->> 'aviso' = 'nueva' then
    v_persona := private.nombre_en_correo((p ->> 'profile_id')::uuid);
    new.subject := 'Tienes una cuenta por revisar';
    new.body_text := format(
      'Hay una cuenta nueva esperando tu revisión: %s. Apruébala o recházala desde el panel.',
      coalesce(v_persona, 'una persona'));
    new.link_path := '/admin?pestana=cuentas';

  elsif new.kind = 'account_approved' and p ->> 'origen' = 'preautorizacion' then
    -- Contrato de 07_cuentas_admin.sql: usar payload.asunto.
    new.subject := left(coalesce(nullif(p ->> 'asunto', ''), 'COCOA creó tu cuenta'), 200);
    new.body_text := 'COCOA creó una cuenta para ti en Bodega COCOA. Entra con tu correo USFQ y el código que te llegará por correo; desde ese momento ya puedes reservar equipos.';
    new.link_path := '/entrar';

  elsif new.kind = 'account_approved' then
    new.subject := 'Tu cuenta de Bodega COCOA está habilitada';
    new.body_text := 'Tu cuenta ya está habilitada: desde ahora puedes armar tu carrito y enviar solicitudes de reserva.';
    new.link_path := '/catalogo';

  elsif new.kind = 'account_rejected' then
    new.subject := 'Tu cuenta de Bodega COCOA no fue aprobada';
    new.body_text := 'Revisamos tu cuenta y no la aprobamos.'
      || case when v_motivo is not null then ' Motivo: ' || private.con_punto(v_motivo) else '' end
      || ' Si crees que es un error, acércate a COCOA.';
    new.link_path := '/mi-cuenta';

  elsif new.kind = 'request_approved' then
    new.subject := format('Tu solicitud n.º %s fue aprobada', p ->> 'request_id');
    new.body_text := format(
      'Aprobamos tu solicitud. Retiro: %s. Devolución: %s. Acércate a COCOA a la hora del retiro.',
      private.fecha_correo((p ->> 'start_at')::timestamptz),
      private.fecha_correo((p ->> 'end_at')::timestamptz));
    new.link_path := '/mis-solicitudes';

  elsif new.kind = 'request_rejected' then
    new.subject := format('Tu solicitud n.º %s fue rechazada', p ->> 'request_id');
    new.body_text := 'Revisamos tu solicitud y no la aprobamos.'
      || case when v_motivo is not null then ' Motivo: ' || private.con_punto(v_motivo) else '' end
      || ' Los equipos quedaron libres; puedes armar otra solicitud cuando quieras.';
    new.link_path := '/mis-solicitudes';

  elsif new.kind = 'request_edited' then
    new.subject := format('COCOA cambió tu solicitud n.º %s', p ->> 'request_id');
    new.body_text := format(
      'El administrador cambió las fechas o los equipos de tu solicitud. Ahora: retiro el %s y devolución el %s.',
      private.fecha_correo((p #>> '{despues,start_at}')::timestamptz),
      private.fecha_correo((p #>> '{despues,end_at}')::timestamptz))
      || case when v_motivo is not null then ' Motivo: ' || private.con_punto(v_motivo) else '' end
      || ' Revisa el detalle en «Mis solicitudes».';
    new.link_path := '/mis-solicitudes';

  else
    new.status := 'omitido';
    new.last_error := 'Aviso sin plantilla de correo.';
    return new;
  end if;

  new.subject := left(new.subject, 200);
  new.body_text := left(new.body_text, 4000);
  return new;
end;
$$;

create or replace trigger cocoa_preparar_aviso
  before insert on public.email_outbox
  for each row execute function private.preparar_aviso();

-- ---------------------------------------------------------------------
-- 6. Avisos al administrador (CA-12.1 y CA-12.2): uno por administrador habilitado
-- ---------------------------------------------------------------------
-- Sin SECURITY DEFINER: solo se disparan dentro de RPC que ya lo son
-- (submit_request, la confirmación de cuenta). Si un rol del cliente llegara
-- aquí, el INSERT en email_outbox fallaría por permisos.
create or replace function private.avisar_solicitud_nueva()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.email_outbox (kind, to_email, payload, dedupe_key)
  select 'request_submitted', a.email,
         jsonb_build_object('aviso', 'nueva', 'request_id', new.id),
         'solicitud_nueva:' || new.id || ':' || a.id
    from public.profiles a
   where a.user_type = 'administrador' and a.status = 'habilitado'
     and a.id <> new.user_id
  on conflict (dedupe_key) do nothing;
  return null;
end;
$$;

create or replace trigger cocoa_avisar_solicitud_nueva
  after insert on public.requests
  for each row when (new.status = 'pendiente')
  execute function private.avisar_solicitud_nueva();

create or replace function private.avisar_cuenta_pendiente()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.email_outbox (kind, to_email, payload, dedupe_key)
  select 'account_pending', a.email,
         jsonb_build_object('aviso', 'nueva', 'profile_id', new.id),
         'cuenta_pendiente:' || new.id || ':' || a.id
    from public.profiles a
   where a.user_type = 'administrador' and a.status = 'habilitado'
     and a.id <> new.id
  on conflict (dedupe_key) do nothing;
  return null;
end;
$$;

create or replace trigger cocoa_avisar_cuenta_pendiente
  after update of status on public.profiles
  for each row when (old.status is distinct from new.status and new.status = 'pendiente')
  execute function private.avisar_cuenta_pendiente();

-- ---------------------------------------------------------------------
-- 7. Funciones del script (exigen el token)
-- ---------------------------------------------------------------------
-- EXCEPCIÓN DELIBERADA a la regla de AGENTS.md («validar auth.uid() y el rol»):
-- el script no tiene sesión de usuario; entra con la clave pública (rol anon),
-- que cualquiera tiene. La ÚNICA barrera es el token, que se valida al empezar
-- (private.exigir_token_correo). Ver docs/notificaciones.md, «Decisiones».

-- (a) CA-12.3: un recordatorio a cada administrador, UNA vez por solicitud, si
-- sigue pendiente `admin_reminder_hours` después de enviada y su inicio no llegó.
create or replace function public.mail_enqueue_reminders(p_token text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_horas numeric;
  v_n     integer;
begin
  perform private.exigir_token_correo(p_token);
  v_horas := (private.setting('admin_reminder_hours') #>> '{}')::numeric;
  if v_horas is null then
    return 0;  -- recordatorio desactivado
  end if;

  insert into public.email_outbox (kind, to_email, payload, dedupe_key)
  select 'request_submitted', a.email,
         jsonb_build_object('aviso', 'recordatorio', 'request_id', r.id),
         'recordatorio:' || r.id || ':' || a.id
    from public.requests r
    cross join public.profiles a
   where r.status = 'pendiente'
     and r.created_at >= (select i.installed_at from private.mail_install i where i.id)
     and r.created_at <= now() - make_interval(secs => v_horas * 3600)
     and r.start_at > now()
     and a.user_type = 'administrador' and a.status = 'habilitado'
     and a.id <> r.user_id
     -- Si el aviso «nueva» a este administrador todavía no sale (p. ej. espera a
     -- las 06:30) o salió hace menos del plazo, aún no toca recordar: así el
     -- resumen de la mañana no trae «nueva» y «recordatorio» de la misma solicitud.
     and not exists (
       select 1 from public.email_outbox n
        where n.dedupe_key = 'solicitud_nueva:' || r.id || ':' || a.id
          and (n.status = 'pendiente'
               or (n.status = 'enviado'
                   and n.sent_at > now() - make_interval(secs => v_horas * 3600))))
  on conflict (dedupe_key) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ¿Sigue teniendo sentido un aviso al administrador? La solicitud o la cuenta
-- sigue pendiente Y el destinatario sigue siendo administrador habilitado
-- (p. ej. 05_admin_unico pudo degradarlo después de encolar).
create or replace function private.aviso_admin_vigente(p_kind text, p_payload jsonb, p_to text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.profiles a
                  where a.email = lower(p_to)
                    and a.user_type = 'administrador' and a.status = 'habilitado')
     and case p_kind
           when 'request_submitted' then exists (
             select 1 from public.requests r
              where r.id = (p_payload ->> 'request_id')::bigint and r.status = 'pendiente')
           when 'account_pending' then exists (
             select 1 from public.profiles pr
              where pr.id = (p_payload ->> 'profile_id')::uuid and pr.status = 'pendiente')
           else false
         end;
$$;

-- (b) Avisos que ya pueden salir: vencidos, sin enviar, con menos de 5 intentos
-- y no reservados por otra ejecución. Los reserva 10 minutos (claimed_until):
-- FOR UPDATE SKIP LOCKED solo dura esta llamada. Los avisos al administrador no
-- salen entre 23:30 y 06:30 aunque el cron llegue tarde, y se omiten si ya no
-- están vigentes (private.aviso_admin_vigente). Un aviso cuya reserva venció sin
-- que nadie lo marcara (la ejecución se cortó) cuenta como un intento fallido.
-- Con p_simulacro no cambia nada.
create or replace function public.mail_take_pending(
  p_token     text,
  p_limit     integer default 20,
  p_simulacro boolean default false
)
returns table (
  id          bigint,
  to_email    text,
  subject     text,
  body_text   text,
  link_path   text,
  created_at  timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limite      integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_admin_puede boolean := private.hora_envio_admin(now()) <= now();
  v_ids         bigint[];
begin
  perform private.exigir_token_correo(p_token);

  if not coalesce(p_simulacro, false) then
    -- Tomado y nunca marcado: suma el intento que la ejecución cortada no sumó.
    update public.email_outbox o
       set attempts      = o.attempts + 1,
           claimed_until = null,
           status        = case when o.attempts + 1 >= 5 then 'fallido' else 'pendiente' end,
           last_error    = 'La ejecución anterior se cortó antes de marcar este aviso.'
     where o.status = 'pendiente'
       and o.claimed_until is not null and o.claimed_until < now();

    update public.email_outbox o
       set status = 'omitido', claimed_until = null,
           last_error = 'Ya no hace falta: se decidió antes del envío o el destinatario ya no es administrador.'
     where o.status = 'pendiente'
       and private.es_aviso_admin(o.kind, o.payload)
       and not private.aviso_admin_vigente(o.kind, o.payload, o.to_email);
  end if;

  select array_agg(x.id order by x.send_after, x.id) into v_ids
    from (
      select o.id, o.send_after
        from public.email_outbox o
       where o.status = 'pendiente'
         and o.to_email is not null
         and o.subject is not null
         and o.send_after <= now()
         and o.attempts < 5
         and (o.claimed_until is null or o.claimed_until < now())
         and (not private.es_aviso_admin(o.kind, o.payload)
              or (v_admin_puede
                  and private.aviso_admin_vigente(o.kind, o.payload, o.to_email)))
       order by o.send_after, o.id
       limit v_limite
       for update of o skip locked
    ) x;

  if v_ids is null then
    return;
  end if;

  if not coalesce(p_simulacro, false) then
    update public.email_outbox o
       set claimed_until = now() + interval '10 minutes'
     where o.id = any (v_ids);
  end if;

  return query
    select o.id, o.to_email, o.subject, o.body_text, o.link_path, o.created_at
      from public.email_outbox o
     where o.id = any (v_ids)
     order by o.send_after, o.id;
end;
$$;

-- (c) Marca avisos como enviados o con error y suma un intento. Solo toca
-- avisos `pendiente` (uno enviado no se vuelve a marcar). Al quinto intento
-- fallido queda `fallido` con el último error (CA-12.6). Devuelve cuántos marcó.
create or replace function public.mail_mark(
  p_token  text,
  p_ids    bigint[],
  p_ok     boolean,
  p_error  text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  perform private.exigir_token_correo(p_token);
  if p_ok is null then
    raise exception 'Indica si el envío salió bien.' using errcode = '22023';
  end if;

  update public.email_outbox o
     set attempts      = o.attempts + 1,
         claimed_until = null,
         status        = case when p_ok then 'enviado'
                              when o.attempts + 1 >= 5 then 'fallido'
                              else 'pendiente' end,
         sent_at       = case when p_ok then now() else o.sent_at end,
         last_error    = case when p_ok then null
                              else left(coalesce(nullif(btrim(p_error), ''), 'Error sin detalle.'), 500) end
   where o.id = any (coalesce(p_ids, '{}'::bigint[]))
     and o.status = 'pendiente';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------
-- 8. Permisos
-- ---------------------------------------------------------------------
revoke all on function
  private.set_mail_token(text),
  private.exigir_token_correo(text),
  private.hora_envio_admin(timestamptz),
  private.es_aviso_admin(text, jsonb),
  private.fecha_correo(timestamptz),
  private.con_punto(text),
  private.nombre_en_correo(uuid),
  private.aviso_admin_vigente(text, jsonb, text),
  private.preparar_aviso(),
  private.avisar_solicitud_nueva(),
  private.avisar_cuenta_pendiente()
from public, anon, authenticated;

-- El script entra con la clave pública (rol anon) y el token. Nadie con sesión
-- de la aplicación (authenticated) las necesita.
revoke all on function
  public.mail_enqueue_reminders(text),
  public.mail_take_pending(text, integer, boolean),
  public.mail_mark(text, bigint[], boolean, text)
from public, anon, authenticated;
grant execute on function
  public.mail_enqueue_reminders(text),
  public.mail_take_pending(text, integer, boolean),
  public.mail_mark(text, bigint[], boolean, text)
to anon;

commit;
