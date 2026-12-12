# Supabase: pasos manuales del panel

> Para quien configura el proyecto de Supabase (no hace falta ser experto). Última revisión: 30 nov 2026.
> Las rutas se comprobaron en la documentación oficial de Supabase ese día. Lo que la documentación no confirma va marcado **«por confirmar»**: si en el panel lo ves distinto, anótalo aquí.
> **Nunca** pegues claves (`service_role`, contraseñas SMTP) en el repositorio, en un chat ni en el código. El cliente solo usa la URL del proyecto y la clave pública (`anon`).

## Orden de ejecución en el SQL Editor

Ruta: **SQL Editor → New query**. Pega cada archivo completo y pulsa **Run**, en este orden:

1. `catalogo_demo.sql` del profesor (está en `data-private/`, no en git).
2. [`supabase/sql/02_seguridad_catalogo.sql`](../supabase/sql/02_seguridad_catalogo.sql): oculta costos, series y notas a la clave pública.
3. [`supabase/sql/03_cuentas.sql`](../supabase/sql/03_cuentas.sql): cuentas, hook, triggers, RLS y funciones del administrador.
4. Tu copia local `supabase/sql/03b_admins.local.sql` (ver el paso 5).
5. [`supabase/sql/04_reservas.sql`](../supabase/sql/04_reservas.sql): carrito, solicitudes y reservas.
6. [`supabase/sql/05_admin_unico.sql`](../supabase/sql/05_admin_unico.sql) y, cuando quieras dejar un solo administrador, tu copia local `supabase/sql/05b_admin_unico.local.sql` (ver el paso 5b).
7. [`supabase/sql/07_cuentas_admin.sql`](../supabase/sql/07_cuentas_admin.sql): «Crear cuenta» desde el panel (ver el paso 5c).

### Volver a pegar tras el endurecimiento del 12 dic 2026 (CA-8.4, CA-8.6 y administrador único)

Si tu proyecto ya tenía los scripts, vuelve a pegar **completos** estos tres, **en este orden**: `03_cuentas.sql`, `04_reservas.sql` y `05_admin_unico.sql`. No pierden datos. Qué cambia:

- `03`: `reject_account` exige al menos 5 caracteres **visibles** en el motivo (un motivo de solo tabuladores o saltos de línea ya no pasa).
- `04`: `approve_request` falla con «La cuenta de esta persona no está habilitada.» si la cuenta del solicitante está bloqueada, rechazada o pendiente; `reject_request` exige 5 caracteres visibles.
- `05`: `fijar_administrador_unico` aborta sin cambiar nada si el correo elegido no puede quedar como administrador (ver el paso 5b).

No vuelvas a ejecutar `05b_admin_unico.local.sql` salvo que quieras cambiar de administrador.

Todos los scripts de `supabase/sql/` se pueden volver a ejecutar sin perder datos. **Ojo:** si vuelves a ejecutar el SQL del profesor, borra y recrea las tablas del catálogo; después vuelve a ejecutar el 02.

## 1. Activar el hook «Before User Created»

Este hook impide que se registren correos que no sean de la USFQ.

1. Ejecuta antes `03_cuentas.sql`, que crea la función.
2. Ve a **Authentication → Hooks** (enlace directo: `https://supabase.com/dashboard/project/_/auth/hooks`).
3. Elige el hook **Before User Created** y el tipo **Postgres** (en el menú puede aparecer como «SQL»).
4. Selecciona el esquema **public** y la función **hook_restrict_signup_by_email_domain**. *Por confirmar: la documentación no describe los nombres exactos de estos campos en el panel.*
5. Guarda y deja el hook **activado**.

Los permisos (GRANT a `supabase_auth_admin` y REVOKE a `anon`, `authenticated` y `public`) ya los pone el script. Este hook existe en el plan gratuito.

## 2. Confirmación de correo activada

1. Ve a **Authentication → Sign In / Providers → Email** (`https://supabase.com/dashboard/project/_/auth/providers`).
2. Deja **encendido** el interruptor **Confirm email**. Si lo apagas, las cuentas quedan confirmadas sin verificar el correo y el flujo de COCOA pierde su primera barrera.

## 3. Código de 6 dígitos con caducidad de 10 minutos

En la misma pantalla del proveedor **Email**:

1. **Email OTP expiration:** escribe **600** (segundos = 10 minutos). El valor por defecto es 1 hora.
   ⚠️ Este ajuste también rige los enlaces de confirmación, recuperación e invitación.
