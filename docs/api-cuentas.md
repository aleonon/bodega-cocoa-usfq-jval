# API de cuentas para la interfaz

> Funciones de la base para gestionar cuentas desde el panel del administrador. Scripts: [`03_cuentas.sql`](../supabase/sql/03_cuentas.sql) y [`07_cuentas_admin.sql`](../supabase/sql/07_cuentas_admin.sql). En el cliente, **solo** [`client/src/api/cuentasAdmin.ts`](../client/src/api/cuentasAdmin.ts) las llama.
> Todas son `SECURITY DEFINER` con `search_path = ''`, validan **dentro** que quien llama sea administrador habilitado (`auth.uid()`), dejan fila en `audit_log` y no se pueden ejecutar sin sesión (`REVOKE` a `public` y `anon`). Actualizado: 12 dic 2026.

## Lecturas (RLS)

| Tabla | Quién lee | Columnas que usa la interfaz |
| --- | --- | --- |
| `profiles` | Cada persona su fila; el administrador, todas | `id, email, full_name, user_type, status, rejection_reason, created_at` |
| `preauthorized_emails` | Solo el administrador | `email, full_name, created_at` (filtrando `used_at is null` y `revoked_at is null`) |

Nadie escribe estas tablas directamente: solo por las funciones de abajo (y el trigger de confirmación del correo).

## `approve_account(p_id uuid)` · 03

`pendiente` → `habilitado` (CA-1.5). Encola `account_approved` en `email_outbox`.

## `reject_account(p_id uuid, p_reason text)` · 03

`pendiente` → `rechazado` con motivo de 5 a 500 caracteres (CA-1.6). Encola `account_rejected`.

## `admin_crear_cuenta(p_email text, p_nombre text)` · 07 · CA-8.1

Crea una cuenta **por preautorización** (no crea un usuario de Auth: eso exige `service_role`, decisión RC2-04).

- `p_email`: correo USFQ. Se recortan espacios y se pasa a minúsculas. Mismo criterio que el hook de registro: un solo «@», sin «+», dominio exacto `estud.usfq.edu.ec` o `usfq.edu.ec`.
- `p_nombre`: nombre y apellido, obligatorio, máximo 120 caracteres. Se recortan espacios, tabuladores y saltos de línea (CA-8.6).
- Devuelve `{"resultado": "preautorizada"}` (la persona aún no tiene cuenta: nacerá habilitada en su primer ingreso con código) o `{"resultado": "habilitada"}` (ya tenía una cuenta `pendiente` y queda habilitada al instante, como con `approve_account`).
- Si el perfil existe en `sin_verificar`, la preautorización se aplica cuando confirme su correo.
- Encola en `email_outbox` un aviso `kind = 'account_approved'` con `payload.asunto = 'COCOA creó tu cuenta'` y `payload.origen = 'preautorizacion'` (el envío lo hace otro proceso).
- `audit_log`: `admin_create_account` (y `approve_account` si estaba pendiente).

**Primer ingreso:** cuando la persona confirma su correo con el código, `private.aplicar_confirmacion` (03) busca una preautorización vigente para ese correo. Si existe, el perfil queda `habilitado` con el nombre dado, la preautorización se marca como usada y queda `preauthorized_first_login` en `audit_log`. En esa misma operación se **anula la contraseña** de la cuenta (Supabase Auth le pone una temporal a toda cuenta creada con código), con `password_cleared_on_confirm` en `audit_log`: así nadie que haya registrado antes el correo con una contraseña suya conserva el acceso. Una cuenta creada ya confirmada con contraseña (desde el panel) no se habilita por esta vía. La promoción a administrador sigue siendo solo por `admin_emails`.

## `admin_revocar_preautorizacion(p_email text)` · 07 · CA-8.1

Quita una preautorización que **todavía espera su primer ingreso**. Si luego la persona entra, su cuenta queda `pendiente` como cualquier otra. `audit_log`: `admin_revoke_preauthorization`. Se puede volver a crear la cuenta para ese correo después.

## Errores (en español, se muestran tal cual)

| Función | Código | Mensaje |
| --- | --- | --- |
| todas | `42501` | «Necesitas iniciar sesión.» |
| todas | `42501` | «Solo un administrador de COCOA puede hacer esto.» (el cliente lo muestra como «No tienes permiso para esta acción.») |
| `admin_crear_cuenta` | `22023` | «El correo debe ser USFQ (…@estud.usfq.edu.ec o …@usfq.edu.ec).» |
| `admin_crear_cuenta` | `22023` | «Escribe el nombre de la persona.» · «El nombre no puede pasar de 120 caracteres.» |
| `admin_crear_cuenta` | `22023` | «Ese correo ya está preautorizado y espera su primer ingreso.» |
| `admin_crear_cuenta` | `22023` | «Ese correo ya tiene una cuenta habilitada.» · «Ese correo ya tiene una cuenta rechazada.» / «… deshabilitada. Revísala en la lista de cuentas.» |
| `admin_revocar_preautorizacion` | `P0002` | «No hay una preautorización pendiente para ese correo.» |

## Ejemplo con supabase-js

```ts
const { data, error } = await supabase.rpc('admin_crear_cuenta', {
  p_email: 'nombre@estud.usfq.edu.ec',
  p_nombre: 'Nombre Apellido',
});
if (error) mostrar(error.message);                 // mensajes de la tabla de arriba
else if (data.resultado === 'habilitada') mostrar('Cuenta creada. Esa persona ya se había registrado: su cuenta quedó habilitada.');
else mostrar('Cuenta creada. Dile a la persona que entre con su correo USFQ y su código.');

const { data: espera } = await supabase
  .from('preauthorized_emails')
  .select('email, full_name, created_at')
  .is('used_at', null).is('revoked_at', null)
  .order('created_at');

await supabase.rpc('admin_revocar_preautorizacion', { p_email: 'nombre@estud.usfq.edu.ec' });
```
