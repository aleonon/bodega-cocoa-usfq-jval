# API de cuentas para la interfaz

> Funciones de la base para gestionar cuentas desde el panel del administrador. Scripts: [`03_cuentas.sql`](../supabase/sql/03_cuentas.sql), [`07_cuentas_admin.sql`](../supabase/sql/07_cuentas_admin.sql) y [`07b_calificaciones.sql`](../supabase/sql/07b_calificaciones.sql). En el cliente, **solo** [`client/src/api/cuentasAdmin.ts`](../client/src/api/cuentasAdmin.ts) las llama. Los kits ([`07c_kits_admin.sql`](../supabase/sql/07c_kits_admin.sql), con su propio archivo de API) están en la sección «Kits», al final.
> Las funciones de 03, 07 y 07b son `SECURITY DEFINER` con `search_path = ''`, validan **dentro** que quien llama sea administrador habilitado (`auth.uid()`) y no se pueden ejecutar sin sesión (`REVOKE` a `public` y `anon`). La excepción es `private.caracteres_visibles`: es una utilidad sin permisos especiales que no se llama desde el cliente.
> **Dejan fila en `audit_log`** las que cambian algo: `approve_account`, `reject_account`, `disable_account` y `enable_account` (03); `admin_crear_cuenta` y `admin_revocar_preautorizacion` (07); `admin_calificar_cuenta`, `admin_registrar_sancion` y `admin_cumplir_sancion` (07b). **No dejan fila** las que solo leen o calculan: `admin_historial_cuenta`, `admin_promedios_calificacion` y `private.caracteres_visibles`. Los kits (07c) se describen en su propia sección. Actualizado: 15 dic 2026.

## Lecturas (RLS)

| Tabla | Quién lee | Columnas que usa la interfaz |
| --- | --- | --- |
| `profiles` | Cada persona su fila; el administrador, todas | `id, email, full_name, user_type, status, rejection_reason, created_at` |
| `preauthorized_emails` | Solo el administrador | `email, full_name, created_at` (filtrando `used_at is null` y `revoked_at is null`) |
| `account_ratings`, `account_sanctions` | Solo el administrador (la persona evaluada **no** ve nada) | La interfaz no las lee directo: usa `admin_historial_cuenta` y `admin_promedios_calificacion` |

Nadie escribe estas tablas directamente: solo por las funciones de abajo (y el trigger de confirmación del correo).

## `approve_account(p_id uuid)` · 03

`pendiente` → `habilitado` (CA-1.5). Encola `account_approved` en `email_outbox`.

## `reject_account(p_id uuid, p_reason text)` · 03

`pendiente` → `rechazado` con motivo de 5 a 500 caracteres (CA-1.6). Encola `account_rejected`. El mínimo cuenta solo caracteres **visibles** (`private.caracteres_visibles`, CA-8.6).

## `disable_account(p_id uuid, p_reason text)` · 03 · «Bloquear» (CA-8.4)

`habilitado` → `deshabilitado` («Bloqueada» en la interfaz) con motivo de 5 a 500 caracteres. Desde el 12 dic 2026 el mínimo cuenta solo caracteres **visibles** (`private.caracteres_visibles`): un motivo de solo tabuladores, saltos de línea o espacios invisibles se rechaza con «Escribe un motivo de al menos 5 caracteres.» (CA-8.6). La persona ve el motivo al ingresar. Una cuenta bloqueada no puede agregar al carrito ni enviar solicitudes (`private.exigir_habilitado`, 04), y sus solicitudes pendientes no se pueden aprobar (`approve_request`, 04). Firma y retorno sin cambios. Encola `account_disabled`.

## `enable_account(p_id uuid)` · 03 · «Desbloquear» (CA-8.4)

`deshabilitado` | `rechazado` → `habilitado`. No lleva motivo. Encola `account_approved`.

## `private.caracteres_visibles(p_texto text) returns integer` · 03 · CA-8.6

Cuenta los caracteres visibles: quita espacios, controles y caracteres invisibles (de ancho cero, de formato o de relleno). La usan `reject_account`, `disable_account` y 07b. El cliente no la ejecuta; su equivalente es `caracteresVisibles` en [`client/src/utils/texto.ts`](../client/src/utils/texto.ts). `reject_request` (04) conserva su propia copia de la misma lista.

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

