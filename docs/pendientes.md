# Pendientes — lo que no entró y lo que quedó diferido

> Actualizado el 13 de diciembre de 2026, después de la [auditoría final](AUDITORIA-avance-3.md). El 16 de diciembre se agregaron las correcciones CR-A a CR-D (detalle en [deuda-tecnica.md](deuda-tecnica.md)). Cada línea dice **qué** falta y **por qué** importa.
> **Prioridad:** *alta* = puede fallar en la demostración, dejar a alguien sin equipo o romper una regla de seguridad; *media* = mal resultado posible en uso real; *baja* = pulido o decisión del cliente sin urgencia.
> Las marcas «(sin reproducir hoy)» son hallazgos de revisiones anteriores que no volví a comprobar el 13 de diciembre: siguen anotados para no perderlos.

## Alta

| # | Pendiente | Por qué |
|---|---|---|
| A1 | **Épica 11 (kits del administrador) no entró**: CA-11.1 a CA-11.4 sin código (no hay `07c` ni pantalla «Nuevo kit») | El cliente lo pidió en la segunda entrevista. Hoy solo existen los 5 kits del profesor y nadie puede crearlos ni cambiarlos desde la aplicación |
| A2 | **Fallos señalados en el trabajo de kits**, que no está en este repositorio (sin reproducir hoy): editar un kit pierde `asset_id` y `source` de sus renglones; «archivar» no pide confirmación; la concurrencia al archivar no se probó | Cuando la épica 11 llegue a `main`, hay que corregirlo antes: perder `asset_id` cambia qué unidad lleva el kit, y archivar sin confirmar deja un kit fuera del catálogo con un solo clic |
| A3 | **P16 — préstamo vencido sin devolver:** la solicitud sigue `en_prestamo`, pero sus reservas terminan en `end_at` y las unidades figuran libres | Otra persona puede reservar y recibir la aprobación de un equipo que sigue fuera de la bodega |
| A4 | **Tope de solicitudes pendientes por persona:** no existe | Una cuenta habilitada puede enviar muchas solicitudes y retener inventario hasta que se rechacen o venzan |
| A5 | **Cerrado.** RC2-01, RC2-03, RC2-04 y RC2-05 aprobadas por el equipo el 14 de diciembre (RC2-02, el 13) | — |
| A6 | **Pasos en el sitio real R1 a R13 sin hacer** (ver la auditoría): el recorrido del administrador en el navegador que pide la spec 01 (R12), la consulta con la clave pública (R13) y, sobre todo, **CA-3.6**: `scripts/probar-concurrencia.mjs` nunca se ejecutó | Sin ellos quedan sin cerrar 22 criterios «pendientes de probar en el sitio real», más CA-0.2 y CA-5.3, que están en parcial. CA-3.6 es la garantía contra la doble reserva bajo envíos simultáneos |
| A7 | **No consta en el repositorio la URL pública de Render** ni que el 06c, su token y los secretos de GitHub estén cargados en el proyecto real | La demostración depende de todo eso, y no lo pude comprobar sin entrar al proyecto |
| A8 | **El correo de Supabase Auth sigue siendo el integrado:** solo envía a miembros del equipo del proyecto, con un límite de 2 por hora (paso 6 de [supabase-pasos-manuales.md](supabase-pasos-manuales.md)) | Un estudiante real no recibe su código: no puede registrarse ni entrar, y «Crear cuenta» no le sirve. También limita R2, R3, R7, R9 y R11. Hace falta SMTP propio en **Authentication → SMTP Settings** |
| A9 | **La web solo entra con código; no hay inicio con contraseña** | El «plan B» del paso 7 de [supabase-pasos-manuales.md](supabase-pasos-manuales.md) (cuentas con contraseña creadas en el panel) **no** permite entrar en la web: sirve solo para crear cuentas pendientes. Hay que corregir ese paso o agregar un inicio con contraseña (código nuevo, fuera de esta tarea) |

## Media

