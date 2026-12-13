# Auditoría final — specs 01 y 02

> Criterios de [`docs/specs/01-recorrido-2-dic.md`](specs/01-recorrido-2-dic.md) (31) y de [`docs/specs/02-ajustes-cliente.md`](specs/02-ajustes-cliente.md) (36). Actualizada el **13 de diciembre de 2026**. El archivo conserva su nombre (`AUDITORIA-avance-3.md`) para no romper enlaces.
> Lo que quedó fuera o diferido está en [`pendientes.md`](pendientes.md). El guion de la demostración, en [`ensayo-demo.md`](ensayo-demo.md).

## Cómo leer esta tabla

| Resultado | Significa |
|---|---|
| **cumple** | Pruebas automáticas cubren **todo** el texto del criterio. El nombre de la prueba está en la columna «Evidencia» y pasó en la corrida de abajo. Las pruebas de SQL corren en PGlite con roles simulados (`anon`, `authenticated`, administrador); las del cliente usan la API simulada. Que el SQL esté pegado en el proyecto real se confirma en la lista del miércoles ([`ensayo-demo.md`](ensayo-demo.md)) |
| **parcial** | Una parte tiene evidencia y otra no. La columna dice cuál falta |
| **no cumple** | El sistema hace otra cosa que lo que dice el criterio |
| **no entró** | No hay código |
| **pendiente de probar en el sitio real** | Una parte del criterio solo se ve con el sitio publicado, el correo real o varias sesiones a la vez. Al final está el paso exacto; quien lo haga lo tacha (`~~…~~`) con fecha y nombre |

Nada se marca «cumple» sin una prueba que lo respalde. Un recorrido que nadie hizo no cuenta como evidencia.

## Corrida del 13 de diciembre de 2026 (equipo local, Node v24.19.0)

| Dónde | Comando | Resultado |
|---|---|---|
| raíz | `npm run test:sql` | 218 pruebas, 218 pasan, 0 fallan (PGlite) |
| raíz | `npm run test:correos` | 13 pruebas, 13 pasan, 0 fallan |
| `client/` | `npm run test` | 28 archivos, 512 pruebas, 512 pasan |
| `client/` | `npm run lint` | sin errores ni avisos |
| `client/` | `npm run build` | `✓ built`, sin errores ni avisos |

**Total:** 743 pruebas automáticas, todas pasan. La versión anterior de este documento decía 96: era solo `test:sql` del 1 de diciembre.
**Ojo:** `client/package.json` pide Node `22.x` y esta corrida usó la 24.19.0. Render y GitHub Actions usan la 22 (ver [`pendientes.md`](pendientes.md)).
**Contraste:** lo comprueba una prueba automática, `client/src/pruebas/estilos.test.ts` («contraste de los tokens (≥ 4.5:1 en texto)», el anillo de foco ≥ 3:1 y «sin valores sueltos fuera de tokens.css»). Pasa.

Abreviaturas de la evidencia: **SQL** = `supabase/tests/<archivo>.test.mjs` («nombre de la prueba»); **UI** = `client/src/pruebas/<archivo>` («nombre»); **correos** = `scripts/enviar-correos.test.mjs`.

## Spec 01 — Recorrido del avance 3