2. **Longitud del código:** la documentación dice que el código es de **6 dígitos**. *Por confirmar: si el panel muestra un campo «Email OTP length», déjalo en 6.*

Supabase permite, por defecto, pedir un código por usuario cada 60 segundos.

## 4. Plantillas de correo en español con el código

Ruta: **Authentication → Emails → Templates** (`https://supabase.com/dashboard/project/_/auth/templates`). *Por confirmar: el nombre exacto del menú; la URL sí está documentada.*

Edita dos plantillas para que muestren el código (`{{ .Token }}`) en lugar de un enlace. Según la documentación, el código de acceso sale de **«Magic link or OTP»**. Editamos también **«Confirm sign up»** porque es la que recibe una persona nueva.

**Confirm sign up**
- Asunto: `Tu código para entrar a Bodega COCOA`
- Cuerpo:
  ```html
  <h2>Bienvenido a Bodega COCOA</h2>
  <p>Tu código de verificación es:</p>
  <p style="font-size:28px;font-weight:bold;letter-spacing:6px">{{ .Token }}</p>
  <p>Vence en 10 minutos. Si no pediste este código, ignora este correo.</p>
  <p>Después de verificar tu correo, COCOA revisará tu cuenta antes de que puedas reservar.</p>
  ```

**Magic link or OTP**
- Asunto: `Tu código para entrar a Bodega COCOA`
- Cuerpo:
  ```html
  <h2>Entra a Bodega COCOA</h2>
  <p>Tu código de acceso es:</p>
  <p style="font-size:28px;font-weight:bold;letter-spacing:6px">{{ .Token }}</p>
  <p>Vence en 10 minutos. Si no pediste este código, ignora este correo.</p>
  ```

No incluyas `{{ .ConfirmationURL }}`: queremos que la persona escriba el código en la web.

## 5. Cargar tu correo de administrador

1. En tu computadora, copia `supabase/sql/03b_admins.ejemplo.sql` como `supabase/sql/03b_admins.local.sql`. Ese nombre está en `.gitignore` y nunca se sube.
2. En la copia, cambia `admin@ejemplo.invalid` por tu correo institucional real, en minúsculas. Si hay varios administradores, agrega una fila por cada uno.
3. Pega el contenido en el **SQL Editor** y pulsa **Run**.
4. Regístrate en la web con ese correo **usando el código** (sin contraseña) y verifícalo. Al confirmar, tu cuenta queda como **administrador habilitado**.
   - Si ya te habías registrado antes de cargar tu correo, el mismo script te promueve, pero solo si tu correo ya estaba verificado y la cuenta se creó con código.
   - **Una cuenta con contraseña no se promueve sola.** Es a propósito: evita que alguien registre antes tu correo con una contraseña suya y se quede con el rol de administrador cuando tú confirmes el código. Si te pasa, borra ese usuario en **Authentication → Users** y regístrate de nuevo con código.

## 5b. Dejar un solo administrador

Úsalo para que haya **una sola** persona administradora (por ejemplo, para la demostración). La función está en git sin ningún correo; el correo real va solo en tu copia local.

1. Ejecuta [`supabase/sql/05_admin_unico.sql`](../supabase/sql/05_admin_unico.sql) en el **SQL Editor** (después de `03_cuentas.sql`). Crea la función `private.fijar_administrador_unico`, que el cliente no puede ejecutar.
2. En tu computadora crea `supabase/sql/05b_admin_unico.local.sql` con una sola línea:
   ```sql
   select * from private.fijar_administrador_unico('<correo institucional>');
   ```
   Todo archivo `supabase/sql/*.local.sql` está en `.gitignore`: nunca se sube.
3. **Antes**, comprueba sin cambiar nada cómo está esa cuenta (cambia `<correo>`):
   ```sql
   select coalesce(encrypted_password, '') = '' as sin_contrasena,
          email_confirmed_at is not null      as confirmado
     from auth.users where email = '<correo>';
   ```
   - `true · true`: se promoverá. Sigue al punto 4.
   - Ninguna fila, `confirmado = false` o `sin_contrasena = false`: la función **aborta sin cambiar nada** y el administrador actual sigue siéndolo. Esa persona debe entrar primero en la web **con su código** (si la cuenta tiene contraseña, bórrala antes en **Authentication → Users**) y luego vuelves a ejecutar la línea.
   *Por confirmar:* no está comprobado en el proyecto real si Supabase guarda una contraseña interna en las cuentas creadas con código. Si esta consulta da `false` para una cuenta que sí entró con código, la misma condición de `03_cuentas.sql` tampoco la promueve; avísale al equipo antes de seguir.
   Para ensayar sin guardar nada, ejecuta `begin;`, la línea del punto 2 y `rollback;` juntas: ves la tabla de resultado y nada cambia.