## Calificaciones, multas y sanciones · 07b · CA-8.2, CA-8.3

Ninguna cambia el estado de la cuenta ni bloquea reservas: para eso está `disable_account`. No se puede calificar ni sancionar la propia cuenta.

### `admin_calificar_cuenta(p_id uuid, p_estrellas integer, p_observacion text default null, p_motivos text[] default '{}') returns bigint`

- **Estrellas:** de 1 a 5.
- **Observación:** opcional; `null` o `''` = solo estrellas. Si se escribe, de 5 a 500 caracteres **visibles**: una de solo espacios o tabuladores se rechaza (CA-8.6).
- **Motivos rápidos:** subconjunto de `retraso`, `dano`, `accesorio_faltante`, `incumplimiento_normas`, `trato`. Se guardan sin repetir y **aparte** de la observación: la interfaz no copia su texto a la observación.
- Devuelve el id de la calificación. `audit_log`: `rate_account`.

### `admin_registrar_sancion(p_id uuid, p_tipo text, p_descripcion text, p_monto numeric default null) returns bigint`

- **Tipo:** `multa` o `sancion`.
- **Descripción:** obligatoria, de 5 a 500 caracteres visibles.
- **Monto:** opcional, en USD, de 0 a 99999.99 y con 2 decimales como máximo. No se redondea: 12.345 o 99999999.995 se rechazan.
- Nace `vigente`. `audit_log`: `register_sanction`.

### `admin_cumplir_sancion(p_sancion bigint)`

`vigente` → `cumplida`, con quién y cuándo. `audit_log`: `resolve_sanction`.

### `admin_historial_cuenta(p_id uuid) returns jsonb`

`{"calificaciones": [{id, estrellas, observacion, motivos, autor, fecha}], "sanciones": [{id, tipo, descripcion, monto_usd, estado, autor, fecha, cumplida_por, cumplida_el}]}`, de lo más reciente a lo más antiguo. `autor` es el nombre del administrador. Es una lectura: no deja `audit_log`.

### `admin_promedios_calificacion() returns table (profile_id uuid, promedio numeric, total integer)`

Promedio (1 decimal) y número de calificaciones por cuenta. Las cuentas sin calificar no aparecen: la interfaz muestra «Sin calificar».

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
| `disable_account`, `reject_account` | `22023` | «Escribe un motivo de al menos 5 caracteres.» · «El motivo no puede pasar de 500 caracteres.» |
| `admin_calificar_cuenta` | `22023` | «Elige de 1 a 5 estrellas.» · «Escribe una observación de al menos 5 caracteres o déjala vacía.» · «La observación no puede pasar de 500 caracteres.» · «Hay un motivo rápido que no existe.» |
| `admin_registrar_sancion` | `22023` | «Elige si es una multa o una sanción.» · «Escribe una descripción de al menos 5 caracteres.» · «La descripción no puede pasar de 500 caracteres.» · «El monto no puede ser negativo.» · «El monto puede tener como máximo 2 decimales.» · «El monto no puede pasar de 99999.99 dólares.» |
| `admin_cumplir_sancion` | `22023` / `P0002` | «Esa sanción ya estaba marcada como cumplida.» / «No encontramos esa sanción.» |
| calificar y sancionar | `42501` / `P0002` | «No puedes calificar ni sancionar tu propia cuenta.» (la interfaz lo muestra tal cual, no como falta de permiso) / «No encontramos esa cuenta.» |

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