| # | Pendiente | Por qué |
|---|---|---|
| M1 | **Lotes por pico simultáneo** en `submit_request` y en `private.libres_producto` (la que usa `get_availability`): hoy suman todas las reservas que tocan la ventana | Puede decir «No disponible» o rechazar un envío aunque en ningún instante falten piezas. Nunca sobrerreserva, pero niega préstamos posibles. `approve_request` sí mide el pico |
| M2 | **Concurrencia solo razonada, no probada:** `edit_request`, `deliver_request`/`return_request` y archivar kit | PGlite usa una sola conexión y el script de concurrencia solo cubre `submit_request`. Lo esperado por diseño está en [api-reservas.md](api-reservas.md), pero nadie lo ha visto pasar |
| M3 | **Dos administradores editando la misma solicitud a la vez:** `edit_request` recibe la lista completa, así que el segundo en guardar reemplaza lo que hizo el primero | La base las pone en fila (`for update`), pero no detecta que el segundo partió de datos viejos: se pierde un cambio sin aviso |
| M4 | **P13 — al editar, el nuevo inicio debe ser futuro** (`edit_request` valida la ventana nueva con las reglas del carrito) | Una aprobada que ya empezó solo se edita moviendo **toda** la ventana al futuro: no se puede extender la devolución conservando el inicio. Hay que confirmarlo con el cliente |
| M5 | **P15 — entrega antes del inicio:** se permite y las reservas no se adelantan | Entre la entrega y el inicio la unidad está fuera, pero figura libre para otra solicitud que termine antes del inicio. La interfaz no avisa |
| M6 | **P18 — la persona puede leer `resolved_by`, `delivered_by` y `returned_by`** (UUID del administrador) en su fila de `requests` | Es un dato interno que llega al navegador (AGENTS.md). Solo es un UUID, sin nombre ni correo. Cerrarlo exige quitar el `select` directo de `requests` o mover la vista del administrador a una función |
| M7 | **Pruebas de aislamiento sin join:** «cada persona ve solo lo suyo» se prueba tabla por tabla, no con consultas que unen tablas o piden recursos embebidos | Una política que falle solo a través de un join no la detectaría ninguna prueba |
| M8 | **`on delete restrict` en `requests.user_id`** (`04_reservas.sql:125`) | Si la cuenta de prueba tiene solicitudes, borrarla desde **Authentication → Users** debería fallar (no lo probé). El paso 7.5 de [supabase-pasos-manuales.md](supabase-pasos-manuales.md) dice que «su perfil se borra solo» |
| M9 | **Descarga del PDF en Safari** (Mac e iPhone) sin probar (R8) | Las pruebas corren en jsdom. Safari trata distinto las descargas generadas en el navegador, y la entrega es parte de la demostración |
| M10 | **Pantallas con sesión sin medir a 390 y 1280 px ni recorrer con teclado** (`/carrito`, `/mis-solicitudes`, `/mi-cuenta`, `/admin`, `/entrar`; R6) | CA-0.2 y CA-5.3 quedan en «parcial» |
| M11 | **Reglas de horario por confirmar con el cliente** (P03, P04): último retiro a las 17:00 o a las 17:20, feriados (`blocked_dates`), horario de devolución y duración máxima | Hoy son SUPUESTO en `app_settings`. Si el cliente dice otra cosa, cambian los mensajes y lo que se acepta |
| M12 | **Disponibilidad para visitantes (CA-6.4):** se aplicó la alternativa SUPUESTO, que pide iniciar sesión | El cliente pidió un calendario en el catálogo; abrirlo sin sesión exige decidir qué se expone de las reservas |
| M14 | **CA-8.2 y CA-8.3: «con fecha y autor» sin prueba** | Ninguna prueba revisa el autor, y la fecha solo se revisa en las calificaciones. Por eso están en parcial |
| M13 | **Faltantes y daños por unidad en el checklist (P19)** y la marca «Devolución atrasada» | El checklist es todo o nada por producto: si falta una pieza, no se puede registrar la devolución parcial |

## Baja

