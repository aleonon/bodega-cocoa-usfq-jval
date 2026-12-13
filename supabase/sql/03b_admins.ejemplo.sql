-- =====================================================================
--  03b_admins.ejemplo.sql · Bodega COCOA 2.0
--  PLANTILLA con un correo FALSO. No la ejecutes tal cual.
--
--  Cómo usarla:
--   1. Copia este archivo como `supabase/sql/03b_admins.local.sql`
--      (ese nombre está en .gitignore: nunca se sube a git).
--   2. Cambia el correo falso por el correo institucional real de cada administrador.
--   3. Pega el contenido en Supabase > SQL Editor y pulsa Run (después de 03_cuentas.sql).
-- =====================================================================

begin;

-- Correos de administradores (en minúsculas). Agrega una fila por persona.
insert into public.admin_emails (email) values
  ('admin@ejemplo.invalid')
on conflict (email) do nothing;

-- Si esa persona YA se registró y confirmó su correo antes de estar en la lista, su
-- cuenta quedó «pendiente». Esto la convierte en administradora habilitada, ANULA su
-- contraseña (Supabase Auth le pone una temporal a las cuentas creadas con código, y
-- así nadie que haya registrado antes el correo con una contraseña suya conserva el
-- acceso; desde ahora entra solo con código) y deja constancia en audit_log.
with promovidos as (
  update public.profiles p
     set user_type = 'administrador', status = 'habilitado', reviewed_at = now()
   where p.email in (select a.email from public.admin_emails a)
     and p.status = 'pendiente'   -- solo correos ya confirmados; sin_verificar se resuelve al confirmar
     and exists (select 1 from auth.users u
                  where u.id = p.id and u.email_confirmed_at is not null)
  returning p.id
),
sin_contrasena as (
  update auth.users u
     set encrypted_password = ''
    from promovidos pr
   where u.id = pr.id and coalesce(u.encrypted_password, '') <> ''
  returning u.id
)
insert into public.audit_log (actor_id, action, target_table, target_id, details)
select null, 'admin_bootstrap', 'profiles', pr.id::text,
       jsonb_build_object('motivo', 'promovido desde 03b_admins',
                          'contrasena_anulada', exists (select 1 from sin_contrasena s where s.id = pr.id))
  from promovidos pr;

commit;
