# Spec 02 — Ajustes pedidos por el cliente (segunda entrevista)

**Estado:** aprobada por el equipo el 14 de diciembre; los supuestos de las preguntas al cliente siguen por confirmar. Fuente: PDF «Segunda entrevista — Cosas que agregar». Complementa a la spec 01; donde chocan, **gana esta** (ver «Decisiones que cambian»).
**Niveles:** todo lo marcado **SUPUESTO** no lo dijo el cliente y se confirma con él. Los ids de criterio siguen la numeración de la spec 01 (épicas 1 a 5); aquí van las épicas 6 a 12 y la transversal 0.

## Qué pidió el cliente, en una frase por tema

| Tema | Pedido |
|---|---|
| General | Que se pueda buscar y hacer scroll en el celular; que todo se llene con formularios, lo más simple posible |
| Portada | Mini sección que explique qué es Bodega COCOA, con algunos productos, y un botón al catálogo |
| Catálogo | Un calendario al inicio que indique en qué fechas hay disponibilidad; separar «Kits» y «Equipos sueltos» |
| Administrador | Activar o rechazar cuentas; editar fechas y carrito de una reserva aunque ya esté aprobada; checklist de entrega con PDF; crear cuentas sin que la persona las pida; crear kits y agregarles equipos |
| Perfil de usuario | Desde el administrador: calificar con estrellas, agregar observaciones y multas o sanciones (y poder bloquear) |
| Carrito | Número de ítems visible a medida que se agrega |
| Mis solicitudes | Mostrar la hora en que se envió la solicitud |
| Correos al administrador | «Tienes una solicitud nueva» (de reserva o de cuenta) con enlace directo a la revisión; recordatorio a las 6 horas sin decisión; entrega entre 6:30 y 23:30, y lo de la madrugada se acumula para la mañana siguiente |

## Decisiones que cambian

| Id | Antes | Ahora | Efecto |
|---|---|---|---|
| RC2-01 | E30-01: la aprobación es todo o nada y el administrador no edita ítems ni fechas (CA-4.4) | El administrador **sí** puede editar fechas e ítems de una solicitud pendiente o aprobada. El estudiante sigue sin poder editarla tras enviarla | Reemplaza CA-4.4 por CA-9.1 a CA-9.5; aprobada por el equipo (Juanes y Ailyn) el 14 de diciembre |
| RC2-02 | Entrega, devolución y estados `en_prestamo` y `devuelta` fuera de alcance | Entran: checklist de entrega con PDF y devolución simple | Épica 10; aprobada por el equipo el 13 de diciembre |
| RC2-03 | Correos reales fuera de alcance (solo `email_outbox`) | Entran para el administrador, con horario y recordatorio | Épica 12; aprobada por el equipo (Juanes y Ailyn) el 14 de diciembre |
| RC2-04 | «Crear cuenta» no existía | El administrador **preautoriza** un correo USFQ; al primer ingreso con código la cuenta nace habilitada. Se hace así porque crear usuarios de Auth exige `service_role`, que no se usa | CA-8.1; aprobada por el equipo (Juanes y Ailyn) el 14 de diciembre |
| RC2-05 | Toda función `SECURITY DEFINER` valida `auth.uid()` y el rol (AGENTS.md) | **Excepción:** las tres funciones del script de correos de `06c_notificaciones.sql` (`mail_enqueue_reminders`, `mail_take_pending`, `mail_mark`) las ejecuta `anon` sin sesión. Las protege un token aleatorio de 24 bytes, generado con `openssl rand -hex 24`, del que la base guarda solo el sha256, en el esquema privado (`private.mail_token`, comprobado por `private.exigir_token_correo`). La base solo exige 32 caracteres o más: que sea aleatorio y de 24 bytes depende de generarlo así. La excepción es solo a validar `auth.uid()` y el rol: siguen con `search_path = ''`, y `authenticated` no puede ejecutarlas. **Por qué:** el script corre en GitHub Actions sin sesión de usuario y no se usa `service_role`. **Límites:** la clave pública está en el sitio, así que el token es la única barrera; si se filtra, quien lo tenga puede leer los avisos en cola (destinatario, asunto, texto y enlace), retenerlos (cada lectura los reserva 10 minutos y, si se repite, terminan en `fallido` sin enviarse), marcarlos como enviados o fallidos y adelantar el encolado de recordatorios. El token solo abre estas tres funciones, que trabajan sobre la cola de avisos. Se rota fijando uno nuevo con `06c_token.local.sql` y actualizando el secreto `MAIL_TOKEN` | Épica 12; [notificaciones.md](../notificaciones.md); aprobada por el equipo (Juanes y Ailyn) el 14 de diciembre |

