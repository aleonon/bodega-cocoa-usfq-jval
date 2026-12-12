# Auditoría del avance 3 — 2 de diciembre de 2026

> Criterios de [`docs/specs/01-recorrido-2-dic.md`](specs/01-recorrido-2-dic.md) (31 CA). Cada fila se llena cuando el criterio tiene **evidencia**: una prueba con su comando y su salida, una consulta o un recorrido en el navegador (con fecha). Sin evidencia, el resultado sigue «pendiente».
> **Resultado:** `pendiente` · `cumple` · `no cumple` · `parcial` (explicar en evidencia).
> Cómo se comprueba cada criterio: tabla «Verificación» de la spec 01.

| Criterio | Evidencia | Resultado |
| --- | --- | --- |
| CA-1.1 |  | pendiente |
| CA-1.2 |  | pendiente |
| CA-1.3 |  | pendiente |
| CA-1.4 |  | pendiente |
| CA-1.5 |  | pendiente |
| CA-1.6 |  | pendiente |
| CA-1.7 |  | pendiente |
| CA-2.1 | Pruebas `client/src/pruebas/catalogo.test.tsx` (CA-2.1) y `api-catalogo.test.ts` (columnas pedidas, suma de unidades). Recorrido real 1 dic 2026 (`scripts/revision-visual/evidencia.mjs`, proyecto real): `/catalogo` → 30 equipos, 24 con foto y 6 con «Fotografía pendiente», 5 kits; sin «$», precio, costo, «número de serie», «serial» ni «comprar» en pantalla (la única aparición de «serie» es el nombre del producto «ikan NP-F750 L-Series…»). | cumple |
| CA-2.2 | Pruebas `catalogo.test.tsx` (CA-2.2: tildes, mayúsculas, marca, chips, ?q= y ?categoria=). Recorrido real 1 dic 2026: `?q=tascam` y `?q=TASCAM` → 2 (Grabadora portátil Tascam DR-05, Tascam DR-40); `?q=tripode` → 4 (Trípode…); `?categoria=grabadoras-y-mezcladoras` → 2; la URL abierta directamente conserva la búsqueda. | cumple |
| CA-2.3 |  | pendiente |
| CA-2.4 | Pruebas `catalogo.test.tsx` (CA-2.4: esqueleto, vacío con el texto de la spec, error con «Reintentar» en /catalogo y en ambas fichas; kits que fallan no tumban los equipos). Recorrido real: `?q=zzzz` → mensaje de vacío. Esqueleto y error solo con API simulada (no se forzó un fallo de red real). | cumple (error y carga solo con API simulada) |
| CA-2.5 | Pruebas `catalogo.test.tsx` (CA-2.5). Recorrido real: `/catalogo/tascam-dr-40` → Categoría, Marca TASCAM, Modelo TCDR401, 9 unidades, 3 fotos; `/kits/kit-sony-pxw-z90v-1` → Sony PXW-Z90V × 1, Trípode Manfrotto MVH500A × 1. | cumple |
| CA-3.1 | `npm run test:sql` (1 dic 2026, PGlite: 96 pruebas, 96 pasan) · `supabase/tests/04_reservas.test.mjs`: «CA-3.1: agrega 2 de 3 y no puede llegar a 4» («Solo hay 3 unidades de este equipo.», el carrito sigue en 2). | cumple |
| CA-3.2 | `npm run test:sql` (1 dic 2026, PGlite: 96 pruebas, 96 pasan) · `supabase/tests/04_reservas.test.mjs`: dos pruebas «CA-3.2» (carrito de 61 min → vacío y «Tu carrito venció. Vuelve a armarlo.»; también al agregar y al enviar) y «agregar al carrito NO reserva». | cumple |
| CA-3.3 | `npm run test:sql` (1 dic 2026, PGlite: 96 pruebas, 96 pasan) · `supabase/tests/04_reservas.test.mjs`: «CA-3.3» (fin > inicio, inicio futuro, intervalos de 30 min, retiro 08:30–17:00 de Ecuador) y parámetros SUPUESTO activables. Interfaz: `npm test` en client/ (2 dic 2026) · `client/src/pruebas/carrito.test.tsx` «CA-3.3» (horas de retiro 08:30–17:00 desde `app_settings`, fin > inicio e inicio futuro sin llamar a la base, ventana enviada en `-05:00`, error de `set_cart_window` en español sin borrar lo elegido), con la API simulada. Falta el recorrido en el navegador contra el proyecto real. | parcial (SQL + interfaz simulada; falta recorrido real) |
| CA-3.4 | `npm run test:sql` (1 dic 2026, PGlite: 96 pruebas, 96 pasan) · `supabase/tests/04_reservas.test.mjs`: «CA-3.4» (`get_availability` da unidades libres por producto). Interfaz: `npm test` en client/ (2 dic 2026) · `client/src/pruebas/carrito.test.tsx` «CA-3.4» (cada ítem muestra «Disponible» o «No disponible»; «Enviar solicitud» desactivado si algo falta) y `api-carrito.test.ts` (kits expandidos y sumados con el producto suelto), con la API simulada. En lotes es conservador (ver docs/api-reservas.md). Falta el recorrido en el navegador contra el proyecto real. | parcial (SQL + interfaz simulada; falta recorrido real) |
| CA-3.5 | `npm run test:sql` (1 dic 2026, PGlite: 96 pruebas, 96 pasan) · `supabase/tests/04_reservas.test.mjs`: «CA-3.5» (pendiente, 2 reservas activas `[)`, carrito vaciado, audit_log, email_outbox, my_requests «Pendiente de aprobación»). | cumple |
| CA-3.6 | Solo en secuencia (PGlite): «solape rechazado…», «ventanas contiguas…», «la restricción EXCLUDE…». La prueba real es `scripts/probar-concurrencia.mjs` (4 escenarios); **no se ha ejecutado** porque necesita el proyecto real y cuentas de prueba. | pendiente |
| CA-3.7 | `npm run test:sql` (1 dic 2026, PGlite: 96 pruebas, 96 pasan) · `supabase/tests/04_reservas.test.mjs`: «CA-3.7» (Oculus + Tascam sin unidades → nada creado, el mensaje nombra la Tascam). | cumple |
| CA-3.8 | `npm run test:sql` (1 dic 2026, PGlite: 96 pruebas, 96 pasan) · `supabase/tests/04_reservas.test.mjs`: dos pruebas «CA-3.8» (kits 1 y 5 expandidos a sus componentes; kit 3 × 2 falla nombrando el Softbox). | cumple |
| CA-3.9 | `npm run test:sql` (1 dic 2026, PGlite: 96 pruebas, 96 pasan) · `supabase/tests/04_reservas.test.mjs`: «CA-3.9» (lote de 18: 10 + 8 pasan, +1 solapado falla, 18 contiguas pasan). Bajo concurrencia: escenario 4 del script, sin ejecutar. | cumple (secuencial) |
| CA-4.1 | `npm run test:sql` (1 dic 2026, PGlite: 96 pruebas, 96 pasan) · `supabase/tests/04_reservas.test.mjs`: «CA-4.1» (vista `admin_requests` con solicitante, correo, ventana e ítems; un estudiante ve 0 filas). Falta la pantalla /admin. | parcial (solo datos; falta /admin) |
| CA-4.2 | `npm run test:sql` (1 dic 2026, PGlite: 96 pruebas, 96 pasan) · `supabase/tests/04_reservas.test.mjs`: «CA-4.2…» (aprobada, resolved_by, audit_log, aviso) y «CA-4.2 con lotes: …pico simultáneo». Falta recorrido en el navegador. | parcial (solo SQL) |
| CA-4.3 | `npm run test:sql` (1 dic 2026, PGlite: 96 pruebas, 96 pasan) · `supabase/tests/04_reservas.test.mjs`: «CA-4.3» (motivo ≥ 5, rechazada, unidades liberadas y reservadas por otro estudiante). | parcial (solo SQL) |
| CA-4.4 | `npm run test:sql` (1 dic 2026, PGlite: 96 pruebas, 96 pasan) · `supabase/tests/04_reservas.test.mjs`: «CA-4.4» (no hay función ni privilegio para editar ítems o fechas). | parcial (solo SQL) |
| CA-4.5 | `npm run test:sql` (1 dic 2026, PGlite: 96 pruebas, 96 pasan) · `supabase/tests/04_reservas.test.mjs`: «CA-4.5» (devuelve {ok:false, status:"vencida"} y la deja vencida) y «expire_requests… perezosa». | parcial (solo SQL) |
| CA-4.6 | `npm run test:sql` (1 dic 2026, PGlite: 96 pruebas, 96 pasan) · `supabase/tests/04_reservas.test.mjs`: «CA-4.6» («Solo un administrador de COCOA puede hacer esto.») y «nadie hace UPDATE… directo» + segunda barrera. | parcial (solo SQL) |
| CA-4.7 | `npm run test:sql` (1 dic 2026, PGlite: 96 pruebas, 96 pasan) · `supabase/tests/04_reservas.test.mjs`: dos pruebas «CA-4.7» (unidad en mantenimiento y lote reducido → mensaje que nombra el equipo; luego se rechaza con motivo). | parcial (solo SQL) |
| CA-5.1 |  | pendiente |
| CA-5.2 |  | pendiente |
| CA-5.3 |  | pendiente |

