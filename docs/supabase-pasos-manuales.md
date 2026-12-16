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
7. [`supabase/sql/06_editar_solicitud.sql`](../supabase/sql/06_editar_solicitud.sql): el administrador edita fechas y equipos de una solicitud (ver el paso 5d). Va **después** del 04.
8. [`supabase/sql/06b_entrega.sql`](../supabase/sql/06b_entrega.sql): entrega con checklist y devolución (ver el paso 5e). Va **después** del 04.
9. [`supabase/sql/06c_notificaciones.sql`](../supabase/sql/06c_notificaciones.sql) y luego tu copia local `supabase/sql/06c_token.local.sql`: correos de avisos (ver el paso 5g). Van **después** del 06b y **antes** del 07.
10. [`supabase/sql/07_cuentas_admin.sql`](../supabase/sql/07_cuentas_admin.sql): «Crear cuenta» desde el panel (ver el paso 5c).
11. [`supabase/sql/07b_calificaciones.sql`](../supabase/sql/07b_calificaciones.sql): calificaciones, multas y sanciones (ver el paso 5f). Va **después** del 03.
- [`supabase/sql/07c_kits_admin.sql`](../supabase/sql/07c_kits_admin.sql): kits desde el panel (ver el bloque «Kits (07c)»). Va **después** del 07b.

El orden es el numérico: **02 → 03 → 04 → 05 → 06 → 06b → 06c → 07 → 07b → 07c**. Los `*.local.sql` van justo después del archivo que completan (`03b` tras el 03, `05b` tras el 05, `06c_token` tras el 06c).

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
   - Si ya te habías registrado antes de cargar tu correo, el mismo script te promueve si tu correo ya estaba verificado.
   - **Al promoverte se anula la contraseña de la cuenta.** Supabase Auth le pone una contraseña temporal a toda cuenta creada con código; al anularla, nadie que haya registrado antes tu correo con una contraseña suya conserva el acceso. Desde entonces entras solo con código.
   - **Una cuenta creada ya confirmada y con contraseña** (por ejemplo, desde **Authentication → Users**) no se promueve sola: queda `pendiente`.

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
   select email_confirmed_at is not null as confirmado
     from auth.users where email = '<correo>';
   ```
   - `true`: se promoverá. Sigue al punto 4.
   - Ninguna fila o `false`: la función **aborta sin cambiar nada** y el administrador actual sigue siéndolo. Esa persona debe entrar primero en la web **con su código** y luego vuelves a ejecutar la línea.
   Para ensayar sin guardar nada, ejecuta `begin;`, la línea del punto 2 y `rollback;` juntas: ves la tabla de resultado y nada cambia.
4. Pega la línea del punto 2 en el **SQL Editor** y pulsa **Run**. En una sola transacción:
   - `admin_emails` queda solo con ese correo;
   - cualquier otro administrador vuelve a `estudiante` o `docente_personal` según su dominio, con el mismo `status`;
   - ese correo queda **administrador habilitado**. Antes de tocar nada, la función comprueba que ya confirmó su correo; si no, aborta (ver abajo) y no cambia nada;
   - si esa cuenta tiene contraseña (la temporal de Supabase Auth o la de alguien que registró antes el correo), **se anula**: desde entonces entra solo con código;
   - cada cambio queda en `audit_log`.
5. El resultado es una tabla `correo · accion`. Las acciones posibles:

| Acción | Qué significa |
| --- | --- |
| `contrasena_anulada` | Se anuló la contraseña de la cuenta elegida |
| `quitado_de_admin_emails` / `agregado_a_admin_emails` | Cambios en la lista de correos de administradores |
| `quitado_rol_administrador` | Esa cuenta dejó de ser administradora (conserva su estado) |
| `promovido_a_administrador` | El correo elegido ya es administrador habilitado |
| `sin_cambios` | El correo elegido ya era administrador habilitado; si es la única fila, no cambió nada (repetirla no duplica) |

Errores posibles. En todos, **no se cambia nada** y el administrador actual sigue siéndolo:

| Mensaje | Qué hacer |
| --- | --- |
| «No se puede dejar a «…» como administrador: aún no tiene cuenta. No se cambió nada. Esa persona debe entrar primero con su código y luego volver a ejecutar esto.» | Que esa persona entre en la web con su código; luego vuelve a ejecutar la línea |
| «… aún no confirma su código. …» | Que escriba el código que le llegó; luego vuelve a ejecutar la línea |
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

1. **Otra vez** [`supabase/sql/03_cuentas.sql`](../supabase/sql/03_cuentas.sql). Cambió lo que pasa al confirmar el correo: el trigger `cocoa_al_confirmar_correo` ahora corre **antes** de guardar la confirmación (se cambia con `create or replace`, sin borrarlo) y `private.aplicar_confirmacion` tiene otra firma (el script borra la vieja). Es idempotente: no borra datos.
2. **Otra vez** [`supabase/sql/05_admin_unico.sql`](../supabase/sql/05_admin_unico.sql), si ya lo tenías (paso 5b). Ahora anula la contraseña en vez de abortar.
3. [`supabase/sql/07_cuentas_admin.sql`](../supabase/sql/07_cuentas_admin.sql). Crea la tabla `preauthorized_emails` y las funciones `admin_crear_cuenta` y `admin_revocar_preautorizacion`. Es idempotente.

Si usas la plantilla `03b_admins.ejemplo.sql`, vuelve a copiarla en tu `03b_admins.local.sql`: también cambió.

**Contraseña temporal (decidido el 12 dic 2026):** Supabase Auth le pone una **contraseña temporal aleatoria** a toda cuenta nueva creada con código, así que «no tener contraseña» no sirve para reconocerlas. Ahora la preautorización y la promoción a administrador se aplican **en el instante en que la persona confirma su correo con el código**, y en esa misma operación la base **anula la contraseña** de esa cuenta. Así nadie que haya registrado antes el correo con una contraseña suya conserva el acceso. Una cuenta creada ya confirmada **con** contraseña (paso 7) no se habilita ni se promueve por esta vía: se aprueba a mano.

Para comprobarlo, que una persona preautorizada (o un correo de `admin_emails`) entre por primera vez con su código y corre esta consulta de solo lectura (cambia `<correo>`):

```sql
select u.email,
       coalesce(u.encrypted_password, '') <> '' as tiene_contrasena,
       u.email_confirmed_at is not null          as confirmado,
       p.user_type, p.status
  from auth.users u join public.profiles p on p.id = u.id
 where u.email = '<correo>';
