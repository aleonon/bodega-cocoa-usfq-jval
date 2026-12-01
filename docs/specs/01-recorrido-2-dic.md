# Spec 01 — Recorrido del avance 3 (2 de diciembre de 2026)

**Estado:** borrador para aprobar por el equipo. **Fuente de verdad** de lo que se construye hasta el 2 de diciembre: si esta spec y el código no coinciden, gana la spec.
**Niveles:** DEBE / NO DEBE son obligatorios; DEBERÍA es deseable. Todo lo marcado **SUPUESTO** no lo dijo el cliente y se confirma con él.

## Qué podrá probar el cliente el 2 de diciembre

Un recorrido de punta a punta sobre el catálogo demo del profesor (30 productos):

1. Explora el catálogo sin cuenta: categorías, búsqueda y ficha del equipo.
2. Se registra con su correo USFQ y verifica con un código.
3. Su cuenta queda «pendiente»; el administrador la aprueba.
4. Arma un carrito, elige fechas y envía la solicitud.
5. El administrador aprueba o rechaza la solicitud completa.

Todo en una URL pública (Render, Static Site).

## Épica E1 — Acceso y aprobación de cuentas

**Historia:** Como administrador de COCOA, quiero aprobar quién puede reservar, para que solo personas de COCOA usen el inventario.

| ID | Criterio |
|---|---|
| CA-1.1 | **Dado** un visitante, **cuando** se registra con un correo que no es `@estud.usfq.edu.ec` ni `@usfq.edu.ec`, **entonces** no se crea la cuenta y ve «Usa tu correo USFQ (…@estud.usfq.edu.ec o …@usfq.edu.ec).». |
| CA-1.2 | **Dado** un correo USFQ válido, **cuando** ingresa el código de 6 dígitos correcto antes de 10 minutos, **entonces** su cuenta queda `pendiente` y ve «Tu solicitud fue enviada a COCOA. Te avisaremos cuando tu cuenta esté habilitada.». |
| CA-1.3 | **Dado** un código incorrecto o vencido, **cuando** intenta ingresar, **entonces** no inicia sesión y el mensaje no revela si el correo existe. |
| CA-1.4 | **Dado** una cuenta `pendiente`, **cuando** pulsa «Agregar a mi solicitud», **entonces** ve «Tu cuenta está en revisión; podrás solicitar cuando COCOA la habilite.» y el carrito no cambia. |
| CA-1.5 | **Dado** una cuenta `pendiente`, **cuando** el administrador pulsa «Aprobar», **entonces** pasa a `habilitado` y queda un registro en `audit_log`. |
| CA-1.6 | **Dado** una cuenta `pendiente`, **cuando** el administrador la rechaza, **entonces** el motivo es obligatorio (mínimo 5 caracteres) y la persona lo ve al ingresar. |
| CA-1.7 | **Dado** cualquier usuario sin rol de administrador, **cuando** intenta cambiar su `status` o `user_type`, o aprobar una cuenta, **entonces** la base responde con error de permiso. |

**Spec técnica**
- La base DEBE rechazar el alta de correos fuera de los dominios permitidos (hook *Before User Created*), comparando el dominio **exacto** (no `x@estud.usfq.edu.ec.evil.com`).
- DEBE existir `profiles` con `status` (`sin_verificar`, `pendiente`, `habilitado`, `rechazado`, `deshabilitado`) y `user_type`.
- Solo funciones RPC con validación de rol DEBEN cambiar `status`. El cliente NO DEBE poder hacer `UPDATE` de esas columnas.
- Los administradores DEBEN definirse en una tabla de correos autorizados, no desde datos que edite el usuario (`user_metadata`).
- SUPUESTO: el carrito exige cuenta `habilitado`.

## Épica E2 — Catálogo

**Historia:** Como estudiante, quiero encontrar rápido el equipo que necesito, para saber si vale la pena pedirlo.

