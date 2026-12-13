# API de reservas (carrito, solicitudes y decisión del administrador)

Contrato de `supabase/sql/04_reservas.sql`, `supabase/sql/06_editar_solicitud.sql` y `supabase/sql/06b_entrega.sql` para quien construye la interfaz. **No hace falta leer el SQL.**
Criterios cubiertos: CA-3.1 a CA-3.9 y CA-4.1 a CA-4.7 de `docs/specs/01-recorrido-2-dic.md`, y CA-9.1 a CA-9.5 y CA-10.1 a CA-10.5 de `docs/specs/02-ajustes-cliente.md`. **CA-4.4 («el administrador no edita») quedó reemplazado por CA-9.1 a CA-9.5 (RC2-01)**: ver [`edit_request`](#edit_requestp_id-p_start-p_end-p_items-p_reason).

## Reglas generales

- Solo `client/src/api/*.ts` llama a estas funciones (AGENTS.md).
- Todo se llama con la **clave pública** y la sesión de la persona. Las funciones validan dentro de la base la sesión, el estado de la cuenta y el rol: ocultar un botón no basta, pero tampoco hace falta repetir la validación en el cliente.
- **Nada se escribe con `insert`, `update` ni `delete` directo.** Las tablas solo admiten `select` (lo propio; el administrador ve todo). Cualquier cambio pasa por una función de abajo.
- Fechas: envía `timestamptz` en ISO 8601 **con zona** (por ejemplo `2026-12-10T10:00:00-05:00`). La base guarda UTC. Muestra en `America/Guayaquil`, 24 h.
- Ventanas `[inicio, fin)`: una solicitud que termina a las 12:00 y otra que empieza a las 12:00 **no** chocan.
- Errores: con supabase-js llegan en `error.message` (texto en español, listo para mostrar). `error.code` trae el SQLSTATE:
  - `42501` permiso o cuenta no habilitada,
  - `22023` dato inválido o regla de negocio,
  - `P0002` no existe,
  - `P0001` equipo no disponible (en `error.details` va `product_id=<id>`).
- Algunos resultados **no son errores** pero sí avisos: carrito vencido (`aviso`) y aprobación de una solicitud vencida (`ok: false`). Revisa siempre `data`.
- **Traduce en `client/src/api` los errores técnicos** antes de mostrarlos: `permission denied …` (sesión vencida o rol `anon`: «Necesitas iniciar sesión.») y `invalid input syntax …` (fecha mal formada: valida el formato en el formulario). Los mensajes de las funciones ya vienen en español y se pueden mostrar tal cual.

### Mensajes comunes a todas las funciones de persona

| Situación | `error.message` |
|---|---|
| Sin sesión | «Necesitas iniciar sesión.» |
| Cuenta `pendiente` (CA-1.4) | «Tu cuenta está en revisión; podrás solicitar cuando COCOA la habilite.» |
| Cuenta `sin_verificar` | «Verifica tu correo para continuar.» |
| Cuenta `rechazado` o `deshabilitado` | «Tu cuenta no está habilitada para solicitar equipos.» |
| Llamada con `anon` | `permission denied for function …` (no hay sesión: lleva a /ingresar) |

### Mensajes comunes a las funciones del administrador

| Situación | `error.message` |
|---|---|
| Quien llama no es administrador habilitado (CA-4.6) | «Solo un administrador de COCOA puede hacer esto.» |

## Forma del carrito (`CarritoJson`)

Lo devuelven `get_cart`, `add_to_cart`, `remove_from_cart` y `set_cart_window`:

```json
{
  "cart": {
    "id": 12,
    "start_at": "2026-12-10T15:00:00+00:00",
    "end_at": "2026-12-10T17:00:00+00:00",
    "created_at": "2026-12-01T13:00:00+00:00",
    "expires_at": "2026-12-01T14:00:00+00:00",
    "items": [
      { "product_id": 10, "kit_id": null, "name": "Grabadora portátil Tascam DR-05", "quantity": 2 },
      { "product_id": null, "kit_id": 1, "name": "KIT Sony PXW-Z90V #1", "quantity": 1 }
    ]
  },
  "aviso": null
}
```

- `cart` es `null` si no hay carrito.
- `aviso` es `"Tu carrito venció. Vuelve a armarlo."` cuando el carrito pasó de 60 minutos y se acaba de descartar (CA-3.2). Muéstralo una vez; la siguiente llamada ya devuelve `aviso: null`.
- `expires_at` sirve para mostrar el tiempo restante. Agregar ítems **no** lo extiende.
- `start_at` y `end_at` son `null` hasta que se elija la ventana.

---

## `get_cart()`

Abre el carrito de la persona. Si venció, lo vacía y avisa (CA-3.2).

- **Quién:** cuenta `habilitado`.
- **Parámetros:** ninguno.
- **Devuelve:** `CarritoJson`.
- **Errores:** solo los comunes.

```ts
const { data, error } = await supabase.rpc('get_cart');
if (data?.aviso) mostrarAviso(data.aviso);
```

## `add_to_cart(p_product_id, p_kit_id, p_quantity)`

Agrega un producto **o** un kit, sumando a lo que ya había. Crea el carrito si no existe o si venció. **No reserva** (CA-3.1, CA-3.2, CA-1.4).

- **Quién:** cuenta `habilitado`.
- **Parámetros:**
  - `p_product_id` `bigint | null`. Exactamente uno de los dos.
  - `p_kit_id` `bigint | null`.
  - `p_quantity` `integer`, por defecto 1. Se **suma** a la cantidad actual.
- **Tope:** unidades del catálogo sin mirar fechas (unidades con serie en estado «disponible» + lotes). Para un kit, cuántos kits completos alcanzan. La disponibilidad por fechas se ve con `get_availability`.
- **SUPUESTO:** el tope es por línea. No suma las unidades del mismo producto que entran por un kit del carrito; ese exceso se detecta al enviar («Ese equipo ya no está disponible…»).
- **Devuelve:** `CarritoJson`. Si había un carrito vencido, `aviso` lo dice y el ítem queda en un carrito nuevo.
- **Errores:**

| Situación | `error.message` |
|---|---|
| Ambos o ninguno de producto y kit | «Elige un equipo o un kit.» |
| Cantidad < 1 | «La cantidad debe ser al menos 1.» |
| Cantidad > 1000 | «La cantidad es demasiado grande.» |
| Producto inexistente | «No encontramos ese equipo.» |
| Kit inexistente o sin componentes | «No encontramos ese kit.» |
| Pasa el tope (CA-3.1) | «Solo hay 3 unidades de este equipo.» / «Solo hay 1 unidad de este equipo.» / «Solo hay 2 unidades de este kit.» |
| Producto o kit sin unidades | «Este equipo no tiene unidades disponibles.» / «Este kit no tiene unidades disponibles.» |

Si hay error, el carrito no cambia.

```ts
const { data, error } = await supabase.rpc('add_to_cart', {
  p_product_id: 10, p_kit_id: null, p_quantity: 2,
});
```

## `remove_from_cart(p_product_id, p_kit_id)`

Quita del carrito un producto o un kit (la línea completa).

- **Quién:** cuenta `habilitado`.
- **Parámetros:** `p_product_id` o `p_kit_id` (exactamente uno).
- **Devuelve:** `CarritoJson`. Si el ítem no estaba, no hace nada.
- **Errores:** «Elige un equipo o un kit.» y los comunes.

Para bajar la cantidad: `remove_from_cart` y luego `add_to_cart` con la nueva cantidad.

```ts
await supabase.rpc('remove_from_cart', { p_product_id: 10, p_kit_id: null });
```

## `set_cart_window(p_start, p_end)`

Elige la ventana común de retiro y devolución del carrito (CA-3.3).

- **Quién:** cuenta `habilitado`.
- **Parámetros:** `p_start`, `p_end` `timestamptz`.
- **Reglas activas** (PRD §4.3):
  - fin posterior al inicio; inicio en el futuro (sin antelación mínima, r18);
  - inicio y fin en múltiplos de 30 minutos (r14);
  - el **retiro** (inicio) entre 08:30 y 17:00, hora de Ecuador (r15).
- **Reglas desactivadas** (SUPUESTO, ver «Parámetros»): días de la semana, feriados, horario de devolución y duración máxima. Si alguien las activa en `app_settings`, aparecen sus mensajes.
- **Devuelve:** `CarritoJson`. Si el carrito venció: `{ cart: null, aviso: "Tu carrito venció. Vuelve a armarlo." }` (sin error).
- **Errores:**

| Situación | `error.message` |
|---|---|
| Sin carrito | «Tu carrito está vacío.» |
| Falta inicio o fin | «Elige la fecha y hora de inicio y de fin.» |
| Fin ≤ inicio | «La fecha de fin debe ser posterior a la de inicio.» |
| Inicio ya pasó | «El inicio debe ser en el futuro.» |
| Hora fuera de la malla | «Elige horas en intervalos de 30 minutos (por ejemplo, 10:00 o 10:30).» |
| Retiro fuera de horario | «Los retiros son de 08:30 a 17:00 (hora de Ecuador).» |
| *(si se activa)* día sin atención | «COCOA no atiende retiros ese día.» |
| *(si se activa)* feriado o día bloqueado | «Ese día COCOA no atiende (feriado o día bloqueado).» |
| *(si se activa)* devolución fuera de horario | «Las devoluciones son de HH:MM a HH:MM (hora de Ecuador).» |
| *(si se activa)* demasiado largo | «El préstamo no puede durar más de N días.» |

```ts
const { data, error } = await supabase.rpc('set_cart_window', {
  p_start: '2026-12-10T10:00:00-05:00',
  p_end:   '2026-12-10T12:00:00-05:00',
});
```

## `get_availability(p_product_ids, p_start, p_end)`

Cuántas unidades de cada producto están libres en una ventana (CA-3.4). Antes vence las solicitudes pendientes cuyo inicio ya llegó.

- **Quién:** cuenta `habilitado`.
- **Parámetros:** `p_product_ids` `bigint[]` (máximo 200), `p_start`, `p_end` `timestamptz`.
- **Devuelve:** una fila por producto existente, ordenadas por id:
  `{ product_id, total_units, free_units }[]`
  - `total_units`: unidades sin mirar fechas (serie «disponible» + lote).
  - `free_units`: unidades con serie sin una reserva activa que se solape con la ventana, más, por lote, `cantidad − suma de reservas activas que se solapan`.
  - **Limitación conservadora en lotes** (es la regla de la spec: «suma de reservas solapadas»): dos reservas del mismo lote que no coinciden entre sí, pero ambas tocan la ventana, se suman. Puede decir «No disponible» aunque en ningún instante falten piezas. Nunca sobrerreserva. `submit_request` usa la misma regla; `approve_request` sí mide el pico simultáneo.
- **Cómo mostrarlo:** «Disponible» si `free_units ≥` cantidad del carrito; si no, «No disponible». Para un kit, consulta sus componentes (de `v_kits.items`) y multiplica por la cantidad de kits; si un mismo producto está suelto y dentro de un kit, suma ambas cantidades.
- **No** aplica las reglas de horario: solo exige fin > inicio.
- **Errores:**

| Situación | `error.message` |
|---|---|
| Falta inicio o fin | «Elige la fecha y hora de inicio y de fin.» |
| Fin ≤ inicio | «La fecha de fin debe ser posterior a la de inicio.» |
| Más de 200 ids | «Consulta como máximo 200 equipos a la vez.» |

```ts
const { data, error } = await supabase.rpc('get_availability', {
  p_product_ids: [10, 18, 5],
  p_start: carrito.start_at, p_end: carrito.end_at,
});
// data: [{ product_id: 5, total_units: 18, free_units: 18 }, …]
```

## `submit_request(p_purpose)`

Envía el carrito como solicitud. **Una sola transacción, todo o nada** (CA-3.5 a CA-3.9).

- **Quién:** cuenta `habilitado`.
- **Parámetros:** `p_purpose` `text | null`, opcional, máximo 500 caracteres (se recortan espacios).
- **Qué hace:**
  1. vuelve a validar la ventana (las reglas de `set_cart_window`);
  2. vence lo pendiente que ya empezó;
  3. expande los kits a sus componentes (producto × cantidad × número de kits);
     (**SUPUESTO:** se ignora `kit_items.asset_id`, nulo en todo el demo; el kit toma cualquier unidad libre del producto);
  4. por cada producto asigna unidades concretas: primero unidades con serie, después lotes por cantidad;
  5. si un producto no alcanza, **no crea nada** y falla nombrando el equipo;
  6. si todo alcanza: solicitud `pendiente`, unidades retenidas, carrito vaciado, registro en `audit_log` y aviso a los administradores en `email_outbox`.
- **Devuelve:**
  - éxito: `{ ok: true, request_id, status: "pendiente", start_at, end_at, aviso: null }`. Muestra «Pendiente de aprobación».
  - carrito vencido (sin error): `{ ok: false, request_id: null, aviso: "Tu carrito venció. Vuelve a armarlo." }`.
- **Errores:**

| Situación | `error.message` |
|---|---|
| Sin carrito o sin ítems | «Tu carrito está vacío.» |
| Sin ventana | «Elige las fechas de retiro y devolución.» |
| Ventana ya no válida (por ejemplo, el inicio pasó) | los mensajes de `set_cart_window` |
| Propósito > 500 | «El propósito no puede pasar de 500 caracteres.» |
| Un equipo no alcanza (CA-3.6, 3.7, 3.8, 3.9) | «Ese equipo ya no está disponible en esas fechas. Equipo: Grabadora portátil Tascam DR-05.» (`code` `P0001`, `details` `product_id=10`) |

Si falla, el carrito **queda igual**, para que la persona cambie fechas o cantidades.

```ts
const { data, error } = await supabase.rpc('submit_request', { p_purpose: 'Documental de clase' });
if (error) mostrarError(error.message);
else if (!data.ok) mostrarAviso(data.aviso);
else irA(`/mis-solicitudes/${data.request_id}`);
```

## `expire_requests()`

Pasa a `vencida` las solicitudes `pendiente` cuyo inicio ya llegó y libera sus unidades. **No hace falta llamarla**: la llaman `submit_request`, `get_availability` y `approve_request`. Sirve si la interfaz quiere refrescar estados antes de mostrar una lista.

- **Quién:** cuenta `habilitado`.
- **Parámetros:** ninguno.
- **Devuelve:** `integer`, cuántas venció.
- **Errores:** solo los comunes.

```ts
const { data: vencidas } = await supabase.rpc('expire_requests');
```

## `approve_request(p_id)`

Aprueba la solicitud **completa** (CA-4.2, CA-4.5, CA-4.7). No hay aprobación parcial. Para cambiar fechas o equipos antes o después de aprobar, usa [`edit_request`](#edit_requestp_id-p_start-p_end-p_items-p_reason).

- **Quién:** administrador habilitado.
- **Parámetros:** `p_id` `bigint`.
- **Qué comprueba:** que siga `pendiente`, que la cuenta del solicitante siga `habilitado` (CA-8.4), que su inicio sea futuro y que todas sus unidades sigan retenidas y en estado «disponible». En lotes, que el **pico de ocupación simultánea** dentro de la ventana no supere la cantidad del lote (por si el lote se redujo después de enviar).
- **Devuelve:**
  - éxito: `{ ok: true, status: "aprobada", message: null }`. Queda en `audit_log` y se avisa a la persona en `email_outbox`.
  - **inicio ya pasado (CA-4.5), sin error:** `{ ok: false, status: "vencida", message: "La solicitud venció: su inicio ya pasó y no se puede aprobar." }`. Se devuelve en lugar de lanzar un error porque un error desharía el paso a `vencida`. Muestra `message` y refresca la lista.
- **Errores:**

| Situación | `error.message` |
|---|---|
| No existe | «No encontramos esa solicitud.» |
| No está pendiente | «La solicitud está «aprobada» y no se puede aprobar.» (o el estado que tenga) |
| La cuenta del solicitante no está `habilitado` (bloqueada, rechazada o pendiente; CA-8.4). No cambia nada; se puede rechazar la solicitud | «La cuenta de esta persona no está habilitada.» |
| Una unidad ya no está disponible (CA-4.7) | «No se puede aprobar: «Atomos Disco duro Mastercaddy 4k» ya no está disponible (mantenimiento o baja). Rechaza la solicitud con un motivo.» |

```ts
const { data, error } = await supabase.rpc('approve_request', { p_id: 42 });
if (error) mostrarError(error.message);          // CA-4.7: ofrece «Rechazar»
else if (!data.ok) mostrarAviso(data.message);   // CA-4.5: quedó vencida
```

## `reject_request(p_id, p_reason)`

Rechaza la solicitud completa con motivo y libera sus unidades al momento (CA-4.3).

- **Quién:** administrador habilitado.
- **Parámetros:** `p_id` `bigint`; `p_reason` `text`, de 5 a 500 caracteres. Se recortan los espacios de los extremos y el mínimo cuenta solo caracteres **visibles**: espacios, tabuladores, saltos de línea, caracteres de control, espacios Unicode y caracteres de ancho cero, de formato o de relleno no cuentan (CA-8.6). Lo mismo vale para `reject_account`.
- **Devuelve:** `{ ok: true, status: "rechazada", message: null }`. Queda en `audit_log`; la persona recibe el aviso en `email_outbox` y ve el motivo en `my_requests.rejection_reason`.
- Solo rechaza solicitudes `pendiente`. **Decisión:** no llama a `expire_requests`; una pendiente cuyo inicio ya pasó y que aún no se marcó vencida queda `rechazada` si el administrador la rechaza primero. En ambos casos libera las unidades.
- **Errores:**

| Situación | `error.message` |
|---|---|
| Motivo corto, vacío o con menos de 5 caracteres visibles (por ejemplo, solo tabuladores y saltos de línea) | «Escribe un motivo de al menos 5 caracteres.» |
| Motivo largo | «El motivo no puede pasar de 500 caracteres.» |
| No existe | «No encontramos esa solicitud.» |
| No está pendiente | «La solicitud está «rechazada» y no se puede rechazar.» (o el estado que tenga) |

```ts
const { data, error } = await supabase.rpc('reject_request', {
  p_id: 42, p_reason: 'Una unidad está en mantenimiento',
});
```

## `edit_request(p_id, p_start, p_end, p_items, p_reason)`

El administrador cambia las fechas y los equipos de una solicitud `pendiente` o `aprobada` (CA-9.1 a CA-9.5, RC2-01). Vive en `06_editar_solicitud.sql`.

- **Quién:** administrador habilitado. Un estudiante recibe «Solo un administrador de COCOA puede hacer esto.» aunque la solicitud sea suya (CA-9.5). `anon` no puede ejecutarla.
- **Parámetros:**
  - `p_id` `bigint`.
  - `p_start`, `p_end` `timestamptz` (ISO con zona). Se aplican **las mismas reglas que `set_cart_window`** (CA-3.3): inicio futuro, fin posterior, intervalos de 30 minutos y horario de retiro. Por eso **una aprobada cuyo inicio ya pasó no se puede editar** (SUPUESTO, [P13](preguntas-abiertas.md)). La edición no revisa si la cuenta del solicitante está bloqueada (SUPUESTO, [P14](preguntas-abiertas.md)).
  - `p_items` `jsonb`: la lista **completa** como debe quedar, `[{ "product_id": 10, "quantity": 2 }, …]`. Lo que no aparece se quita. Un producto repetido se suma. De 1 a 200 renglones, cantidades enteras de 1 a 1000. Solo productos: una solicitud ya guarda los kits como sus componentes.
  - `p_reason` `text`, opcional (hasta 500 caracteres). Va al historial y al aviso para la persona.
- **Qué hace, en UNA transacción (todo o nada):**
  1. Vence las pendientes cuyo inicio ya llegó y bloquea la solicitud (`for update`). Dos ediciones de la misma solicitud, o una edición y una aprobación o un rechazo, van en fila.
  2. Borra todas las reservas de la solicitud (no las desactiva: las llaves únicas impedirían volver a asignar la misma unidad), reemplaza sus ítems y cambia sus fechas. **El estado no cambia**: una aprobada sigue aprobada y `resolved_by`/`resolved_at` no se tocan.
  3. Reasigna unidades con la **misma lógica que `submit_request`** (`private.asignar_unidades`): unidades con serie por `EXCLUDE`; lotes con `FOR UPDATE` y suma de reservas solapadas; mismo orden de bloqueo.
  4. Si un equipo no cabe, nada cambia (CA-9.2).
  5. Deja `audit_log` (`action = 'request_edited'`) con `antes` y `despues` (ventana, ítems, unidades y lotes retenidos), `cambios`, `estado` y `motivo` (CA-9.1).
  6. Deja un aviso en `email_outbox` (`kind = 'request_edited'`, `to_email` = solicitante) con `antes`, `despues` (sin unidades concretas), `cambios` (`fechas`, `agregados`, `quitados`, `cantidades`) y `motivo` (CA-9.3). Por ahora no se envía ningún correo real (A5).
- **Devuelve:** `{ ok: true, request_id, status, start_at, end_at, items: [{ product_id, product, quantity }] }`.
- **Concurrencia: razonada, no probada.** Las pruebas de PGlite son de una sola conexión, y `scripts/probar-concurrencia.mjs` todavía no cubre `edit_request` (diferido). Lo que se espera por diseño:
  - Nunca hay doble reserva: la garantía es la restricción `EXCLUDE` y el `FOR UPDATE` de los lotes.
  - Dos administradores que intercambian unidades a la vez pueden recibir «no disponible» aunque la unidad quede libre al terminar la otra edición. Es un error por exceso de prudencia: se reintenta.
  - Un interbloqueo poco probable termina en el mensaje genérico, sin cambios.
- **Errores:**

| Situación | `error.code` | `error.message` |
|---|---|---|
| No es administrador (CA-9.5) | `42501` | «Solo un administrador de COCOA puede hacer esto.» |
| Estado `en_prestamo`, `devuelta`, `rechazada`, `cancelada` o `vencida` (CA-9.4) | `22023` | «Esta solicitud ya no se puede editar.» |
| No existe | `P0002` | «No encontramos esa solicitud.» |
| Un equipo no cabe en la nueva ventana (CA-9.2). `error.details` = `product_id=<id>` | `P0001` | «Ese equipo ya no está disponible en esas fechas. Equipo: Grabadora portátil Tascam DR-05.» |
| Lista vacía o no es un arreglo | `22023` | «Agrega al menos un equipo a la solicitud.» |
| Más de 200 renglones | `22023` | «Una solicitud puede tener como máximo 200 equipos.» |
| Renglón sin `product_id` o `quantity` numéricos, o cantidad no entera | `22023` | «Cada equipo necesita un producto y una cantidad entera.» |
| Cantidad menor que 1 | `22023` | «La cantidad debe ser al menos 1.» |
| Cantidad mayor que 1000 (también la suma de repetidos) | `22023` | «La cantidad es demasiado grande.» |
| Producto inexistente | `P0002` | «No encontramos ese equipo.» |
| Motivo de más de 500 caracteres | `22023` | «El motivo no puede pasar de 500 caracteres.» |
| Mismas fechas y mismos equipos | `22023` | «No hay cambios para guardar.» |
| Reglas de ventana | `22023` | Los mismos mensajes de `set_cart_window` (por ejemplo «El inicio debe ser en el futuro.») |

```ts
const { data, error } = await supabase.rpc('edit_request', {
  p_id: 42,
  p_start: '2026-12-20T10:00:00-05:00',
  p_end: '2026-12-20T14:00:00-05:00',
  p_items: [{ product_id: 10, quantity: 3 }, { product_id: 5, quantity: 6 }],
  p_reason: 'El docente pidió un equipo más',
});
if (error?.code === 'P0001') {
  const productoId = Number(/product_id=(\d+)/.exec(error.details ?? '')?.[1]);
  mostrarJuntoAlItem(productoId, error.message);   // CA-9.2: nada cambió
} else if (error) mostrarError(error.message);
else mostrarExito('Solicitud actualizada.');       // data.status conserva el estado
```

En el cliente: `editarSolicitud(id, { inicio, fin, items: [{ productoId, cantidad }], motivo? })` en `client/src/api/solicitudes.ts`. Si falla, lanza `ErrorSolicitudes` con `productoId` cuando un equipo no cupo.

**Estudiante y cancelación (CA-9.5):** no existe ninguna función para que la persona edite o cancele su solicitud, y las tablas siguen sin `insert`, `update` ni `delete` para `authenticated`.

## `deliver_request(p_id, p_checked_items)`

El administrador entrega una solicitud `aprobada` tras marcar el checklist: pasa a `en_prestamo` (CA-10.1, CA-10.2, RC2-02). Vive en `06b_entrega.sql`.

- **Quién:** administrador habilitado. Un estudiante recibe «Solo un administrador de COCOA puede hacer esto.» (`42501`, CA-10.5). `anon` no puede ejecutarla.
- **Parámetros:**
  - `p_id` `bigint`.
  - `p_checked_items` `jsonb`: los ítems marcados en el checklist, con su cantidad: `[{ "product_id": 10, "quantity": 2 }, …]` (los de `items` en `admin_requests`). Deben coincidir **exactamente** con la solicitud: ni falta ni sobra uno, la misma cantidad y sin productos repetidos. El orden no importa. Si otra persona editó la solicitud mientras se revisaba, la lista vieja no pasa.
- **Ventana:** **no** exige que el inicio sea futuro. Lo normal es entregar el día del retiro, con la ventana ya empezada. Si se entrega **antes** del inicio, la entrega se acepta y las reservas **no cambian**: siguen cubriendo `[inicio, fin)`, así que entre la entrega y el inicio la unidad está fuera, pero figura libre para otra solicitud cuya ventana termine antes del inicio (SUPUESTO, [P15](preguntas-abiertas.md)). `audit_log` lo marca con `antes_del_inicio: true`. **Sí** exige que la ventana no haya terminado: después de `end_at` sus reservas ya no protegen las unidades y otra solicitud puede tenerlas; primero se editan las fechas con `edit_request`.
- **Qué hace, en una transacción:**
  1. Bloquea la solicitud (`for update`): una entrega y una edición, aprobación o devolución de la misma solicitud van en fila.
  2. Exige el estado `aprobada` y el checklist completo.
  3. Guarda `status = 'en_prestamo'`, `delivered_by` (quien llama) y `delivered_at` (`now()`). Las unidades siguen retenidas. No revisa si la cuenta del solicitante sigue habilitada ([P17](preguntas-abiertas.md)).
  4. Deja `audit_log` (`action = 'request_delivered'`, `details`: `desde`, `hacia`, `delivered_at`, `antes_del_inicio` e `items`).
  5. Deja un aviso en `email_outbox` (`kind = 'request_delivered'`, `to_email` = solicitante, `payload`: `request_id`, `delivered_at`, `start_at`, `end_at` e `items`, sin unidades concretas). Por ahora no se envía ningún correo real.
- **Devuelve:** `{ ok: true, request_id, status: 'en_prestamo', delivered_by, delivered_by_name, delivered_at, start_at, end_at, items: [{ product_id, product, quantity }] }`: lo que quedó registrado. Con esto se arma el PDF, no con la copia en pantalla. `delivered_by_name` es el nombre del administrador o, si no tiene, su correo.
- **Una solicitud en préstamo nunca vence:** `expire_requests` y el vencimiento perezoso solo tocan `pendiente`. Tampoco se edita: `edit_request` responde «Esta solicitud ya no se puede editar.» (CA-9.4).

| Situación | `error.code` | `error.message` |
|---|---|---|
| No es administrador (CA-10.5) | `42501` | «Solo un administrador de COCOA puede hacer esto.» |
| No existe | `P0002` | «No encontramos esa solicitud.» |
| Estado distinto de `aprobada` | `22023` | «La solicitud está «pendiente» y no se puede entregar.» (con el estado que tenga) |
| La ventana ya terminó (`now() >= end_at`) | `22023` | «La ventana de esta solicitud ya terminó. Edita sus fechas antes de entregarla.» |
| Falta marcar algún equipo, o la lista está vacía, es `null` o no es un arreglo | `22023` | «Marca todos los equipos antes de confirmar la entrega.» |
| Sobra un producto, una cantidad no coincide, hay un producto repetido o un renglón mal formado (más de 1000 renglones también) | `22023` | «La lista marcada no coincide con los equipos de la solicitud. Recarga e inténtalo de nuevo.» |

## `return_request(p_id, p_checked_items)`

El administrador recibe la devolución de una solicitud `en_prestamo` con el mismo checklist: pasa a `devuelta` (CA-10.4). Vive en `06b_entrega.sql`. Sin PDF de devolución.

- **Quién y parámetros:** igual que `deliver_request`. La devolución **no** exige que la ventana siga vigente: se recibe aunque llegue tarde.
- **Qué hace:** bloquea la solicitud, exige `en_prestamo` y el checklist completo. Guarda `status = 'devuelta'`, `returned_by` y `returned_at`, y **desactiva sus reservas** (`active = false`, como un rechazo): desde ese momento sus unidades quedan libres para otras solicitudes, también en lo que quedaba de su ventana. Deja `audit_log` (`action = 'request_returned'`, `details`: `desde`, `hacia`, `returned_at`, `despues_del_fin`, `unidades_liberadas` e `items`). No deja aviso en `email_outbox`.
- **Devuelve:** `{ ok: true, request_id, status: 'devuelta', returned_by, returned_by_name, returned_at }`.
- **Errores:** los de `deliver_request`, con «La solicitud está «aprobada» y no se puede recibir.» y «Marca todos los equipos antes de confirmar la devolución.».
- **Préstamo que pasa de su fin:** mientras no se registre la devolución, la solicitud sigue `en_prestamo`, pero sus reservas terminan en `end_at`: después de esa hora las unidades figuran libres aunque no hayan vuelto (SUPUESTO, [P16](preguntas-abiertas.md); sin multas ni recordatorios).

```ts
const { data, error } = await supabase.rpc('deliver_request', {
  p_id: 42,
  p_checked_items: [{ product_id: 10, quantity: 2 }, { product_id: 5, quantity: 6 }],  // todos, con su cantidad
});
if (error) mostrarError(error.message);  // «La solicitud está «en_prestamo» y no se puede entregar.»
else generarPdf(data);                   // ventana e ítems como quedaron registrados
```

En el cliente: `entregarSolicitud(id, [{ productoId, cantidad }])` y `registrarDevolucion(id, [{ productoId, cantidad }])` en `client/src/api/solicitudes.ts`. Si la base responde que la lista no coincide, que falta un equipo o que la ventana terminó, la pestaña cierra el checklist y recarga la lista. Lanzan `ErrorSolicitudes` con el mensaje de la base y el estado ya con su rótulo («La solicitud está «En préstamo»…»). El PDF de entrega (CA-10.3) se arma en el navegador con `armarComprobanteEntrega` (`client/src/utils/comprobanteEntrega.ts`): al entregar, con la respuesta de `deliver_request`; con «Descargar PDF», con `admin_requests`. Sin series ni costos.

---

## Vistas

### `admin_requests` (bandeja de /admin, CA-4.1)

- **Quién:** administrador. Cualquier otra persona recibe **cero filas** (no error).
- **Columnas:** `id`, `status`, `status_label` («Pendiente de aprobación», «Aprobada», «En préstamo», «Devuelta», «Rechazada», «Cancelada», «Vencida»), `user_id`, `requester_name`, `requester_email`, `start_at`, `end_at`, `purpose`, `rejection_reason`, `created_at`, `resolved_by`, `resolved_at`, `items` (`[{ product_id, product, quantity }]`, ya expandidos; un kit aparece como sus componentes), y al final (06b) `delivered_by`, `delivered_by_name`, `delivered_at`, `returned_by`, `returned_by_name`, `returned_at` (`null` mientras no haya entrega o devolución). Los `*_by_name` son el nombre del administrador o, si no tiene, su correo.
- Sin series, costos ni notas.

```ts
const { data, error } = await supabase
  .from('admin_requests')
  .select('*')
  .eq('status', 'pendiente')
  .order('created_at', { ascending: true });   // S04: cola por hora de envío
```

### `my_requests` (solicitudes de la persona)

- **Quién:** cualquier sesión; cada persona ve solo las suyas.
- **Columnas:** `id`, `status`, `status_label`, `start_at`, `end_at`, `purpose`, `rejection_reason`, `created_at`, `resolved_at`, `items`, y al final (06b) `delivered_at` y `returned_at`. Esta vista **no** expone quién entregó o recibió (tampoco `resolved_by`). **Ojo:** la tabla `requests` sí le deja leer a la persona sus filas completas, con `delivered_by`, `returned_by` y `resolved_by` (el UUID del administrador, sin nombre ni correo). Pasaba ya con `resolved_by`. Quitarlas por columna rompería `admin_requests`, que es `security_invoker`; queda diferido ([P18](preguntas-abiertas.md)).

```ts
const { data, error } = await supabase
  .from('my_requests').select('*').order('created_at', { ascending: false });
```

### Tablas legibles (solo `select`)

| Tabla | Quién ve qué |
|---|---|
| `app_settings` | Todos, también sin sesión. Úsala para armar el selector de horas. |
| `carts`, `cart_items` | Lo propio; el administrador, todo. Mejor usa `get_cart`, que además descarta el vencido. **Excepción (CA-7.1):** el contador de la barra (`contarCarrito`) lee `carts` + `cart_items(quantity)` filtrando por `user_id`, porque `get_cart` borra el carrito vencido y da «Tu carrito venció» una sola vez, y ese aviso le toca a `/carrito` (CA-3.2). El vencimiento del contador se calcula con `expires_at` y el reloj del equipo. |
| `requests`, `request_items` | Lo propio; el administrador, todo. |
| `asset_reservations`, `stock_reservations` | Las reservas de las solicitudes propias; el administrador, todas. Solo ids de unidad, nunca series. |

## Parámetros (`app_settings`)

`value = null` significa regla **desactivada**. Se cambian desde el SQL Editor; el cliente no puede escribirlos.

| key | Valor | Origen |
|---|---|---|
| `cart_minutes` | `60` | PRD §4.3 r13 |
| `slot_minutes` | `30` | PRD §4.3 r14 |
| `timezone` | `"America/Guayaquil"` | contexto §6 |
| `pickup_first_time` | `"08:30"` | PRD §4.3 r15 |
| `pickup_last_time` | `"17:00"` | PRD §4.3 r15 (17:00 frente a 17:20 es supuesto del equipo, E23-05) |
| `min_advance_minutes` | `0` | PRD §4.3 r18 |
| `pickup_weekdays` | `null` | **SUPUESTO**: «días hábiles» sin definir cuáles. Ej.: `[1,2,3,4,5]` |
| `blocked_dates` | `null` | **SUPUESTO**: sin calendario de feriados (S20). Ej.: `["2026-12-25"]` |
| `return_first_time`, `return_last_time` | `null` | **SUPUESTO**: el PRD no define el horario de devolución |
| `max_duration_days` | `null` | **SUPUESTO**: «hasta un semestre» sin cifra |

No están parametrizados (quedan fuera hasta que el cliente los defina): colchón de 30 min entre préstamos (r17, S06) y plazo máximo de retención de una pendiente (S26).

## Prueba de concurrencia (CA-3.6)

`scripts/probar-concurrencia.mjs` comprueba contra el proyecto real, con envíos simultáneos (`Promise.all`): 1 unidad y 3 solicitantes ⇒ 1 éxito; 2 unidades y 3 solicitantes ⇒ 2 éxitos; 1 unidad y ventanas contiguas ⇒ ambas pasan; lote de 18 y 3 × 7 piezas ⇒ 2 éxitos. Usa `/supabase-js` (devDependency de la raíz, la misma versión que el cliente, porque el script necesita iniciar sesión como lo hará la interfaz). Para correrlo:

1. Ejecuta `04_reservas.sql` en el SQL Editor (después de catálogo → 02 → 03).
2. Crea 3 cuentas de prueba **con contraseña** (Authentication → Users → *Add user*, marcando *Auto Confirm*), con correos `@estud.usfq.edu.ec` o `@usfq.edu.ec` de demostración. Apruébalas desde /admin o con `approve_account` hasta que estén `habilitado`.
3. Copia `scripts/concurrencia.env.ejemplo` a `.env.test` en la raíz (está en `.gitignore`) y llénalo con la URL, la **clave pública** y las 3 cuentas.
4. `npm install` en la raíz y luego `npm run probar:concurrencia`.
5. Al final, rechaza desde /admin las solicitudes con propósito «PRUEBA DE CONCURRENCIA — rechazar» (quedan en fechas aleatorias, años adelante).

Resultado esperado: «✔ Los 4 escenarios cumplen.» y código de salida 0.