```

Esperado: `tiene_contrasena = false`, `confirmado = true` y `status = habilitado` (con `user_type = administrador` si es de `admin_emails`). Si sale `tiene_contrasena = true` o `status = pendiente`, avisa al equipo con el resultado de esa consulta.

**Prueba de toma previa (opcional, con un correo de prueba tuyo):** regístralo primero con una contraseña desde un cliente de Supabase (sin confirmarlo), preautorízalo en /admin, entra en la web con el código y después intenta iniciar sesión con aquella contraseña: debe fallar.

**Condiciones para que funcione:**
- **«Confirm email»** debe seguir encendido (paso 2). Si se apaga, las cuentas nacen ya confirmadas con su contraseña temporal y todas quedan `pendiente`, sin ningún error visible.
- **Solo el proveedor de correo activo.** Cualquier paso de «sin confirmar» a «confirmado» cuenta como confirmación por código. Si se activa otro proveedor (Google, Azure…) o se confirma a mano desde el panel, un correo de `admin_emails` o preautorizado también se promovería o se habilitaría.

**Riesgo aceptado:** si una cuenta ya está `pendiente` y el administrador la habilita (con «Crear cuenta» o «Aprobar»), su contraseña **no** se toca. Si alguien registró antes ese correo con una contraseña suya, quien la borra es Supabase Auth cuando el dueño pide su código; eso no se ha comprobado en el proyecto real.

### Cómo sé que funcionó

| Consulta | Resultado esperado |
| --- | --- |
| `select to_regclass('public.preauthorized_emails');` | `preauthorized_emails` (no `null`) |
| `select has_function_privilege('anon', 'public.admin_crear_cuenta(text, text)', 'execute') as anon_puede, has_function_privilege('authenticated', 'public.admin_crear_cuenta(text, text)', 'execute') as autenticado_puede;` | `false`, `true` (la función igual exige administrador dentro) |
| `select oid::regprocedure from pg_proc where proname = 'aplicar_confirmacion';` | 1 fila: `private.aplicar_confirmacion(uuid,boolean)` (el 03 nuevo está aplicado) |
| `select pg_get_triggerdef(oid) from pg_trigger where tgname = 'cocoa_al_confirmar_correo';` | Empieza con `CREATE TRIGGER cocoa_al_confirmar_correo BEFORE UPDATE OF email_confirmed_at` |
| Tras crear una cuenta en /admin: `select email, full_name, used_at, revoked_at from public.preauthorized_emails;` | Una fila con `used_at` y `revoked_at` vacíos |
| Tras el primer ingreso de esa persona: `select email, status from public.profiles where email = '<correo>';` | `habilitado`, y en la fila anterior `used_at` con fecha |

## 5d. Pegar en Supabase: «Editar» solicitudes (CA-9.1 a CA-9.5, 13 dic 2026)

El administrador puede cambiar fechas y equipos de una solicitud **pendiente** o **aprobada** desde **/admin → Solicitudes → Editar**. La base revisa la disponibilidad en la nueva ventana; si un equipo no cabe, no cambia nada.

En el **SQL Editor**, en este orden, cada archivo completo y **Run**:

1. **Otra vez** [`supabase/sql/04_reservas.sql`](../supabase/sql/04_reservas.sql). La asignación de unidades de `submit_request` pasó a una función privada compartida (`private.asignar_unidades`), sin cambiar su comportamiento, y el aviso `request_edited` se agregó a la cola de correos. Es idempotente: no borra datos.
2. [`supabase/sql/06_editar_solicitud.sql`](../supabase/sql/06_editar_solicitud.sql). Crea la función `edit_request`. Si el 04 nuevo no está aplicado, se detiene con «Falta la versión nueva de 04_reservas.sql: vuelve a pegarlo completo antes que este script.» y no cambia nada. Es idempotente.

Si algún día vuelves a pegar el 04, no hace falta volver a pegar el 06 (la función sigue ahí), pero hacerlo no daña nada.

### Cómo sé que funcionó

| Consulta | Resultado esperado |
| --- | --- |
| `select oid::regprocedure from pg_proc where proname in ('edit_request', 'asignar_unidades') order by 1;` | 2 filas: `private.asignar_unidades(bigint,tstzrange)` y `edit_request(bigint,timestamp with time zone,timestamp with time zone,jsonb,text)` |
| `select has_function_privilege('anon', 'public.edit_request(bigint, timestamptz, timestamptz, jsonb, text)', 'execute') as anon_puede, has_function_privilege('authenticated', 'public.edit_request(bigint, timestamptz, timestamptz, jsonb, text)', 'execute') as autenticado_puede, has_function_privilege('authenticated', 'private.asignar_unidades(bigint, tstzrange)', 'execute') as privada;` | `false`, `true`, `false` (la función igual exige administrador dentro) |
| `select pg_get_constraintdef(oid) like '%request_edited%' from pg_constraint where conname = 'email_outbox_kind_check';` | `true` |
| Tras editar una solicitud en /admin: `select action, details->'cambios' from public.audit_log where action = 'request_edited' order by id desc limit 1;` | Una fila con lo que cambió |
| Y: `select kind, to_email, payload->'cambios' from public.email_outbox where kind = 'request_edited' order by id desc limit 1;` | El aviso para la persona solicitante |

## 5e. Pegar en Supabase: entrega y devolución (CA-10.1 a CA-10.5, 13 dic 2026)

El administrador entrega una solicitud **aprobada** desde **/admin → Solicitudes → Entregar**. Marca cada equipo en un checklist, la solicitud pasa a **En préstamo** y se descarga el comprobante en PDF. Después registra la devolución con el mismo checklist, y la solicitud pasa a **Devuelta** con sus unidades libres.

En el **SQL Editor**, en este orden, cada archivo completo y **Run**:

1. **Otra vez** [`supabase/sql/04_reservas.sql`](../supabase/sql/04_reservas.sql). Agrega a `requests` las columnas `delivered_by`, `delivered_at`, `returned_by` y `returned_at` (vacías en las solicitudes que ya existen). Agrega el aviso `request_delivered` a la cola de correos y suma esas columnas **al final** de las vistas `admin_requests` y `my_requests`; las columnas que ya tenían no cambian. Es idempotente: no borra datos.
2. [`supabase/sql/06b_entrega.sql`](../supabase/sql/06b_entrega.sql). Crea las funciones `deliver_request` y `return_request` (y borra sus versiones de prueba anteriores, si existían). Si el 04 nuevo no está aplicado, se detiene con «Falta la versión nueva de 04_reservas.sql (entrega y devolución): vuelve a pegarlo completo antes que este script.» y no cambia nada. Es idempotente.

Si algún día vuelves a pegar el 04, no hace falta volver a pegar el 06b (las funciones siguen ahí), pero hacerlo no daña nada.

### Cómo sé que funcionó

| Consulta | Resultado esperado |
|---|---|
| `select oid::regprocedure from pg_proc where proname in ('deliver_request', 'return_request', 'exigir_checklist', 'nombre_visible') order by 1;` | 4 filas: `deliver_request(bigint,jsonb)`, `return_request(bigint,jsonb)`, `private.exigir_checklist(bigint,jsonb,text)` y `private.nombre_visible(uuid)` |
| `select has_function_privilege('anon', 'public.deliver_request(bigint, jsonb)', 'execute') as anon_puede, has_function_privilege('authenticated', 'public.deliver_request(bigint, jsonb)', 'execute') as autenticado_puede, has_function_privilege('authenticated', 'private.exigir_checklist(bigint, jsonb, text)', 'execute') as privada;` | `false`, `true`, `false` (la función igual exige administrador dentro) |
| `select column_name from information_schema.columns where table_name = 'admin_requests' order by ordinal_position desc limit 6;` | `returned_at`, `returned_by_name`, `returned_by`, `delivered_at`, `delivered_by_name`, `delivered_by` |
| `select pg_get_constraintdef(oid) like '%request_delivered%' from pg_constraint where conname = 'email_outbox_kind_check';` | `true` |
| Tras entregar una solicitud en /admin: `select status, delivered_by is not null as quien, delivered_at from public.requests where id = <id>;` | `en_prestamo`, `true` y la hora de la entrega |
| Y: `select action, details->>'antes_del_inicio' from public.audit_log where action = 'request_delivered' order by id desc limit 1;` | Una fila; `true` si se entregó antes del inicio de la ventana |
| Tras registrar la devolución: `select count(*) from public.asset_reservations where request_id = <id> and active;` | `0` (las unidades quedaron libres) |

## 5f. Pegar en Supabase: calificaciones, multas y bloqueo (CA-8.2 a CA-8.6, 12 dic 2026)

En el **SQL Editor**, en este orden, cada archivo completo y **Run**:

1. **Otra vez** [`supabase/sql/03_cuentas.sql`](../supabase/sql/03_cuentas.sql). Agrega `private.caracteres_visibles` y hace que `disable_account` («Bloquear») y `reject_account` cuenten solo caracteres visibles en el motivo. Sin cambios de firma. Es idempotente: no borra datos.
2. [`supabase/sql/07b_calificaciones.sql`](../supabase/sql/07b_calificaciones.sql). Crea `account_ratings`, `account_sanctions` y las funciones `admin_calificar_cuenta`, `admin_registrar_sancion`, `admin_cumplir_sancion`, `admin_historial_cuenta` y `admin_promedios_calificacion`. Es idempotente. Si falla con «Falta 03_cuentas.sql…», pega primero el 03.

**Si ya habías pegado el 07b antes del 15 dic 2026, vuelve a pegarlo completo** (solo el 07b; el 03 no cambió). Cambian dos mensajes y una regla, sin tocar firmas, tablas ni datos: calificar o sancionar la propia cuenta dice «No puedes calificar ni sancionar tu propia cuenta.», y el monto de una multa ya no se redondea (más de 2 decimales o más de 99999.99 se rechazan). Comprobación: `select prosrc like '%99999.99%' from pg_proc where proname = 'admin_registrar_sancion';` → `true` (con el 07b viejo da `false`).

### Cómo sé que funcionó

| Consulta | Resultado esperado |
| --- | --- |
| `select to_regclass('public.account_ratings'), to_regclass('public.account_sanctions');` | Los dos nombres (no `null`) |
| `select private.caracteres_visibles(E'\t\t\t\t\t');` | `0` |
| `select has_function_privilege('anon', 'public.admin_calificar_cuenta(uuid, integer, text, text[])', 'execute');` | `false` |
| `select relrowsecurity from pg_class where relname in ('account_ratings', 'account_sanctions');` | `true` y `true` |

## 5g. Pegar en Supabase: correos de avisos (CA-12.1 a CA-12.7, 13 dic 2026)

Los avisos de la cola `email_outbox` salen por correo de verdad. El administrador recibe uno cuando hay una solicitud nueva o una cuenta por revisar, y un recordatorio a las 6 horas. Esos avisos solo salen entre las 06:30 y las 23:30; lo de la madrugada llega junto a las 06:30. A la persona le llegan en el acto los avisos de cuenta y de solicitud. Cómo funciona todo, los secretos de GitHub y cómo probar: [notificaciones.md](notificaciones.md).

En el **SQL Editor**, en este orden, cada archivo completo y **Run**:

1. [`supabase/sql/06c_notificaciones.sql`](../supabase/sql/06c_notificaciones.sql). Agrega columnas a `email_outbox` (asunto, texto, enlace, `send_after`…), los avisos por administrador, el horario y las funciones del script de envío. Si el 04 no está aplicado, se detiene con «Falta 04_reservas.sql: ejecútalo antes que este script.» y no cambia nada. **La primera vez** marca como `omitido` todos los avisos que ya estaban en la cola (de pruebas anteriores): esos no se envían jamás. Es idempotente: volver a pegarlo no omite avisos nuevos.
2. Tu copia local `supabase/sql/06c_token.local.sql`, hecha a partir de [`06c_token.ejemplo.sql`](../supabase/sql/06c_token.ejemplo.sql) con el token que generaste (`openssl rand -hex 24`). Ese archivo no se sube a git.

Si algún día vuelves a pegar el 03 o el 04, no hace falta volver a pegar el 06c, pero hacerlo no daña nada.

**Si ya pegaste el 07** (lo normal, porque ya está en el repositorio), pega igual el 06c y su token. No hace falta volver a pegar el 07.

**Ojo, la primera vez:** también quedan `omitido` las invitaciones «COCOA creó tu cuenta» (07) que estuvieran pendientes en la cola. Esas personas no recibirán ese correo, pero igual pueden entrar con su código.

### Cómo sé que funcionó

| Consulta | Resultado esperado |
|---|---|
| `select oid::regprocedure from pg_proc where proname in ('mail_enqueue_reminders', 'mail_take_pending', 'mail_mark', 'hora_envio_admin', 'set_mail_token') order by 1;` | 5 filas |
| `select count(*) from private.mail_token;` | `1` (el token está fijado; solo se guarda su hash) |
| `select to_char(private.hora_envio_admin('2026-12-14 02:00-05') at time zone 'America/Guayaquil', 'HH24:MI');` | `06:30` |
| `select status, count(*) from public.email_outbox group by 1;` | Las filas que ya había antes del 06c, en `omitido` |
| `select has_function_privilege('authenticated', 'public.mail_mark(text, bigint[], boolean, text)', 'execute');` | `false` |

## Kits (07c): pegar en Supabase (CA-11.1 a CA-11.4, 13 dic 2026)

El administrador crea y edita kits (nombre, descripción y equipos × cantidad) desde la pestaña «Kits» de `/admin`, y los archiva o restaura. No cambia el SQL del profesor: escribe filas en sus tablas `kits` y `kit_items` y guarda el archivado en una tabla aparte.

En el **SQL Editor**, **después del 07b**, el archivo completo y **Run**:

- [`supabase/sql/07c_kits_admin.sql`](../supabase/sql/07c_kits_admin.sql). Crea la tabla `kit_archive`, una política que oculta los kits archivados del catálogo (`v_kits`), un trigger que impide agregarlos al carrito y las funciones `admin_listar_kits`, `admin_guardar_kit` y `admin_archivar_kit`. Si falla con «Falta 03_cuentas.sql…» o «Falta 04_reservas.sql…», pega primero ese archivo. Es idempotente: no borra datos.

Archivar un kit lo quita de los carritos que lo tenían (el carrito no reserva). Las solicitudes ya enviadas no cambian: guardan los equipos del kit, no el kit.

### Cómo sé que funcionó

| Consulta | Resultado esperado |
| --- | --- |
| `select to_regclass('public.kit_archive');` | `kit_archive` (no `null`) |
| `select polname, polpermissive from pg_policy where polrelid = 'public.kits'::regclass;` | Incluye `kits: ocultar archivados` con `polpermissive = false` |
| `select tgname from pg_trigger where tgrelid = 'public.cart_items'::regclass and tgname = 'cocoa_kit_archivado';` | 1 fila |
| `select has_function_privilege('anon', 'public.admin_guardar_kit(bigint, text, text, jsonb)', 'execute');` | `false` |

## Catálogo completo del profesor

El ZIP del catálogo completo trae un `catalogo.sql` que **no se pega tal cual**: hace `drop table … cascade`, renumera los ids y recrea las políticas «lectura publica». Eso volvería a exponer `cost_price` y borraría las llaves foráneas de 04 y 07c. En su lugar, un generador arma dos scripts que **reemplazan solo los datos** y conservan nuestro esquema, políticas, vistas y permisos. Los dos quedan fuera de git (`*.local.sql`).

Los ids del completo **no coinciden** con los del demo (0 de 30 productos, 0 de 100 unidades), así que es un reemplazo completo. Se pierden **todas** las solicitudes y carritos de prueba. No se pierden cuentas, perfiles, `audit_log`, correos, calificaciones ni sanciones.

### Orden

1. **Fotos (tú):** sube al bucket público `catalogo` los 246 archivos de `datos-profesor/catalogo_completo_estudiantes/fotos/` (los puedes reducir de peso, pero **con el mismo nombre de archivo**), sueltos, sin subcarpeta. Las URL se arman con ese nombre.
2. **Generar (en la terminal, desde la raíz del repo):** `node scripts/catalogo-completo/generar.mjs`. Lee `datos-profesor/catalogo_completo_estudiantes/catalogo.sql` y escribe `supabase/sql/08a_limpiar_pruebas.local.sql` y `supabase/sql/08_catalogo_completo.local.sql`. Solo copia INSERT con datos simples (números, textos, `null`, `true`/`false`) y el UPDATE y los `setval` con su texto exacto. Si el archivo trae cualquier otra cosa o los conteos no cuadran, no genera nada, borra los 08/08a de una corrida anterior y dice por qué. Antes de pegar, revisa la línea «Fuente:» del 08.
3. **URL:** en el 08, en la línea ⚙️, cambia `https://TU-PROYECTO.supabase.co` por tu Project URL (Project Settings → API). Es pública; sin `/rest/v1`.
4. **SQL Editor → 08a** (completo, **Run**). Borra completas `stock_reservations`, `asset_reservations`, `request_items`, `requests`, `cart_items`, `carts` y `kit_archive`, y avisa cuántas filas borró de cada una.
5. **SQL Editor → 08** (completo, **Run**; pesa unos 370 KB). Si Supabase avisa de operaciones destructivas, es por los `delete` de las 7 tablas del catálogo. El 08 se detiene sin cambiar nada si:
   - falta la cadena (04 y 07c);
   - no pusiste la URL;
   - quedan datos de prueba (corre el 08a primero);
   - al final no hay 508 productos, 965 unidades, 179 lotes, 81 kits, 578 componentes, 17 categorías y 228 fotos;
   - cambió alguna política, llave, disparador, permiso o RLS del catálogo;
   - anon puede leer `cost_price`, `serial_number` o `notes`;
   - `v_catalogo` o `v_kits` cambiaron de columnas.