| Criterio | Evidencia | Resultado |
|---|---|---|
| CA-1.1 | SQL `03_cuentas` («hook: a@gmail.com → rechazado», «hook: a@estud.usfq.edu.ec.evil.com → rechazado», «hook: a+x@… → rechazado», «trigger de alta: rechaza un dominio no permitido aunque el hook falle»). UI `cuenta.test.tsx` («CA-1.1 · solo correos USFQ») y `api-cuenta.test.ts` («enviarCodigo (CA-1.1)»). Falta ver el hook **activado** en el proyecto real (paso 1 del panel) | pendiente de probar en el sitio real (R1) |
| CA-1.2 | SQL `03_cuentas` («al confirmar el correo pasa a pendiente y se avisa a los administradores»). UI `cuenta.test.tsx` («CA-1.2 · pendiente: mensaje de la spec»). El código de 6 dígitos y su vencimiento de 10 minutos los da Supabase Auth: solo se ven con un correo real | pendiente de probar en el sitio real (R2) |
| CA-1.3 | UI `api-cuenta.test.ts` («código incorrecto o vencido: mensaje genérico que no revela si el correo existe») y `cuenta.test.tsx` («CA-1.3 · código incorrecto o vencido»). La respuesta real de Supabase Auth no se probó | pendiente de probar en el sitio real (R3) |
| CA-1.4 | SQL `04_reservas` («CA-1.4: una cuenta pendiente no usa el carrito y el carrito no cambia»). UI `cuenta.test.tsx` («cuenta pendiente: aviso de revisión sin llamar a nada») | cumple |
| CA-1.5 | SQL `03_cuentas` («approve_account: pendiente → habilitado, con audit_log y email_outbox»). UI `admin-cuentas.test.tsx` («CA-1.5 · aprobar») | cumple |
| CA-1.6 | SQL `03_cuentas` («reject_account sin motivo o con menos de 5 caracteres falla», «reject_account: el motivo queda guardado y la persona lo ve al ingresar»). UI `admin-cuentas.test.tsx` («CA-1.6 · rechazar con motivo»), `cuenta.test.tsx` («rechazado: muestra el motivo») y `sesion-acceso.test.tsx` («CA-1.6 · … /mi-cuenta muestra el motivo») | cumple |
| CA-1.7 | SQL `03_cuentas` («un estudiante NO puede cambiar su status ni su user_type con UPDATE directo», «segunda barrera: el trigger bloquea status aunque hubiera GRANT de más», «un estudiante que llama approve_account (incluso sobre sí mismo) recibe error»). UI `admin-cuentas.test.tsx` («CA-1.7 · error de permiso») | cumple |
| CA-2.1 | UI `catalogo.test.tsx` («CA-2.1 · …», «nunca muestra precios, costos ni series») y `api-catalogo.test.ts` («nunca consulta la tabla assets»). Recorrido del 1 dic 2026 con `scripts/revision-visual/evidencia.mjs` (cliente local contra el proyecto real): 30 equipos (24 con foto, 6 con «Fotografía pendiente») y 5 kits, sin «$», precio, costo, serie ni «comprar» | cumple |
| CA-2.2 | UI `catalogo.test.tsx` («CA-2.2 · la búsqueda ignora mayúsculas y tildes y se refleja en ?q=», «el filtro por categoría usa chips y ?categoria=»). Recorrido del 1 dic 2026: `?q=tascam` y `?q=TASCAM` → 2; `?categoria=grabadoras-y-mezcladoras` → 2 | cumple |
| CA-2.3 | SQL `02_seguridad_catalogo` («anon y authenticated NO leen assets.cost_price», «… assets.serial_number», «… assets.notes», «anon NO puede hacer select * en assets…», «anon sí lee assets(id, product_id, status)…»). En el proyecto real: consulta 2 de «Cómo sé que funcionó» ([supabase-pasos-manuales.md](supabase-pasos-manuales.md)), en la lista del miércoles | cumple |
| CA-2.4 | UI `catalogo.test.tsx` («CA-2.4 · cargando, vacío y error», «CA-2.4 en las fichas…»). Recorrido del 1 dic 2026: `?q=zzzz` → mensaje de vacío. Esqueleto y error solo con la API simulada (no se forzó una caída de red real) | cumple |
| CA-2.5 | UI `catalogo.test.tsx` («la ficha del kit lista sus componentes (producto × cantidad)…»). Recorrido del 1 dic 2026: `/kits/kit-sony-pxw-z90v-1` → Sony PXW-Z90V × 1, Trípode Manfrotto MVH500A × 1 | cumple |
| CA-3.1 | SQL `04_reservas` («CA-3.1: agrega 2 de 3 y no puede llegar a 4»). UI `carrito.test.tsx` («sube a 3 y al intentar 4 muestra «Solo hay 3 unidades de este equipo.»…») | cumple |
| CA-3.2 | SQL `04_reservas` («CA-3.2: un carrito de más de 60 minutos se abre vacío con aviso», «CA-3.2: agregar o enviar con el carrito vencido…», «agregar al carrito NO reserva»). UI `carrito.test.tsx` («CA-3.2 · el carrito vence a los 60 minutos») | cumple |
| CA-3.3 | SQL `04_reservas` («CA-3.3: fin posterior al inicio, inicio futuro y reglas de horario del PRD §4.3», «CA-3.3: los parámetros SUPUESTO funcionan si se activan…»). UI `carrito.test.tsx` («CA-3.3 · una sola ventana, hora de Ecuador y 24 h»). Las reglas SUPUESTO (17:00, feriados, devolución, duración) siguen sin confirmar con el cliente | cumple |
| CA-3.4 | SQL `04_reservas` («CA-3.4: disponibilidad por producto en la ventana»). UI `carrito.test.tsx` («CA-3.4 · cada ítem muestra «Disponible» o «No disponible»…») y `api-carrito.test.ts` («consultarDisponibilidad (CA-3.4)»). En lotes suma las reservas solapadas, como pide la spec: puede decir «No disponible» de más (ver pendientes) | cumple |
| CA-3.5 | SQL `04_reservas` («CA-3.5: enviar crea «Pendiente de aprobación», retiene unidades y vacía el carrito»). UI `carrito.test.tsx` («CA-3.5 · enviar la solicitud») | cumple |
| CA-3.6 | Solo en secuencia: SQL `04_reservas` («solape rechazado…», «ventanas contiguas [a,b) y [b,c) no chocan», «la restricción EXCLUDE rechaza un solape directo…»). PGlite usa una sola conexión: la concurrencia real solo la prueba `scripts/probar-concurrencia.mjs`, que **nunca se ha ejecutado** | pendiente de probar en el sitio real (R4) |
| CA-3.7 | SQL `04_reservas` («CA-3.7: si un ítem no alcanza no se crea nada (todo o nada) y se nombra el equipo»). UI `carrito.test.tsx` («CA-3.6 a CA-3.9 · muestra el mensaje con el nombre…») | cumple |
| CA-3.8 | SQL `04_reservas` («CA-3.8: un kit retiene sus componentes…», «CA-3.8: si falta un componente del kit, no se envía») | cumple |
| CA-3.9 | SQL `04_reservas` («CA-3.9: un lote de 18 no acepta solicitudes solapadas que sumen más de 18»). En secuencia; bajo concurrencia es el escenario 4 de R4 | cumple |
| CA-4.1 | SQL `04_reservas` («CA-4.1: el administrador ve solicitante, fechas e ítems en admin_requests»). UI `admin-solicitudes.test.tsx` («muestra solicitante, ventana, ítems y estado…») | cumple |
| CA-4.2 | SQL `04_reservas` («CA-4.2: aprobar una pendiente con inicio futuro → aprobada, con audit_log y aviso», «CA-4.2 con lotes: …pico simultáneo…»). UI `admin-solicitudes.test.tsx` («CA-4.2 · aprobar con confirmación») | cumple |
| CA-4.3 | SQL `04_reservas` («CA-4.3: rechazar con motivo libera las unidades y otro estudiante puede reservarlas»). UI `admin-solicitudes.test.tsx` («CA-4.3 · rechazar con motivo obligatorio») | cumple |
| CA-4.4 | El sistema hace lo contrario a propósito: `edit_request` (06) deja editar fechas e ítems, según RC2-01. Con RC2-01 aprobada, este criterio queda reemplazado por CA-9.1 a CA-9.5 | no cumple (reemplazado por RC2-01, que sigue **pendiente de aprobación**) |
| CA-4.5 | SQL `04_reservas` («CA-4.5: aprobar una pendiente cuyo inicio ya pasó falla y la deja vencida», «expire_requests se ejecuta de forma perezosa…»). UI `admin-solicitudes.test.tsx` («CA-4.5: si su inicio ya pasó, muestra que venció…») | cumple |
| CA-4.6 | SQL `04_reservas` («CA-4.6: un estudiante no aprueba ni rechaza», «nadie hace UPDATE, INSERT ni DELETE directo…»). UI `api-solicitudes-admin.test.ts` («CA-4.6 y errores técnicos se traducen») | cumple |
| CA-4.7 | SQL `04_reservas` («CA-4.7: si una unidad deja de estar disponible, aprobar falla con mensaje claro», «CA-4.7: si un lote se redujo…»). UI `admin-solicitudes.test.tsx` («CA-4.7 completo: falla la aprobación y luego se rechaza con motivo») | cumple |
| CA-5.1 | `scripts/revisar-publicado.mjs` pasó el 2 dic 2026 contra `vite preview` del build local, no contra una URL pública. En este repositorio no consta ninguna URL de Render (`docs/despliegue.md` usa `<sitio>`) | pendiente de probar en el sitio real (R5) |
| CA-5.2 | 13 dic 2026, en el repositorio: `git ls-files` no incluye ningún `.env` real ni `*.local.sql` (solo `client/.env.example` y `scripts/concurrencia.env.ejemplo`). `git grep` de claves `sb_secret_…` y de `"role":"service_role"` → solo `supabase/tests/05_admin_unico.test.mjs:254`, que **simula** ese rol en una prueba (no es una clave). En `client/dist`: 0 archivos con `sb_secret_…` y 0 con `cost_price`, `serial_number`, `purchased_on` o `daily_rate`. Falta el paquete **publicado** | pendiente de probar en el sitio real (R5) |
| CA-5.3 | Contraste: `estilos.test.ts` (pasa). Desborde: sin scroll horizontal en `/`, `/catalogo`, una ficha, un kit y el vacío, a 390 y 1280 px (1 y 12 dic 2026, `scripts/revision-visual/`). Teclado: `navbar.test.tsx`, pestañas con flechas (`admin-cuentas.test.tsx`, `catalogo-secciones.test.tsx`), Esc y foco en los formularios del administrador. **Falta:** medir a 390 y 1280 px las pantallas con sesión (`/carrito`, `/mis-solicitudes`, `/mi-cuenta`, `/admin`, `/entrar`) y recorrerlas solo con teclado | parcial (R6) |