## Épica 0 — Transversal

| ID | Criterio |
|---|---|
| CA-0.1 | **Dado** cualquier dato que una persona deba ingresar (cuenta, fechas, motivo, kit, calificación), **cuando** lo hace, **entonces** es mediante un formulario de la aplicación (etiquetas, Enter para enviar, errores junto al campo). Ninguna acción de la demostración exige entrar al SQL Editor |
| CA-0.2 | **Dado** cualquier pantalla a 390 px de ancho, **cuando** se usa con el dedo, **entonces** no hay scroll horizontal, los controles miden al menos 44 px y el contenido se puede recorrer con scroll |

## Épica 6 — Portada y catálogo

| ID | Criterio |
|---|---|
| CA-6.1 | **Dado** un visitante, **cuando** abre `/`, **entonces** ve qué es Bodega COCOA en pocas líneas, una muestra de entre 4 y 6 equipos reales del catálogo con foto (o «Fotografía pendiente») y un botón «Ver catálogo» que lleva a `/catalogo` |
| CA-6.2 | **Dado** `/catalogo`, **cuando** carga, **entonces** muestra dos secciones, «Kits» y «Equipos sueltos», con la cantidad en cada etiqueta; la sección activa se conserva en la URL (`?seccion=kits` o `?seccion=equipos`); el buscador y las categorías actúan sobre la sección activa |
| CA-6.3 | **Dado** el calendario al inicio del catálogo, **cuando** se elige un rango de fecha y hora, **entonces** cada equipo y cada kit muestra «Disponible» o «No disponible» (con las unidades libres) para ese rango; sin rango elegido no muestra disponibilidad. Un kit está disponible si lo están todos sus componentes en la cantidad que lleva. **Cambiado por decisión del equipo el 15 dic 2026 (RC2-07): el calendario sigue al inicio, pero en un desplegable cerrado por defecto; se abre solo si ya hay una ventana de fechas en la URL.** **Horario (decisión del equipo, 15 dic 2026):** el retiro y la devolución solo se eligen de 10:00 a 13:00 y de 14:30 a 17:00, cada 30 minutos y con ambos extremos incluidos, en el catálogo y en el carrito. Lo aplica solo el cliente (`client/src/utils/horario.ts`); la base sigue aceptando retiros de 08:30 a 17:00 en pasos de 30 minutos |
| CA-6.4 | **Dado** un visitante sin sesión, **cuando** usa el calendario, **entonces** ve la disponibilidad igual que una cuenta habilitada. **SUPUESTO:** si abrirla a visitantes no es seguro, se pide iniciar sesión con el aviso «Inicia sesión para ver la disponibilidad por fechas.» |
| CA-6.5 | **Dado** el catálogo a 390 px, **cuando** se busca o se hace scroll, **entonces** el buscador está a la vista, la lista se recorre con fluidez y no hay scroll horizontal. **Cambiado por decisión del equipo el 15 dic 2026 (RC2-06): la búsqueda ya no sigue a la vista al hacer scroll.** |

## Épica 7 — Carrito y solicitudes del estudiante

| ID | Criterio |
|---|---|
| CA-7.1 | **Dado** una cuenta habilitada, **cuando** agrega o quita equipos, **entonces** el ícono del carrito en la barra muestra la suma de cantidades y se actualiza sin recargar; con el carrito vacío no muestra número. **SUPUESTO:** se cuentan unidades, no líneas |
| CA-7.2 | **Dado** «Mis solicitudes», **cuando** se lista una solicitud, **entonces** muestra la fecha y la hora en que se envió (America/Guayaquil, 24 h) además de la ventana pedida |

## Épica 8 — Administración de cuentas

**Historia:** Como administrador de COCOA, quiero gestionar cuentas y la conducta de cada persona desde el panel, sin tocar la base de datos.