| # | Pendiente | Por qué |
|---|---|---|
| B1 | **P14 — la edición no revisa si la cuenta está bloqueada** | Se puede retener más inventario para alguien bloqueado. Aprobarla sí exige la cuenta habilitada |
| B2 | **P17 — la entrega no revisa si la cuenta se bloqueó después de aprobarla** | Lo decide el administrador en el mostrador. Conviene confirmarlo con el cliente |
| B3 | **`esCorreoUsfq` demasiado laxo** (`client/src/api/cuenta.ts`): solo revisa una «@», que no haya «+» y el dominio | Deja pasar correos que el hook rechaza (por ejemplo, con espacios). La base es la barrera real: la persona ve el error del servidor en vez del aviso inmediato |
| B4 | **Rótulos de estado sin traducir** en algunos mensajes de la base («La solicitud está «aprobada» y no se puede aprobar.») | El cliente traduce los de aprobar, entregar y recibir, pero no todos los caminos (sin reproducir hoy uno por uno) |
| B5 | **«Pendiente» antiguo en las vistas** (sin reproducir hoy: en el repositorio, `my_requests` y `admin_requests` dicen «Pendiente de aprobación») | Si el proyecto real tiene una versión vieja de las vistas, se corrige volviendo a pegar el 04. Revisarlo en el ensayo |
| B6 | **El «volver» pierde el `#` del enlace** (sin reproducir hoy: `rutaSegura` conserva `url.hash`, así que la pérdida estaría en quien arma el `?volver=`) | Tras iniciar sesión, la persona vuelve a la página, pero no a la sección marcada con `#` |
| B7 | **El calendario del catálogo usa `SelectorVentana` sin `titulo` ni `ayuda`** (`CalendarioCatalogo.tsx`) | Muestra los textos pensados para el carrito («retiro y devolución») en un buscador de disponibilidad |
| B8 | **«Errors 1 error» intermitente de Vitest** | No apareció en la corrida del 13 dic (512 de 512). Si vuelve, conviene saber de qué prueba sale antes de la entrega final |
| B9 | **Node local 24.19.0 frente a `engines: 22.x`** | La corrida del 13 dic fue con Node 24. Actions usa la 22 y Render debería (`NODE_VERSION`, sin comprobar). Conviene repetir la corrida con Node 22 |
| B15 | **Evidencia visual sin guardar:** las mediciones de `scripts/revision-visual/` (1 y 12 dic) no dejaron salida en el repositorio, y la del 1 dic es anterior al rediseño del catálogo | CA-2.1, 2.2, 2.5 y 6.5 se apoyan en ellas. Repetirlas y guardar la salida (sin claves) las haría comprobables |
| B10 | **Visibilidad de las calificaciones**: SUPUESTO, la persona no las ve | Hay que confirmarlo con el cliente (CA-8.2) |
| B11 | **Si una sanción bloquea reservas**: SUPUESTO, no; el bloqueo es aparte | Hay que confirmarlo con el cliente (CA-8.3) |
| B12 | **Repetición del recordatorio de 6 horas**: SUPUESTO, una sola vez | Hay que confirmarlo con el cliente (CA-12.3) |
| B13 | **Avisos sin correo:** cuenta deshabilitada y entrega quedan `omitido` | CA-12.7 no los pide. La persona bloqueada se entera al entrar |
| B14 | **Más de 100 avisos a la vez** pueden llegar en dos resúmenes | Es improbable con un solo administrador. Está en [notificaciones.md](notificaciones.md) |
| B16 | **Diferido: `admin_cumplir_sancion` no impide marcar como cumplida una sanción de la propia cuenta** (07b) | Nadie puede crearse una sanción propia (`admin_registrar_sancion` lo rechaza), pero si un administrador sanciona a **otro administrador**, este puede marcarla cumplida él mismo. Con un solo administrador (5b) no ocurre; queda en `audit_log` (`resolve_sanction`) quién la cerró |
| B17 | **Diferido: 5 kits del catálogo completo tienen el contenido incompleto** (el LEEME del profesor; el detalle está solo en la descripción) | 4 no tienen ningún componente: la tarjeta dice «0 componentes» y «Agregar» responde «No encontramos ese kit.» (04). El quinto tiene componentes parciales: se muestra y se puede pedir con menos equipos de los reales, y su disponibilidad sale más alta. Opciones: archivarlos desde el panel o completarlos en «Kits». Decisión pendiente |
| B18 | **Diferido: el catálogo muestra los 508 equipos sin paginar** | Medido el 15 dic 2026 con una prueba temporal de Vitest (no versionada): `Catalogo` con la API simulada con 508 equipos y 81 kits, `performance.now()` hasta «508 equipos» y tras escribir una letra. En jsdom, sin layout ni pintura: 491 ms el primer dibujo y 192 ms por tecla. Las fotos ya cargan diferidas. Medir en un celular real antes de proponer paginación |

## Correcciones del 16 dic 2026

> Llegaron el día de la presentación, después de cerrar la entrega. Estado: **pendiente** las cuatro. Origen, esfuerzo y propuesta técnica en [deuda-tecnica.md](deuda-tecnica.md).

| # | Pendiente | Por qué no entró | Esfuerzo |
|---|---|---|---|
| CR-A | **Entrar / registrarse:** bloque centrado y con más separación del margen superior | Llegó el día de la presentación. Solo CSS y bajo riesgo | ≈ 1 h |
| CR-B | **Placeholder visual** en lugar del texto «Fotografía pendiente» | Llegó el día de la presentación. Casi solo CSS y bajo riesgo, pero contradice AGENTS.md, CA-2.1 y CA-6.1: hay que ajustarlos junto con el cambio | ≈ 2 h |
| CR-C | **Etiquetas en las tarjetas:** «Disponible»/«No disponible» para la persona; estados extendidos (disponible, reservada, en mantenimiento, dañado…) para el administrador, con opción de cambiarlos | Requiere SQL con RLS y RPC; toca el cálculo de disponibilidad y hoy `assets.status` es legible con la clave pública | ≈ 1–2 días |
| CR-D | **Panel del administrador:** editar equipos, subir más fotos, cambiar descripciones y agregar productos, conectado a la base | Requiere SQL con RLS, RPC y Storage. La subida de fotos está en el no-alcance de las specs 01 y 02: necesita spec nueva | ≈ 3–5 días |

## Cerrado

| Tema | Decisión |
|---|---|
| **Express (servidor propio, P11)** | **CERRADO.** El profesor dejó libertad y se decidió no usarlo: Supabase (Postgres, Auth y Storage) y la lógica en la base |
| Prueba automática de contraste | Ya existe: `client/src/pruebas/estilos.test.ts` (texto ≥ 4.5:1 y foco ≥ 3:1). Pasa el 13 dic 2026 |

## Fuera de alcance

| Tema | Motivo |
|---|---|
| **Inicio de sesión con Microsoft** (P01) | Requiere autorización de TI de la USFQ. Se usa el código al correo institucional |
| Espacios y estaciones (Laboratorio MS-204, Editoras) | Spec 01 y spec 02, no-alcance |
| Subida de fotos por el administrador | Spec 01 y spec 02, no-alcance |
| Cancelación por el estudiante (P08) | Spec 02, no-alcance |
| Reportes, recordatorios de devolución (T−30) y avisos por otros canales | Spec 02, no-alcance |