await supabase.rpc('admin_calificar_cuenta', { p_id: idCuenta, p_estrellas: 4, p_observacion: 'Retraso. Devolvió todo.', p_motivos: ['retraso'] });
await supabase.rpc('admin_registrar_sancion', { p_id: idCuenta, p_tipo: 'multa', p_descripcion: 'Lente rayado', p_monto: 12.5 });
const { data: historial } = await supabase.rpc('admin_historial_cuenta', { p_id: idCuenta });
await supabase.rpc('disable_account', { p_id: idCuenta, p_reason: 'Equipo no devuelto' }); // bloquear
await supabase.rpc('enable_account', { p_id: idCuenta });                                 // desbloquear
```

## Kits · 07c · CA-11.1 a CA-11.4

Solo el administrador habilitado. En el cliente, solo [`client/src/api/kitsAdmin.ts`](../client/src/api/kitsAdmin.ts) las llama. Ninguna expone campos de tienda (`discount_pct`, `legacy_carts_count`, `available_count`) ni toca la foto del kit. Cada cambio deja una fila en `audit_log` (`kit_created`, `kit_updated`, `kit_archived`, `kit_restored`).

### `admin_listar_kits() returns jsonb`

Todos los kits, también los archivados (primero los activos, por nombre): `[{ id, nombre, slug, descripcion, image_url, archivado, archivado_el, componentes: [{ product_id, producto, cantidad }] }]`. Las filas repetidas de un mismo producto (los kits del profesor tienen algunas) se suman.

### `admin_guardar_kit(p_id bigint, p_nombre text, p_descripcion text, p_componentes jsonb) returns jsonb`

Crea el kit si `p_id` es `null`; si no, lo actualiza. Devuelve `{ id, slug }`. Todo ocurre en una transacción: nombre, descripción y la lista de equipos, que **reemplaza** la anterior.

- `p_componentes`: `[{ "product_id": 13, "quantity": 2 }, …]`. Al menos uno. Cada producto debe existir y cada cantidad debe ser un entero de 1 a 99. Si un producto se repite, se suman las cantidades (el total tampoco puede pasar de 99).
- Nombre: de 1 a 120 caracteres, con al menos uno visible. Descripción: opcional, hasta 2000; si solo tiene espacios, queda vacía.
- Slug: solo al crear, a partir del nombre (minúsculas, sin tildes, con guiones). Si ya existe, se agrega `-2`, `-3`… Al editar, el slug no cambia, para no romper enlaces.
- Las solicitudes ya enviadas no cambian: guardan los equipos del kit en `request_items` al enviarse (CA-11.3).
- Las filas nuevas de `kit_items` llevan `source = 'admin'` y `asset_id` vacío. Las anteriores (con su `asset_id` y su `source`) quedan completas en `audit_log.details.antes`. `total_count` y `available_count` del profesor no se recalculan.

### `admin_archivar_kit(p_id bigint, p_archivar boolean)`

`true` archiva y `false` restaura. Un kit archivado desaparece de `v_kits` para todos, no se puede agregar al carrito («Este kit ya no está disponible.») y se quita de los carritos que lo tenían. Restaurar lo devuelve tal como estaba.

### Errores de kits

| Función | Código | Mensaje |
| --- | --- | --- |
| las tres | `42501` | «Necesitas iniciar sesión.» · «Solo un administrador de COCOA puede hacer esto.» |
| `admin_guardar_kit` | `22023` | «Escribe el nombre del kit.» · «El nombre no puede pasar de 120 caracteres.» · «La descripción no puede pasar de 2000 caracteres.» · «Agrega al menos un equipo al kit.» · «Hay un equipo que no es válido.» · «La cantidad de cada equipo debe ser un número entero de 1 a 99.» |
| `admin_guardar_kit` | `P0002` | «Uno de los equipos ya no existe en el catálogo.» · «No encontramos ese kit.» |
| `admin_archivar_kit` | `22023` / `P0002` | «Ese kit ya estaba archivado.» · «Ese kit no estaba archivado.» / «No encontramos ese kit.» |
| `add_to_cart` (04, por el trigger de 07c) | `22023` | «Este kit ya no está disponible.» |

```ts
const { data: kits } = await supabase.rpc('admin_listar_kits');
const { data: kit } = await supabase.rpc('admin_guardar_kit', {
  p_id: null, p_nombre: 'Kit Entrevista', p_descripcion: null,
  p_componentes: [{ product_id: 5, quantity: 2 }, { product_id: 10, quantity: 1 }],
}); // { id, slug }
await supabase.rpc('admin_archivar_kit', { p_id: kit.id, p_archivar: true });
```