## Resumen

**Total:** 31 criterios · **cumple:** 10 · **parcial:** 9 · **no cumple:** 0 · **pendiente:** 12.

Nota CA-5.3 (parcial, solo catálogo): a 390 y 1280 px, `/catalogo`, una ficha, un kit y el estado vacío tienen `scrollWidth == innerWidth` (sin desborde horizontal), medido con `scripts/revision-visual/capturar.mjs` el 1 dic 2026.

Nota CA-5.1 y CA-5.2 (siguen pendientes hasta que exista la URL de Render): la guía está en [`despliegue.md`](despliegue.md) y la comprobación automática en `scripts/revisar-publicado.mjs`, que el 2 dic 2026 pasó contra `vite preview` del build local. El código compilado contiene los textos `service_role` y `sb_secret_` solo en las guardas que **rechazan** claves secretas (`client/src/api/supabase.ts` y supabase-js), no una clave real; `localhost` aparece solo como valor interno de react-router y supabase-js.

## Spec 02 — evidencia de interfaz (12 dic 2026)

| Criterio | Evidencia | Resultado |
| --- | --- | --- |
| CA-6.1 | `client/src/pruebas/portada.test.tsx` (texto, 6 equipos con criterio estable «con foto primero, por nombre», «Fotografía pendiente», «Ver catálogo» e «Iniciar sesión» sin sesión, cargando/vacío/error). Proyecto real: `/` muestra 6 tarjetas. | cumple (API simulada + recorrido real) |
| CA-6.2 | `client/src/pruebas/catalogo-secciones.test.tsx` (pestañas con teclado, `?seccion=` que conserva `?q=` y `?categoria=`, búsqueda por sección, sin chips en Kits, estados). «(N)» es el total de la sección; lo filtrado se dice aparte (SUPUESTO). | cumple (API simulada) |
| CA-6.5 / CA-0.2 | `node scripts/revision-visual/medir.mjs` con Chrome headless (CDP) contra el proyecto real, 12 dic 2026 14:46: `/`, `/catalogo` y `/catalogo?seccion=kits` a 390 y 1280 px → `scrollWidth == innerWidth`, 0 controles < 44 px; tras bajar 2000 px el buscador queda en `top: 88` (= borde inferior de la navegación), visible y sin taparse. | cumple (solo sin sesión; foco con teclado no medido) |