| ID | Criterio |
|---|---|
| CA-8.1 | **Dado** un administrador, **cuando** llena «Crear cuenta» (correo USFQ y nombre), **entonces** el correo queda preautorizado y aparece como «Esperando primer ingreso»; **cuando** esa persona entra por primera vez con su código, **entonces** su cuenta queda `habilitado` sin pasar por `pendiente`. Un correo que no es USFQ, o ya registrado, da un error claro; si la persona ya tenía una cuenta `pendiente`, se habilita. Mientras no haya ingresado, el administrador puede revocar la preautorización |
| CA-8.2 | **Dado** una cuenta, **cuando** el administrador abre su perfil, **entonces** puede dar de 1 a 5 estrellas y escribir una observación; quedan con fecha y autor, y el promedio se ve en la lista. Hay motivos rápidos opcionales (retraso, daño, accesorio faltante, incumplimiento de normas, trato). **SUPUESTO:** la persona evaluada no ve su calificación |
| CA-8.3 | **Dado** el perfil de una cuenta, **cuando** el administrador registra una multa o sanción (tipo, descripción, monto en USD opcional), **entonces** queda en el historial con fecha y autor y puede marcarse «cumplida». **SUPUESTO:** no bloquea reservas por sí sola |
| CA-8.4 | **Dado** una cuenta habilitada, **cuando** el administrador la bloquea con un motivo de al menos 5 caracteres, **entonces** no puede agregar al carrito ni enviar solicitudes, y sus solicitudes pendientes no se pueden aprobar; **cuando** la desbloquea, vuelve a poder hacerlo |
| CA-8.5 | **Dado** cualquier acción de esta épica, **cuando** la intenta alguien que no es administrador, **entonces** la base responde error de permiso; toda acción del administrador deja una fila en `audit_log` |
| CA-8.6 | **Dado** un motivo o una observación hecha solo de espacios, tabuladores o saltos de línea, **cuando** se envía, **entonces** se rechaza como vacío (en el cliente y en la base) |

## Épica 9 — Administración de solicitudes (reemplaza CA-4.4)

| ID | Criterio |
|---|---|
| CA-9.1 | **Dado** una solicitud `pendiente` o `aprobada`, **cuando** el administrador cambia las fechas o los ítems (agrega, quita o cambia cantidades) desde el panel, **entonces** el sistema revalida la disponibilidad en la nueva ventana, reasigna las unidades, conserva el estado y guarda en `audit_log` qué había y qué quedó. **Horario:** el editor ofrece solo las horas de CA-6.3; si la solicitud trae una hora del horario anterior, se muestra como opción actual y se puede guardar sin cambiarla |
| CA-9.2 | **Dado** un cambio que no cabe (falta una unidad en la nueva ventana), **cuando** se intenta guardar, **entonces** no se modifica nada (todo o nada) y el mensaje nombra el equipo |
| CA-9.3 | **Dado** una edición guardada, **cuando** termina, **entonces** queda un aviso en `email_outbox` para el solicitante con lo que cambió |
| CA-9.4 | **Dado** una solicitud `en_prestamo`, `devuelta`, `rechazada`, `cancelada` o `vencida`, **cuando** el administrador intenta editarla, **entonces** se le dice que ya no es editable |
| CA-9.5 | **Dado** un estudiante, **cuando** intenta editar o cancelar una solicitud por la API, **entonces** recibe error de permiso |

## Épica 10 — Entrega con checklist y PDF

| ID | Criterio |
|---|---|
| CA-10.1 | **Dado** una solicitud `aprobada`, **cuando** el administrador pulsa «Entregar», **entonces** ve un checklist con cada ítem de la reserva (producto y cantidad) para marcar desde la página |
| CA-10.2 | **Dado** el checklist, **cuando** todos los ítems están marcados y confirma, **entonces** la solicitud pasa a `en_prestamo` y queda registrado quién entregó y cuándo; con algún ítem sin marcar no puede confirmar |
| CA-10.3 | **Dado** una entrega confirmada, **cuando** termina, **entonces** se genera un PDF con el solicitante, su correo, la ventana, cada ítem marcado, el administrador, la fecha y hora de entrega y un espacio para firmas; se descarga desde el navegador y se puede volver a generar mientras la solicitud esté `en_prestamo` o `devuelta` |
| CA-10.4 | **Dado** una solicitud `en_prestamo`, **cuando** el administrador confirma la devolución con un checklist igual, **entonces** pasa a `devuelta`, sus unidades quedan libres para otras solicitudes y se registra quién y cuándo. **SUPUESTO:** sin PDF de devolución |
| CA-10.5 | **Dado** un estudiante, **cuando** intenta entregar o recibir por la API, **entonces** recibe error de permiso |