**No hay que volver a pegar** 02 ni ningún otro script: las tablas no se recrean.

Si el SQL Editor muestra «current transaction is aborted» después de un error, ejecuta `rollback;` y vuelve a correr el script.

**Ids reutilizados:** los ids del demo pasan a ser otros equipos y kits. El `audit_log` (por ejemplo, «kit 1 archivado») y los avisos ya escritos en `email_outbox` siguen nombrando los ids viejos. Son historia: no se corrigen. Si quedaron avisos de solicitudes `pendiente` de envío, revísalos con `select id, kind, status from email_outbox where status = 'pendiente' and kind like 'request_%';` antes de correr el envío de correos.

### Cómo sé que funcionó

| Consulta | Resultado esperado |
| --- | --- |
| `select (select count(*) from products) p, (select count(*) from assets) a, (select count(*) from kits) k;` | `508`, `965`, `81` |
| `select count(*) filter (where category is null), count(*) filter (where image_url is null) from v_catalogo;` | `289`, `298` (así viene del profesor) |
| `select count(*) from pg_policies where schemaname = 'public' and policyname in ('lectura publica', 'kits: ocultar archivados');` | `8` |
| `select has_column_privilege('anon', 'public.assets', 'cost_price', 'select');` | `false` |
| `select conname from pg_constraint where confrelid = 'public.products'::regclass and conrelid not in ('public.assets'::regclass, 'public.stock_items'::regclass, 'public.product_images'::regclass, 'public.kit_items'::regclass) order by 1;` | `cart_items_product_id_fkey`, `request_items_product_id_fkey` |
| `select url from product_images limit 1;` | Empieza con tu Project URL; ábrela en el navegador y debe verse la foto |
| `select count(*) from (select storage_path p from product_images union select image_path from kits where image_path is not null) f where not exists (select 1 from storage.objects o where o.bucket_id = 'catalogo' and o.name = f.p);` | `0` (ninguna foto falta en el bucket) |