4. Pega la línea del punto 2 en el **SQL Editor** y pulsa **Run**. En una sola transacción:
   - `admin_emails` queda solo con ese correo;
   - cualquier otro administrador vuelve a `estudiante` o `docente_personal` según su dominio, con el mismo `status`;
   - ese correo queda **administrador habilitado**. Antes de tocar nada, la función comprueba que se registró **con código** y lo confirmó; si no, aborta (ver abajo) y no cambia nada;
   - cada cambio queda en `audit_log`.
5. El resultado es una tabla `correo · accion`. Las acciones posibles:

| Acción | Qué significa |
| --- | --- |
| `quitado_de_admin_emails` / `agregado_a_admin_emails` | Cambios en la lista de correos de administradores |
| `quitado_rol_administrador` | Esa cuenta dejó de ser administradora (conserva su estado) |
| `promovido_a_administrador` | El correo elegido ya es administrador habilitado |
| `sin_cambios` | El correo elegido ya era administrador habilitado; si es la única fila, no cambió nada (repetirla no duplica) |

Errores posibles. En todos, **no se cambia nada** y el administrador actual sigue siéndolo:

| Mensaje | Qué hacer |
| --- | --- |
| «No se puede dejar a «…» como administrador: aún no tiene cuenta. No se cambió nada. Esa persona debe entrar primero con su código y luego volver a ejecutar esto.» | Que esa persona entre en la web con su código; luego vuelve a ejecutar la línea |
| «… aún no confirma su código. …» | Que escriba el código que le llegó; luego vuelve a ejecutar la línea |
| «… su cuenta se creó con contraseña (bórrala en Authentication → Users). …» | Borra esa cuenta en **Authentication → Users**, que entre de nuevo con código y vuelve a ejecutar la línea |
| «El correo «…» no es de un dominio permitido…» | Revisa el correo |
| «Otra cuenta pasó a administrador mientras se ejecutaba…» | Vuelve a ejecutarla |
| «No se puede quitar el rol a «…»: su dominio ya no está en allowed_email_domains…» | Vuelve a agregar ese dominio en `allowed_email_domains` o pide ayuda al equipo |
| «Esta función solo se ejecuta desde el SQL Editor de Supabase.» | Ejecútala desde el **SQL Editor**, no desde la web ni con una clave |

**Límite conocido:** mientras corre la función, no deshabilites cuentas desde /admin. Si alguien deshabilita al nuevo administrador justo en ese momento, puede quedar deshabilitado y sin otro administrador habilitado. Se arregla volviendo a ejecutar la línea.

### Cómo comprobar

| Consulta | Resultado esperado |
| --- | --- |
| `select email from public.admin_emails;` | 1 fila: el correo elegido |
| `select email, user_type, status from public.profiles where user_type = 'administrador';` | 1 fila: el correo elegido · `administrador` · `habilitado` |

## 5c. Pegar en Supabase: «Crear cuenta» (CA-8.1, 12 dic 2026)

El administrador puede crear una cuenta desde **/admin → Cuentas → Crear cuenta**. No se crea un usuario de Auth (eso exige `service_role`, que no se usa): el correo queda **preautorizado** y, cuando la persona entra por primera vez con su código, su cuenta nace **habilitada**.

En el **SQL Editor**, en este orden, cada archivo completo y **Run**:

1. **Otra vez** [`supabase/sql/03_cuentas.sql`](../supabase/sql/03_cuentas.sql). Cambió una sola función (`private.aplicar_confirmacion`, la que se ejecuta al confirmar el correo). Es idempotente: no borra datos. Si no pegas el 07, se comporta igual que antes.
2. [`supabase/sql/07_cuentas_admin.sql`](../supabase/sql/07_cuentas_admin.sql). Crea la tabla `preauthorized_emails` y las funciones `admin_crear_cuenta` y `admin_revocar_preautorizacion`. Es idempotente.