## Épica 11 — Administración de kits

| ID | Criterio |
|---|---|
| CA-11.1 | **Dado** un administrador, **cuando** llena «Nuevo kit» (nombre, descripción) y agrega equipos con su cantidad, **entonces** el kit aparece en la sección «Kits» del catálogo |
| CA-11.2 | **Dado** un kit, **cuando** el administrador agrega, quita o cambia la cantidad de un equipo, o lo archiva, **entonces** el catálogo lo refleja; un kit archivado deja de verse y de poder pedirse |
| CA-11.3 | **Dado** una solicitud ya enviada que incluía un kit, **cuando** el kit cambia, **entonces** la solicitud conserva los ítems con los que se envió |
| CA-11.4 | **Dado** cualquier cambio de kits, **cuando** lo intenta alguien que no es administrador, **entonces** la base responde error de permiso |

## Épica 12 — Notificaciones por correo

| ID | Criterio |
|---|---|
| CA-12.1 | **Dado** una solicitud nueva, **cuando** se envía, **entonces** cada administrador recibe «Tienes una solicitud nueva» con un enlace a `/admin?pestana=solicitudes` |
| CA-12.2 | **Dado** una cuenta que pasa a `pendiente`, **cuando** ocurre, **entonces** cada administrador recibe «Tienes una cuenta por revisar» con un enlace a `/admin?pestana=cuentas` |
| CA-12.3 | **Dado** una solicitud que sigue `pendiente` 6 horas después de enviada, **cuando** se cumple el plazo, **entonces** cada administrador recibe un recordatorio con el enlace. **SUPUESTO:** una sola vez por solicitud |
| CA-12.4 | **Dado** un aviso para el administrador generado entre las 23:30 y las 06:30 (America/Guayaquil), **cuando** se envía, **entonces** sale a las 06:30 junto con los demás de la madrugada, en un solo correo resumen; los generados entre 06:30 y 23:30 salen sin esperar |
| CA-12.5 | **Dado** el enlace de un correo, **cuando** se abre sin sesión, **entonces** pide iniciar sesión y, al entrar, lleva a la pestaña indicada |
| CA-12.6 | **Dado** un aviso, **cuando** se envía, **entonces** sale una sola vez; si el envío falla, se reintenta hasta 5 veces y queda registrado el error |
| CA-12.7 | **Dado** un aviso para el estudiante (cuenta aprobada o rechazada, solicitud aprobada, rechazada o editada), **cuando** está en cola, **entonces** se envía por el mismo mecanismo sin esperar a la mañana. **SUPUESTO:** el PDF solo pide avisos para el administrador |

## Preguntas para el cliente (con la respuesta que asumimos)

| Pregunta | Asumimos |
|---|---|
| ¿Qué significa «calendario que indique en qué fecha están disponibles todos los artículos»? | Un selector de rango; al elegirlo, cada tarjeta dice si está disponible |
| ¿La calificación y las sanciones las ve la persona evaluada? | No, solo el administrador |
| ¿Una sanción o multa bloquea reservas automáticamente? | No; el bloqueo es una decisión aparte del administrador |
| ¿«Crear cuenta» envía una invitación por correo? | Deja el aviso en la cola; la persona entra con su código |
| ¿El recordatorio de 6 horas se repite? | No, una vez |
| ¿Los avisos al estudiante también esperan a las 06:30? | No |
| ¿El PDF de entrega lleva firma y una versión para la devolución? | Espacio para firmas; sin PDF de devolución |
| ¿Cuántos administradores recibirán los correos? | Todos los administradores habilitados (hoy uno solo) |

## No-alcance (sigue fuera)

Espacios y estaciones (Laboratorio MS-204, Editoras), subida de fotos por el administrador, inicio de sesión con Microsoft, cancelación por el estudiante, reportes, recordatorios de devolución (T−30) y avisos por otros canales.