**Spec 01:** 31 criterios · **cumple** 23 · **parcial** 1 · **no cumple** 1 (CA-4.4, reemplazado) · **no entró** 0 · **pendiente de probar en el sitio real** 6.

## Spec 02 — Ajustes del cliente

| Criterio | Evidencia | Resultado |
|---|---|---|
| CA-0.1 | Hay formulario con etiquetas, Enter y errores junto al campo para: cuenta (`admin-cuentas-crear.test.tsx`: «abre en la misma página…; Enter envía…», «correo no USFQ: error junto al campo…»), fechas (`carrito.test.tsx` CA-3.3; `admin-solicitudes.test.tsx` «CA-9.2 · un error de horario aparece bajo las fechas»), motivo (`admin-cuentas.test.tsx` CA-1.6, `admin-solicitudes.test.tsx` CA-4.3) y calificación (`admin-cuentas-perfil.test.tsx` «CA-8.2 · perfil y estrellas»). **No hay formulario de kit**: la épica 11 no entró | parcial |
| CA-0.2 | Sin sesión: 0 controles de menos de 44 px y sin scroll horizontal en `/`, `/catalogo` y `/catalogo?seccion=kits` a 390 px (`scripts/revision-visual/medir.mjs`, 12 dic 2026 14:46). Menú móvil: `navbar.test.tsx`. **Falta** medir las pantallas con sesión | parcial (R6) |
| CA-6.1 | UI `portada.test.tsx` («CA-6.1 · portada»: explica qué es, 6 equipos reales con foto o «Fotografía pendiente», «Ver catálogo» lleva a /catalogo, cargando/vacío/error). Recorrido del 12 dic 2026: `/` muestra 6 tarjetas | cumple |
| CA-6.2 | UI `catalogo-secciones.test.tsx` («CA-6.2 · secciones «Equipos sueltos» y «Kits»»: cantidad en cada pestaña, `?seccion=`, búsqueda por sección). «(N)» es el total de la sección (SUPUESTO) | cumple |
| CA-6.3 | UI `disponibilidad.test.tsx` («CA-6.3 · calendario al inicio del catálogo»: sin rango no consulta; «Disponible (N)» o «No disponible»; kit con un componente sin stock → «No disponible») y `api-catalogo.test.ts` («consultarDisponibilidad (CA-6.3)»). SQL `04_reservas` («CA-3.4…»). El calendario usa los textos del carrito porque no recibe `titulo` ni `ayuda` (ver pendientes) | cumple |
| CA-6.4 | Se aplicó la alternativa **SUPUESTO**: `get_availability` exige una cuenta habilitada, así que sin sesión el calendario pide «Inicia sesión para ver la disponibilidad por fechas.» (UI `disponibilidad.test.tsx`, «CA-6.4 · sin sesión el calendario se ve, pero en vez de la disponibilidad pide iniciar sesión»). La rama principal (que un visitante vea la disponibilidad) **no** se construyó | parcial |
| CA-6.5 | `medir.mjs`, 12 dic 2026: tras bajar 2000 px el buscador queda en `top: 88`, visible; sin scroll horizontal a 390 px. UI `catalogo-secciones.test.tsx` («CA-6.5 · el buscador vive en la barra fija…») | cumple |
| CA-7.1 | UI `contador-carrito.test.tsx` («CA-7.1 · número de equipos en la barra», «… se actualiza sin recargar», «… solo con cuenta habilitada», «… menú móvil (390 px)») | cumple |
| CA-7.2 | UI `carrito.test.tsx` («CA-7.2: cada solicitud dice cuándo se envió, en hora de Ecuador y 24 h…») y `fechas.test.ts` («CA-7.2: fecha y hora de envío en America/Guayaquil») | cumple |
| CA-8.1 | SQL `07_cuentas_admin` («crear cuenta: queda preautorizada…», «primer ingreso con código: la cuenta nace habilitada…», «correo no USFQ o con «+»: error claro…», «duplicado…», «perfil pendiente: crear la cuenta lo habilita ahora…», «revocar…») y `07_contrasena_temporal` («(a) cuenta preautorizada con contraseña temporal…»). UI `admin-cuentas-crear.test.tsx`. El primer ingreso **real** pasa por triggers de Supabase Auth que PGlite imita | pendiente de probar en el sitio real (R7) |
| CA-8.2 | SQL `07b_calificaciones` («CA-8.2: calificar con estrellas, observación y motivos; el promedio por persona», «CA-8.2: estrellas fuera de 1 a 5…»). UI `admin-cuentas-perfil.test.tsx` («CA-8.2 · promedio en la lista», «CA-8.2 · perfil y estrellas») | cumple |
| CA-8.3 | SQL `07b_calificaciones` («CA-8.3: registrar multa con monto y sanción sin monto; marcar cumplida»). UI `admin-cuentas-perfil.test.tsx` («CA-8.3 · multas y sanciones») | cumple |
| CA-8.4 | SQL `07b_calificaciones` («CA-8.4: una cuenta bloqueada no agrega al carrito ni envía solicitudes; desbloqueada, sí», «… no se aprueba; al desbloquearla, sí») y `06_endurecimiento` («CA-8.4: aprobar la solicitud de una cuenta deshabilitada falla…»). UI `admin-cuentas-perfil.test.tsx` («CA-8.4 · bloquear y chip «Bloqueadas»») | cumple |
| CA-8.5 | SQL `07b_calificaciones` («CA-8.5: un estudiante no lee ni escribe calificaciones ni sanciones…», «CA-8.5: cada acción del administrador deja audit_log») y `07_cuentas_admin` («CA-8.5: un estudiante (o anon) no puede crear, revocar ni leer preautorizaciones») | cumple |
| CA-8.6 | SQL `07b_calificaciones`, `06_endurecimiento` y `07_cuentas_admin` (las pruebas «CA-8.6: …»). UI `admin-cuentas-perfil.test.tsx`, `admin-solicitudes.test.tsx`, `admin-cuentas-crear.test.tsx` y `api-solicitudes-admin.test.ts` (las pruebas «CA-8.6») | cumple |
| CA-9.1 | SQL `06_editar_solicitud` («CA-9.1: cambiar solo las fechas…», «… agregar, quitar y cambiar cantidades…», «… editar una aprobada la deja aprobada…», «CA-9.1 y CA-9.3: audit_log guarda qué había y qué quedó…»). UI `admin-solicitudes.test.tsx` («CA-9.1 · editar en la misma tarjeta») | cumple |
| CA-9.2 | SQL `06_editar_solicitud` («CA-9.2: si un equipo no cabe no cambia nada (todo o nada) y el mensaje lo nombra»). UI `admin-solicitudes.test.tsx` («CA-9.2 · errores junto al ítem o a las fechas») | cumple |
| CA-9.3 | SQL `06_editar_solicitud` («CA-9.1 y CA-9.3: … email_outbox avisa al solicitante») | cumple |
| CA-9.4 | SQL `06_editar_solicitud` («CA-9.4: en préstamo, devuelta, rechazada, cancelada o vencida no se editan»). UI `admin-solicitudes.test.tsx` («CA-9.4: si la solicitud ya no se puede editar…») | cumple |
| CA-9.5 | SQL `06_editar_solicitud` («CA-9.5: un estudiante no puede editar (ni la suya)…», «CA-9.5: no hay función para cancelar…»). UI `api-solicitudes-admin.test.ts` («CA-9.5: un estudiante recibe el error de permiso de la base») | cumple |
| CA-10.1 | UI `admin-entrega.test.tsx` («CA-10.1 · …una fila por producto y cantidad, con casilla y etiqueta; sin modal») | cumple |
| CA-10.2 | SQL `06b_entrega` («CA-10.2: entrega completa → en préstamo, con quién y cuándo…», «CA-10.2: con un ítem sin marcar no se entrega…»). UI `admin-entrega.test.tsx` («CA-10.2 · confirmar solo con todo marcado») | cumple |
| CA-10.3 | UI `comprobante-entrega.test.ts` (datos en orden, una fila por equipo, dos líneas de firma, sin series ni costos), `pdf-entrega.test.ts` (jsPDF real: página A4, salto de página, «descarga con el nombre entrega-<código>-<fecha>.pdf») y `admin-entrega.test.tsx` («CA-10.3 · «Descargar PDF» vuelve a generar el comprobante»). La **descarga** solo se probó en jsdom; en Safari no se probó | pendiente de probar en el sitio real (R8) |
| CA-10.4 | SQL `06b_entrega` («CA-10.4: la devolución libera las unidades y otra persona puede reservarlas»). UI `admin-entrega.test.tsx` («CA-10.4 · devolución con el mismo checklist») | cumple |
| CA-10.5 | SQL `06b_entrega` («CA-10.5: un estudiante recibe error de permiso y no cambia nada»). UI `api-solicitudes-admin.test.ts` («CA-10.5: un estudiante recibe el error de permiso de la base») | cumple |
| CA-11.1 | No hay código: no existe `07c`, ninguna pantalla «Nuevo kit» ni commits con CA-11 en `main` ni en otras ramas (13 dic 2026). Los kits del catálogo son los del profesor | no entró |
| CA-11.2 | Igual que CA-11.1 | no entró |
| CA-11.3 | Igual que CA-11.1. Hoy se cumple sin querer: `submit_request` guarda los kits como sus componentes y los kits no cambian | no entró |
| CA-11.4 | Igual que CA-11.1. Hoy nadie, ni el administrador, puede escribir en `kits` desde el cliente (SQL `02_seguridad_catalogo`, «anon no puede escribir en el catálogo») | no entró |
| CA-12.1 | SQL `06c_notificaciones` («una solicitud nueva avisa a cada administrador habilitado con el enlace a Solicitudes»). Correos: «un aviso: correo normal con «Revisar ahora» y enlace completo SITE_URL + ruta». Falta un correo que llegue de verdad | pendiente de probar en el sitio real (R9) |
| CA-12.2 | SQL `06c_notificaciones` («una cuenta que pasa a pendiente avisa a cada administrador habilitado y solo a ellos») | pendiente de probar en el sitio real (R9) |
| CA-12.3 | SQL `06c_notificaciones` («recordatorio a las 6 h: una sola vez, a cada administrador, y no si ya se decidió», «el plazo del recordatorio sale de app_settings») | pendiente de probar en el sitio real (R10) |
| CA-12.4 | SQL `06c_notificaciones` («horario: entre 06:30 y 23:30 sale en el acto; de madrugada, a las 06:30», «de madrugada la base retiene los avisos al administrador; a la mañana salen juntos»). Correos: «varios avisos al mismo administrador: UN correo resumen «Tienes N avisos nuevos»…». Si hay más de 100 pendientes, alguien puede recibir dos resúmenes (documentado) | pendiente de probar en el sitio real (R11) |
| CA-12.5 | UI `guardas-admin.test.tsx` («CA-12.5 · /admin sin sesión pide entrar y vuelve a la pestaña», «… si la sesión expira estando en /admin…») y `cuenta.test.tsx` («/admin sin sesión pide entrar y guarda la vuelta (CA-12.5)»). Que el enlace del correo use la `SITE_URL` correcta se ve en R9 | cumple |
| CA-12.6 | SQL `06c_notificaciones` («enviado una sola vez: marcar dos veces no cuenta doble…», «reintentos: cada error suma un intento; al quinto queda fallido con el error», «tomado y nunca marcado…»). Correos: «un error de envío se marca con su mensaje…», «si el servidor SMTP falla…» | cumple |
| CA-12.7 | SQL `06c_notificaciones` («avisos al estudiante: redactados y sin esperar a la mañana; deshabilitar y entregar no envían»). Falta un correo que llegue de verdad | pendiente de probar en el sitio real (R9) |

