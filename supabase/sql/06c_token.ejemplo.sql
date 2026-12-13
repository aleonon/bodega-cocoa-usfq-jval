-- =====================================================================
--  06c_token.ejemplo.sql · Bodega COCOA 2.0 · CA-12.6
--  PLANTILLA con un MARCADOR en lugar del token. No la ejecutes tal cual:
--  la función rechaza el marcador y no cambia nada.
--
--  Cómo usarla:
--   1. Genera el token en tu equipo:  openssl rand -hex 24
--   2. Copia este archivo como `supabase/sql/06c_token.local.sql`
--      (ese nombre está en .gitignore: nunca se sube a git).
--   3. En la copia, cambia PEGA_AQUI_EL_TOKEN por el token generado.
--   4. Pega la copia en Supabase > SQL Editor y pulsa Run (después de 06c).
--   5. Guarda el MISMO token como secreto MAIL_TOKEN en GitHub
--      (ver docs/notificaciones.md).
--
--  La base guarda solo el hash sha256 del token. Para cambiarlo, repite los
--  pasos con un token nuevo y actualiza el secreto de GitHub.
-- =====================================================================

begin;

select private.set_mail_token('PEGA_AQUI_EL_TOKEN');

commit;