### Marcha atrás (volver al demo)

1. `node scripts/catalogo-completo/generar.mjs data-private/catalogo_demo.sql`: regenera los dos scripts con el demo. El generador usa su parámetro `demo.project_url` y reemplaza la URL que trae ese archivo por la de ejemplo.
2. Pon tu URL en la línea ⚙️ del 08 y pega **08a** y luego **08**. Se comprueban los 30 productos, 100 unidades, 10 lotes, 5 kits, 19 componentes, 13 categorías y 33 fotos.

Las pruebas están en `supabase/tests/08_catalogo_completo.test.mjs` (se saltan si faltan `datos-profesor/` o `data-private/`).

## 6. Envío de correos

**Lo que pasa hoy:** el correo integrado de Supabase **solo envía a las direcciones de los miembros del equipo** de la organización en Supabase (pestaña *Team*). A cualquier otra dirección responde «Email address not authorized.». Además, tiene un límite de **2 correos por hora** y no es para uso real. Un estudiante cualquiera **no recibiría su código**.

**Para estudiantes reales hace falta SMTP propio:**
1. Consigue una cuenta en un proveedor de correo transaccional que tenga un plan gratuito y te dé host, puerto, usuario y contraseña SMTP. Elegirlo es una decisión del equipo (ver la pregunta S22 del PRD).
2. Ve a **Authentication → SMTP Settings** (`https://supabase.com/dashboard/project/_/auth/smtp`) y activa el SMTP propio.
3. Llena el host, el puerto, el usuario, la contraseña, el remitente (por ejemplo `no-reply@tu-dominio`) y el nombre del remitente («Bodega COCOA»).
   **La contraseña SMTP se escribe solo en el panel.**