**Spec 02:** 36 criterios · **cumple** 22 · **parcial** 3 · **no cumple** 0 · **no entró** 4 (épica 11) · **pendiente de probar en el sitio real** 7.

**Las dos specs:** 67 criterios · **cumple** 45 · **parcial** 4 · **no cumple** 1 · **no entró** 4 · **pendiente de probar en el sitio real** 13.

## Pasos en el sitio real

Quien lo haga lo tacha así: `~~R1~~ hecho el 16 dic 2026, Ailyn: …`. Si un paso falla, el criterio pasa a «no cumple» y se anota en [`pendientes.md`](pendientes.md).

| Paso | Criterios | Qué hacer exactamente | Qué debe pasar |
|---|---|---|---|
| R1 | CA-1.1 | (a) En el sitio publicado, `/entrar`, escribe `prueba@gmail.com` y pulsa enviar. (b) En Supabase, **Authentication → Hooks**: «Before User Created» activado con `hook_restrict_signup_by_email_domain`. (c) En el SQL Editor, consultas 5 y 6 de «Cómo sé que funcionó» ([supabase-pasos-manuales.md](supabase-pasos-manuales.md)) | (a) «Usa tu correo USFQ (…@estud.usfq.edu.ec o …@usfq.edu.ec).» y no se crea nada. (b) Activado. (c) El rechazo con 403 y `{}` |
| R2 | CA-1.2 | Con un correo USFQ que **no** tenga cuenta y que pueda recibir el código (con el correo integrado de Supabase solo llega a miembros del equipo del proyecto), pide el código en `/entrar` y escríbelo antes de 10 minutos. En **Authentication → Sign In / Providers → Email**, «Email OTP expiration» = 600 | Ves «Tu solicitud fue enviada a COCOA. Te avisaremos cuando tu cuenta esté habilitada.» y la cuenta aparece en `/admin` → Cuentas → Pendientes |
| R3 | CA-1.3 | En `/entrar`, con un correo que existe, escribe `000000`. Repite con un correo que no existe. Luego pide un código, espera más de 10 minutos y escríbelo | Las tres veces, el mismo mensaje genérico, sin decir si el correo existe |
| R4 | CA-3.6, CA-3.9 | Sigue «Prueba de concurrencia» en [api-reservas.md](api-reservas.md): 3 cuentas de prueba con contraseña, `.env.test` con la clave **pública** y `npm run probar:concurrencia` en la raíz. Después, rechaza en `/admin` las solicitudes «PRUEBA DE CONCURRENCIA — rechazar» | «✔ Los 4 escenarios cumplen.» y código de salida 0 |
| R5 | CA-5.1, CA-5.2 | `node scripts/revisar-publicado.mjs https://<sitio>.onrender.com`. Luego, en el navegador, abre `https://<sitio>.onrender.com/catalogo`, pulsa F5 y, en DevTools → Network, filtra por `localhost` | El script termina sin fallos; la recarga no da 404; 0 llamadas a `localhost` |
| R6 | CA-5.3, CA-0.2 | Con sesión de estudiante y de administrador, a 390 y 1280 px (DevTools, modo dispositivo, o el teléfono): `/carrito`, `/mis-solicitudes`, `/mi-cuenta`, `/admin` (las dos pestañas, «Editar», el checklist y el perfil de una cuenta) y `/entrar`. Recórrelas solo con Tab, Enter y Esc | Sin scroll horizontal; botones de 44 px o más; foco siempre visible; todo se puede hacer con teclado |
| R7 | CA-8.1 | En `/admin` → Cuentas → «Crear cuenta», con un correo USFQ de prueba que reciba correo. Esa persona entra por primera vez con su código. Luego, la consulta de solo lectura del paso 5c ([supabase-pasos-manuales.md](supabase-pasos-manuales.md)) | Sale «Esperando primer ingreso»; tras el ingreso, `tiene_contrasena = false`, `confirmado = true` y `status = habilitado` |
| R8 | CA-10.3 | Entrega una solicitud aprobada en Chrome y en Safari (Mac). En una «En préstamo», pulsa «Descargar PDF». Si se puede, repite en el iPhone | Se descarga `entrega-<código>-<fecha>.pdf`; al abrirlo tiene solicitante, correo, ventana, equipos, administrador, fecha y hora de entrega y firmas |
| R9 | CA-12.1, CA-12.2, CA-12.7 | Entre las 06:30 y las 23:30: envía una solicitud, registra una cuenta nueva y aprueba una solicitud. En GitHub, **Actions → Enviar correos → Run workflow → Run workflow**, y abre la ejecución | El registro dice `Listo. Enviados: N. Con error: 0. Sin marcar: 0.`; el administrador recibe «Tienes una solicitud nueva» y «Tienes una cuenta por revisar» con su enlace; la persona recibe «Tu solicitud n.º … fue aprobada». El enlace abre `/admin?pestana=…` (pide entrar si no hay sesión) |
| R10 | CA-12.3 | Deja una solicitud `pendiente` con retiro a más de 6 horas, enviada después de pegar el 06c, sin decidirla durante 6 horas. Después de la siguiente ejecución del cron (o de «Run workflow»): `select kind, payload->>'aviso', status, sent_at from public.email_outbox order by id desc limit 5;` | Una fila `recordatorio` en `enviado` por administrador, una sola vez |
| R11 | CA-12.4 | Después de las 23:30, envía una solicitud y registra una cuenta. Al día siguiente, después de las 06:30, revisa el correo del administrador y `select kind, send_after, status from public.email_outbox order by id desc limit 5;` | `send_after` = 06:30 de Ecuador; **un solo** correo «Tienes 2 avisos nuevos», con los dos enlaces |

## Decisiones RC2 (spec 02)

| Id | Decisión | Estado (13 dic 2026) | Efecto en esta auditoría |
|---|---|---|---|
| RC2-01 | El administrador edita fechas e ítems de una solicitud pendiente o aprobada | **pendiente de aprobación** | Mientras no se apruebe, CA-4.4 queda en «no cumple» |
| RC2-02 | Entran la entrega con checklist y PDF y la devolución simple | **aprobada** por el equipo el 13 de diciembre (anotado en la spec, en un cambio sin commit) | Épica 10 |
| RC2-03 | Correos reales para el administrador, con horario y recordatorio | **pendiente de aprobación** | Épica 12 |
| RC2-04 | «Crear cuenta» por preautorización (sin `service_role`) | **pendiente de aprobación** | CA-8.1 |
| RC2-05 | Excepción: tres funciones del 06c, protegidas por un token en lugar de `auth.uid()` | **pendiente de aprobación** (ya figura en AGENTS.md) | Épica 12. Si el token se filtra, se rota (ver [notificaciones.md](notificaciones.md)) |

La spec 02 sigue con «Estado: borrador para aprobar por el equipo».