| ID | Criterio |
|---|---|
| CA-2.1 | **Dado** un visitante sin sesión, **cuando** abre `/catalogo`, **entonces** ve los 30 productos con foto (o «Fotografía pendiente»), nombre, categoría y «N unidades», sin precios, costos ni series. |
| CA-2.2 | **Dado** el catálogo, **cuando** busca «tascam» o «TASCAM» o filtra por la categoría «Grabadoras y Mezcladoras», **entonces** ve al menos un resultado y la URL conserva la búsqueda. La búsqueda ignora tildes y mayúsculas. |
| CA-2.3 | **Dado** la clave pública, **cuando** se consulta `assets.cost_price`, `assets.serial_number` o `assets.notes`, **entonces** la API responde error de permiso. |
| CA-2.4 | **Dado** cualquier pantalla de catálogo, **cuando** carga, no hay resultados o falla la red, **entonces** muestra respectivamente esqueleto, «No encontramos equipos con esos filtros. Quita un filtro o explora otra categoría.» y un error con botón «Reintentar». |
| CA-2.5 | **Dado** un kit, **cuando** abre su ficha, **entonces** ve su contenido (producto × cantidad). |

**Spec técnica**
- DEBE usar `v_catalogo` y `v_kits` del profesor. NO DEBE reimportar ni modificar los datos del catálogo.
- Sin fechas elegidas NO DEBE afirmar «Disponible»: muestra «N unidades» (`serialized_units + stock_units`).
- `anon` y `authenticated` DEBEN leer de `assets` solo `id`, `product_id` y `status`.

## Épica E3 — Carrito y solicitud

**Historia:** Como estudiante habilitado, quiero pedir varios equipos para las mismas fechas, para retirarlos de una vez.

| ID | Criterio |
|---|---|
| CA-3.1 | **Dado** un estudiante `habilitado` y un producto con 3 unidades disponibles, **cuando** agrega 2, **entonces** el carrito muestra 2; **cuando** intenta llegar a 4, **entonces** ve «Solo hay 3 unidades de este equipo.». |
| CA-3.2 | **Dado** un carrito creado hace más de 60 minutos, **cuando** el estudiante lo abre, **entonces** está vacío y ve «Tu carrito venció. Vuelve a armarlo.». Agregar al carrito NO reserva. |
| CA-3.3 | **Dado** el carrito, **cuando** elige fechas, **entonces** el sistema exige fin posterior al inicio y inicio en el futuro; el resto de reglas de horario sale del PRD §4.3 (lo no definido se registra como SUPUESTO). |
| CA-3.4 | **Dado** una ventana elegida, **cuando** consulta la disponibilidad, **entonces** cada ítem muestra «Disponible» o «No disponible» según las unidades libres en esa ventana. |
| CA-3.5 | **Dado** un carrito con ventana, **cuando** envía la solicitud, **entonces** se crea una solicitud «Pendiente de aprobación», las unidades quedan retenidas y el carrito se vacía. |
| CA-3.6 | **Dado** una única unidad libre, **cuando** dos estudiantes envían a la vez solicitudes que se solapan, **entonces** exactamente una queda `pendiente` y la otra ve «Ese equipo ya no está disponible en esas fechas.»; nunca hay dos reservas solapadas de una misma unidad. |
| CA-3.7 | **Dado** una solicitud con varios ítems, **cuando** uno no alcanza, **entonces** no se crea nada (todo o nada) y el mensaje nombra el equipo. |
| CA-3.8 | **Dado** un kit en el carrito, **cuando** se envía, **entonces** se retienen sus componentes (producto × cantidad); si falta un componente, no se envía. |
| CA-3.9 | **Dado** un lote por cantidad (por ejemplo 18 soportes), **cuando** las solicitudes solapadas suman más de 18, **entonces** la que excede se rechaza. |

**Spec técnica**
- Unidades con serie: restricción `EXCLUDE USING gist (asset_id WITH =, during WITH &&) WHERE (active)`. Lotes: `SELECT … FOR UPDATE` sobre el lote y suma de reservas solapadas.
- `submit_request` DEBE ser una sola transacción; NO DEBE crear solicitudes parciales.
- Solo `assets.status = 'disponible'` se puede reservar.
- Intervalos contiguos (`[a,b)` y `[b,c)`) NO DEBEN contarse como solape.
- DEBERÍA vencer lo pendiente de forma perezosa (al enviar o consultar disponibilidad) y no depender de un proceso programado.

## Épica E4 — Decisión del administrador