4. Con SMTP propio, el límite inicial es de 30 correos por hora. Se cambia en **Authentication → Rate Limits** (`https://supabase.com/dashboard/project/_/auth/rate-limits`).

Los avisos de COCOA (cuentas y solicitudes) **no usan** el SMTP de Supabase Auth. Los envía el script `scripts/enviar-correos.mjs` desde GitHub Actions, con su propia cuenta SMTP (ver el paso 5g y [notificaciones.md](notificaciones.md)).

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

**Las cuentas de demostración nunca deben estar en `admin_emails`.** Como se crean ya confirmadas y con contraseña, no se promueven a administrador. Ojo: si luego ejecutas `05` o `03b` sobre una de ellas, su contraseña se anula.

## Notas de seguridad que conviene saber

- **Cambio de correo:** si alguien cambia el correo de su cuenta, el nuevo también tiene que ser USFQ; si no, el cambio se rechaza. Si es válido, el perfil se actualiza y queda registrado en `audit_log`.
- **Un administrador puede deshabilitar a otro administrador**, pero no a sí mismo. Quitar un correo de `admin_emails` a mano **no** le quita el rol a quien ya es administrador. Para dejar un solo administrador y quitar el rol a los demás, usa el paso 5b.
- **Toma previa:** si alguien registra antes un correo ajeno con una contraseña suya, cuando el dueño real confirma con su código la cuenta se promueve o se habilita **solo** si es de `admin_emails` o está preautorizada, y en ese caso la contraseña se anula. Las demás cuentas quedan `pendiente` con su contraseña: el administrador decide.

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