**⚠️ Pendiente de decisión (12 dic 2026):** hoy la preautorización, como la promoción a administrador, solo se aplica si la cuenta **no tiene contraseña**. Pero el código público de Supabase Auth (`internal/api/magic_link.go`, «Sign them up with temporary password») muestra que un usuario **nuevo** que entra con código recibe una **contraseña temporal aleatoria**. Si el servicio alojado hace lo mismo, ni la preautorización ni la promoción automática a administrador se aplicarán en el proyecto real: la cuenta quedará `pendiente`. Compruébalo con esta consulta de solo lectura sobre una cuenta creada con código (cambia `<correo>`):

```sql
select email, coalesce(encrypted_password, '') <> '' as tiene_contrasena, email_confirmed_at
  from auth.users where email = '<correo>';
```

Si `tiene_contrasena` es `true`, avisa al equipo: hay que cambiar la regla «sin contraseña» (ver el reporte del 12 dic). Las cuentas de demostración con contraseña (paso 7) tampoco se habilitan por esta vía.

### Cómo sé que funcionó

| Consulta | Resultado esperado |
| --- | --- |
| `select to_regclass('public.preauthorized_emails');` | `preauthorized_emails` (no `null`) |
| `select has_function_privilege('anon', 'public.admin_crear_cuenta(text, text)', 'execute') as anon_puede, has_function_privilege('authenticated', 'public.admin_crear_cuenta(text, text)', 'execute') as autenticado_puede;` | `false`, `true` (la función igual exige administrador dentro) |
| `select prosrc like '%preauthorized_emails%' from pg_proc where proname = 'aplicar_confirmacion';` | `true` (el 03 nuevo está aplicado) |
| Tras crear una cuenta en /admin: `select email, full_name, used_at, revoked_at from public.preauthorized_emails;` | Una fila con `used_at` y `revoked_at` vacíos |
| Tras el primer ingreso de esa persona: `select email, status from public.profiles where email = '<correo>';` | `habilitado`, y en la fila anterior `used_at` con fecha |

## 6. Envío de correos

**Lo que pasa hoy:** el correo integrado de Supabase **solo envía a las direcciones de los miembros del equipo** de la organización en Supabase (pestaña *Team*). A cualquier otra dirección responde «Email address not authorized.». Además, tiene un límite de **2 correos por hora** y no es para uso real. Un estudiante cualquiera **no recibiría su código**.

**Para estudiantes reales hace falta SMTP propio:**
1. Consigue una cuenta en un proveedor de correo transaccional que tenga un plan gratuito y te dé host, puerto, usuario y contraseña SMTP. Elegirlo es una decisión del equipo (ver la pregunta S22 del PRD).
2. Ve a **Authentication → SMTP Settings** (`https://supabase.com/dashboard/project/_/auth/smtp`) y activa el SMTP propio.
3. Llena el host, el puerto, el usuario, la contraseña, el remitente (por ejemplo `no-reply@tu-dominio`) y el nombre del remitente («Bodega COCOA»).
   **La contraseña SMTP se escribe solo en el panel.**
4. Con SMTP propio, el límite inicial es de 30 correos por hora. Se cambia en **Authentication → Rate Limits** (`https://supabase.com/dashboard/project/_/auth/rate-limits`).

Los avisos de COCOA (cuenta pendiente, aprobada, rechazada, deshabilitada) **no se envían todavía**: quedan en la tabla `email_outbox` con estado `pendiente`. El envío se construye después.

## 7. Plan B para la demostración: cuentas de prueba con contraseña

Si el día de la demo no hay SMTP propio:

1. Ve a **Authentication → Users → Add user → Create new user**. *Por confirmar: la opción **Auto Confirm User**; la documentación revisada no la describe.*
2. Usa un correo con dominio USFQ que **no sea de nadie**, porque el hook y el trigger rechazan cualquier otro dominio. Por ejemplo `demo-estudiante-01@estud.usfq.edu.ec`. No uses «+» porque también se rechaza. Ponle una contraseña larga y márcalo como confirmado.
3. Etiqueta la cuenta como demostración desde el SQL Editor:
   ```sql
   update public.profiles
      set full_name = 'DEMO · Estudiante 01', career = 'Cuenta de demostración'
    where email = 'demo-estudiante-01@estud.usfq.edu.ec';
   ```
4. La cuenta queda **pendiente**. Apruébala desde el panel de administrador de la web, que es justo parte del recorrido.
5. Después de la demo, borra esas cuentas desde **Authentication → Users**. Su perfil se borra solo; el historial en `audit_log` se conserva.