**Historia:** Como administrador, quiero aprobar o rechazar cada solicitud completa, para controlar qué sale de la bodega.

| ID | Criterio |
|---|---|
| CA-4.1 | **Dado** solicitudes pendientes, **cuando** el administrador abre `/admin`, **entonces** ve solicitante, fechas e ítems de cada una. |
| CA-4.2 | **Dado** una solicitud `pendiente` con inicio futuro, **cuando** el administrador pulsa «Aprobar», **entonces** pasa a `aprobada` y queda en `audit_log`. |
| CA-4.3 | **Dado** una solicitud `pendiente`, **cuando** el administrador la rechaza con motivo, **entonces** pasa a `rechazada`, libera las unidades y otro estudiante puede reservarlas. |
| CA-4.4 | **Dado** una solicitud, **cuando** el administrador la revisa, **entonces** no hay forma de editar sus ítems ni sus fechas (E30-01). |
| CA-4.5 | **Dado** una solicitud `pendiente` cuyo inicio ya pasó, **cuando** el administrador intenta aprobar, **entonces** falla y la solicitud queda `vencida`. |
| CA-4.6 | **Dado** un estudiante, **cuando** intenta aprobar o rechazar por la API, **entonces** recibe error de permiso. |
| CA-4.7 | **Dado** una solicitud, **cuando** una unidad deja de estar `disponible` antes de aprobar, **entonces** la aprobación falla con un mensaje claro y el administrador rechaza con motivo. |

## Épica E5 — Público y calidad

| ID | Criterio |
|---|---|
| CA-5.1 | **Dado** la URL pública, **cuando** se recarga `/catalogo`, **entonces** no da 404 y no hay llamadas a `localhost`. |
| CA-5.2 | **Dado** el código del cliente, **cuando** se revisa el repositorio y el paquete publicado, **entonces** no contiene claves secretas, `service_role`, costos ni series. |
| CA-5.3 | **Dado** cada pantalla, **cuando** se revisa a 1280 px y a 390 px, **entonces** no hay desbordes, el contraste es ≥ 4.5:1 y todo es operable con teclado. |

## Verificación (criterio → cómo se comprueba)

| Criterios | Cómo |
|---|---|
| CA-1.1, 1.2, 1.3 | Recorrido en el navegador con el proyecto real; el hook se prueba además con una función de SQL |
| CA-1.5 a 1.7, 4.2 a 4.7 | Pruebas de SQL (PGlite) con roles simulados + recorrido en el navegador |
| CA-2.1, 2.2, 2.4, 2.5 | Pruebas del cliente (Vitest + Testing Library) y recorrido a 1280 y 390 px |
| CA-2.3, 5.2 | Consulta con la clave pública que debe fallar + búsqueda de claves en el repositorio |
| CA-3.1, 3.2, 3.4, 3.5, 3.7 a 3.9 | Pruebas de SQL (PGlite) |
| CA-3.6 | Script de concurrencia contra el proyecto real con varias cuentas de prueba (PGlite no prueba concurrencia real) |
| CA-5.1 | Recarga manual en la URL pública |
| CA-5.3 | Revisión manual a 1280 y 390 px; contraste con prueba automática de tokens |

Cada criterio cubierto termina en `docs/AUDITORIA-avance-3.md` con **criterio · evidencia · resultado**.

## No-alcance (no se construye el 2 de diciembre)

| Fuera | Motivo |
|---|---|
| Espacios y estaciones (Laboratorio MS-204, Editoras 01–15) | El profesor pregunta al cliente si las salas entran al catálogo; el demo no los incluye |
| Checklist de entrega y devolución, estado `en_prestamo` y `devuelta` | No cabe en dos días; el recorrido llega hasta la decisión del administrador |
| Correos reales de aviso y recordatorios T−30 | Depende de un SMTP propio; los avisos quedan en la tabla `email_outbox` |
| Subida de fotos por el administrador (1–3 imágenes) | Se usan las fotos del profesor; decisión E30-02 queda para el avance final |
| Inicio de sesión con Microsoft | Requiere autorización de TI de USFQ |
| Animaciones, efectos nuevos y cambios al brand board | Se pulen después; `DESIGN.md` manda |
| Cancelación por el estudiante y reportes | No se pidió para el recorrido |