*Por confirmar:* si el hook «Before User Created» también se aplica a los usuarios creados desde el panel. Aunque no se aplique, el trigger de `03_cuentas.sql` rechaza los dominios no permitidos. En ese caso Supabase muestra un error genérico («Database error saving new user») en lugar del mensaje en español; la web deberá traducirlo.

**Las cuentas de demostración nunca deben estar en `admin_emails`.** Como tienen contraseña, no se promueven a administrador.

## Notas de seguridad que conviene saber

- **Cambio de correo:** si alguien cambia el correo de su cuenta, el nuevo también tiene que ser USFQ; si no, el cambio se rechaza. Si es válido, el perfil se actualiza y queda registrado en `audit_log`.
- **Un administrador puede deshabilitar a otro administrador**, pero no a sí mismo. Quitar un correo de `admin_emails` a mano **no** le quita el rol a quien ya es administrador. Para dejar un solo administrador y quitar el rol a los demás, usa el paso 5b.
- *Por confirmar:* qué hace Supabase con un usuario sin confirmar que se registró con contraseña cuando el dueño real del correo entra con código. Mientras tanto, la promoción automática a administrador ya está protegida (ver el paso 5).

## 8. Comprobar que `private` no está expuesto

Ve a **Project Settings → Data API** y revisa que **Exposed schemas** **no** incluya `private` (normalmente solo está `public`). *Por confirmar: la ruta exacta; la documentación revisada no la menciona.*

## Cómo sé que funcionó

Ejecuta cada consulta en el **SQL Editor**. Al lado va el resultado esperado.

| # | Consulta | Resultado esperado |
| --- | --- | --- |
| 1 | `select count(*) from pg_policies where schemaname = 'public' and policyname = 'lectura publica';` | `7` |
| 2 | `select has_column_privilege('anon', 'public.assets', 'cost_price', 'select') as costo, has_column_privilege('anon', 'public.assets', 'serial_number', 'select') as serie, has_column_privilege('anon', 'public.assets', 'status', 'select') as estado;` | `false`, `false`, `true` |
| 3 | `select has_table_privilege('anon', 'public.v_catalogo', 'select');` | `true` |
| 4 | `select domain, user_type from public.allowed_email_domains order by domain;` | 2 filas: `estud.usfq.edu.ec · estudiante` y `usfq.edu.ec · docente_personal` |
| 5 | `select public.hook_restrict_signup_by_email_domain('{"user":{"email":"a@gmail.com"}}');` | `{"error": {"message": "Usa tu correo USFQ (…@estud.usfq.edu.ec o …@usfq.edu.ec).", "http_code": 403}}` |
| 6 | `select public.hook_restrict_signup_by_email_domain('{"user":{"email":"a@estud.usfq.edu.ec"}}');` | `{}` |
| 7 | `select tgname from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal order by 1;` | Incluye `cocoa_al_cambiar_correo`, `cocoa_al_confirmar_correo` y `cocoa_al_crear_usuario` |
| 8 | `select relname, relrowsecurity from pg_class where relname in ('profiles', 'admin_emails', 'allowed_email_domains', 'audit_log', 'email_outbox');` | 5 filas, todas `true` |
| 9 | `select has_function_privilege('anon', 'public.approve_account(uuid)', 'execute') as anon_aprueba, has_function_privilege('authenticated', 'public.hook_restrict_signup_by_email_domain(jsonb)', 'execute') as auth_hook;` | `false`, `false` |
| 10 | `select p.proname, r.rolname as dueno from pg_proc p join pg_roles r on r.oid = p.proowner where p.proname in ('approve_account', 'reject_account', 'is_admin');` y `select tablename, tableowner from pg_tables where tablename = 'profiles';` | El mismo dueño (`postgres`) en las funciones y en `profiles`: así las funciones del administrador no quedan frenadas por RLS |
| 11 | Tras registrarte con tu correo de administrador: `select email, user_type, status from public.profiles;` | Tu fila con `administrador` y `habilitado` |
| 12 | Tras registrar a otra persona: `select kind, to_role, status from public.email_outbox order by id desc limit 5;` | Una fila `account_pending · administradores · pendiente` |
| 13 | Intento con un correo de Gmail desde la web | No se crea la cuenta y se muestra el mensaje «Usa tu correo USFQ…» |
