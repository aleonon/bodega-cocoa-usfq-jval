# Ensayo de la demostración — miércoles 16 de diciembre de 2026

> Guion para mostrar Bodega COCOA de punta a punta en **8 minutos**, con una versión corta de **5**. Escrito el 13 dic 2026 a partir de las specs, las pruebas y los documentos.
> **Nadie ha recorrido todavía este guion completo en el sitio publicado.** Los nombres de botones y mensajes salen de las pruebas automáticas (`client/src/pruebas/`), no de pantallas que yo haya visto. Ensayen una vez con el sitio real y corrijan aquí lo que no coincida.
> Estado de cada criterio: [AUDITORIA-avance-3.md](AUDITORIA-avance-3.md). Lo que falta: [pendientes.md](pendientes.md).

## Quién hace qué

**Propuesta:** cámbienla si prefieren otro reparto.

| Rol | Cuenta | Quién la maneja | Dónde |
|---|---|---|---|
| **Administrador** | El correo de `admin_emails` (el que dejó `05b_admin_unico.local.sql`). Entra **solo con código**, porque la base anuló su contraseña | Ailyn | Portátil, **perfil 1** del navegador, proyectado |
| **Estudiante habilitado** | Un correo USFQ ya `habilitado` cuyo buzón **reciba el código**: con el correo integrado de Supabase, solo llega a miembros del equipo del proyecto. **La web solo entra con código** (no hay inicio con contraseña), así que una cuenta creada con contraseña en el panel no sirve para entrar | Juanes | Portátil, **perfil 2** |
| **Cuenta por aprobar** | Una cuenta USFQ de prueba **pendiente**. Como nunca entra, puede crearse en **Authentication → Users → Add user** (paso 7 de [supabase-pasos-manuales.md](supabase-pasos-manuales.md)): nace pendiente | La aprueba el administrador | Solo aparece en `/admin` → Cuentas |
| **Cuenta para calificar o bloquear** | La del estudiante, u otra de prueba ya habilitada | La califica el administrador | `/admin` → Cuentas → «Ver perfil» |
| **Teléfono** | **Sin sesión** | Juanes | Para mostrar el catálogo a 390 px y el error de un correo de Gmail en `/entrar` (con sesión, `/entrar` redirige) |

Nunca usen cuentas de demostración que estén en `admin_emails`. No escriban contraseñas, el token ni claves en la pantalla compartida.

## Qué dejar listo (el martes por la tarde)

1. **Sesiones abiertas:** el administrador, en el perfil 1, y el estudiante, en el perfil 2. El teléfono, sin sesión. El código llega por correo y el correo integrado de Supabase tiene un límite de 2 correos por hora ([supabase-pasos-manuales.md](supabase-pasos-manuales.md), paso 6): **no dependan de pedir un código en vivo**.
2. **Cuenta pendiente:** registren una cuenta de prueba hasta que quede «Pendiente» en `/admin` → Cuentas. Sirve para el paso «aprobar». Si prefieren mostrar «Crear cuenta», tengan a mano un correo USFQ de prueba que no exista (queda «Esperando primer ingreso»).
3. **Solicitudes con fechas futuras**, todas con retiro entre 08:30 y 17:00 y horas en punto o y media:
   - **S1, pendiente:** la de reserva, por si el envío en vivo falla. Por ejemplo, el jueves 17 dic de 10:00 a 12:00.
   - **S2, aprobada:** para «Editar» y luego «Entregar». Por ejemplo, el viernes 18 dic de 10:00 a 13:00. Entregar antes del inicio está permitido y queda marcado en `audit_log` ([P15](preguntas-abiertas.md)). Lo que no se puede es entregar después del fin.
   - Al editar, el **nuevo** inicio debe ser futuro y cumplir el horario de retiro ([P13](preguntas-abiertas.md)). Al editar S2, elijan otro día futuro.
4. **Carrito vacío** en la cuenta del estudiante (vence a los 60 minutos de crearlo).
5. **Correos:** el último «Run workflow» del martes salió en verde. Los secretos de GitHub están cargados ([notificaciones.md](notificaciones.md), paso 3).
6. **Capturas para el plan B**, tomadas en el ensayo, una por paso del recorrido (lista abajo), en una carpeta del escritorio.
7. **Pestañas abiertas en el perfil 1:** el sitio, GitHub → Actions → «Enviar correos» y la bandeja del correo del administrador.
8. **Decisiones RC2:** la edición (RC2-01), los correos (RC2-03), «Crear cuenta» (RC2-04) y la excepción del token (RC2-05) siguen **pendientes de aprobación** por el equipo. Apruébenlas antes del miércoles, o digan en la demo que son propuestas.
9. **Comprobar el proyecto real** con las consultas «Cómo sé que funcionó» de los pasos 5c a 5g de [supabase-pasos-manuales.md](supabase-pasos-manuales.md): que estén pegados el 06, 06b, 06c (con su token), 07 y 07b.

## Horario de los correos al administrador

Los avisos **al administrador** (solicitud nueva, cuenta por revisar, recordatorio) **no salen entre las 23:30 y las 06:30** (hora de Ecuador). Lo que se genera en ese horario sale a las 06:30, en **un solo correo** («Tienes N avisos nuevos»). Si preparan datos el martes por la noche, el miércoles a las 06:30 llegará ese resumen: es lo esperado.

Los avisos **a la persona** (cuenta aprobada o rechazada; solicitud aprobada, rechazada o editada) salen sin esperar.

Durante la demostración (de día) los avisos al administrador salen en la siguiente ejecución. Para no esperar al cron (cada 10 minutos y a veces tarde), se fuerza con **Actions → Enviar correos → Run workflow → Run workflow**. La ejecución tarda alrededor de un minuto en aparecer.

## Guion de 8 minutos

| Tiempo | Quién | Qué se muestra | Qué decir |
|---|---|---|---|
| 0:00–0:40 | Juanes | **Portada** `/`: qué es Bodega COCOA, la muestra de equipos y «Ver catálogo» | «Menos fricción. Más creación.» No es una tienda: no hay precios. Toda reserva la aprueba COCOA |
| 0:40–1:40 | Juanes | **Catálogo** con las pestañas «Equipos sueltos» y «Kits». Buscar «tascam». En «Disponibilidad por fechas», elegir un rango y pulsar «Consultar disponibilidad»: cada tarjeta dice «Disponible (N)» o «No disponible». Mostrar «Solo disponibles» | La búsqueda ignora tildes y mayúsculas. Un kit está disponible si lo están todos sus componentes. La disponibilidad por fechas exige iniciar sesión (decisión SUPUESTO, CA-6.4) |
| 1:40–2:20 | Juanes | **Entrar**: en el teléfono (sin sesión), `/entrar` con un correo de Gmail → «Usa tu correo USFQ…». En el perfil 2 la sesión ya está abierta: se explica el código de 6 dígitos sin pedirlo | Solo correos `@estud.usfq.edu.ec` y `@usfq.edu.ec`. La cuenta nace «pendiente» |
| 2:20–3:00 | Ailyn | **El administrador aprueba la cuenta**: `/admin` → Cuentas → Pendientes → «Aprobar» (o «Crear cuenta» → «Esperando primer ingreso») | Solo el administrador habilita. Todo queda en `audit_log` |
| 3:00–3:50 | Juanes | **Carrito con contador**: «Agregar a mi solicitud» en dos equipos. El número de la barra sube sin recargar | El carrito no reserva y vence a los 60 minutos |
| 3:50–4:40 | Juanes | **Solicitud**: en `/carrito`, fechas futuras, «Consultar disponibilidad» (sin ese paso no deja enviar), cada ítem «Disponible», propósito y «Enviar solicitud». En «Mis solicitudes», «Pendiente de aprobación» y la hora de envío | Enviar retiene las unidades. Es todo o nada: si un equipo no alcanza, no se crea nada y el mensaje lo nombra |
| 4:40–5:20 | Ailyn | **Correo al administrador**: Actions → «Run workflow». Mientras corre, explicar el horario. Abrir el correo «Tienes una solicitud nueva» y su enlace, que lleva a `/admin?pestana=solicitudes` | Lo envía GitHub Actions cada 10 minutos. Hoy lo forzamos. De 23:30 a 06:30 no se envía nada al administrador |
| 5:20–6:00 | Ailyn | **Editar fechas**: en Solicitudes, «Editar» en S2 (o en la recién enviada) → cambiar el día → «Guardar cambios» → «Solicitud actualizada.» | La base revisa otra vez la disponibilidad. Si no cabe, no cambia nada. La persona recibe un aviso con lo que cambió |
| 6:00–6:50 | Ailyn | **Entrega**: en S2 (aprobada), «Entregar» → «Marcar todo» → «Confirmar entrega». Se descarga el PDF. Abrirlo | Sin todo marcado no se puede confirmar. El PDF lleva quién entregó, cuándo y las firmas |
| 6:50–7:20 | Ailyn | **Devolución**: «Registrar devolución» con el mismo checklist → «Devuelta» | Las unidades quedan libres para otras solicitudes |
| 7:20–8:00 | Ailyn | **Calificar o bloquear**: Cuentas → «Ver perfil» del estudiante → estrellas y observación. O el interruptor «Bloquear usuario» con un motivo, y el chip «Bloqueadas» | La persona no ve su calificación (SUPUESTO). Una multa no bloquea por sí sola; bloquear es aparte |

## Versión corta de 5 minutos

| Tiempo | Qué |
|---|---|
| 0:00–0:30 | Portada y lema |
| 0:30–1:15 | Catálogo: pestañas, búsqueda y un rango en el calendario |
| 1:15–1:45 | Entrar (ya con sesión) y el administrador aprueba la cuenta pendiente |
| 1:45–2:30 | Agregar 2 equipos (sube el contador), fechas y «Enviar solicitud» → «Pendiente de aprobación» |
| 2:30–3:00 | «Run workflow» y, mientras corre, explicar el horario 23:30–06:30. El correo se muestra al final si ya llegó |
| 3:00–3:30 | «Editar» las fechas de S2 |
| 3:30–4:20 | «Entregar» S2 con checklist y PDF, y «Registrar devolución» |
| 4:20–5:00 | Calificar con estrellas (o bloquear) y cerrar con el correo recibido |

## Si algo falla (plan B)

Regla: **no depurar en vivo**. Se dice una frase, se muestra la captura y se sigue.

| Falla | Qué decir y hacer |
|---|---|
| No carga el sitio (Render dormido o caído) | «El sitio gratuito tarda en despertar.» Esperen 30 s y recarguen una vez; si no, sigan con las capturas |
| Se cerró la sesión del estudiante o del administrador | «Supabase limita los correos de prueba.» Pidan **un** código al buzón de esa persona (es de un miembro del equipo) y, mientras llega, sigan con las capturas. No pidan más de uno: el límite es de 2 por hora |
| «Enviar solicitud» dice que un equipo ya no está disponible | «Es la regla de todo o nada: otra solicitud lo tiene.» Cambien la fecha o usen S1 |
| «Run workflow» sale en rojo o el correo no llega | «El envío depende del SMTP; lo dejamos en cola y se reintenta hasta 5 veces.» Muestren la captura del correo del ensayo |
| El PDF no se descarga (sobre todo en Safari) | «La entrega ya quedó registrada; el PDF se vuelve a generar con "Descargar PDF".» Pasen a Chrome o muestren la captura |
| «El inicio debe ser en el futuro.» al editar | Elijan un día futuro, entre las 08:30 y las 17:00, en horas en punto o y media |
| Cualquier otro error | Lean el mensaje en voz alta (está en español), muestren la captura de ese paso y sigan |

**Capturas que hay que tomar en el ensayo:** portada; catálogo con un rango y tarjetas «Disponible»/«No disponible»; `/entrar` con el error de Gmail; Cuentas → Pendientes; barra con el contador; carrito con fechas y «Disponible»; «Mis solicitudes» con «Pendiente de aprobación» y la hora; ejecución verde de Actions; correo «Tienes una solicitud nueva»; edición guardada; checklist; el PDF abierto; «Devuelta»; perfil con estrellas; chip «Bloqueadas».

## Lista de comprobación — miércoles a las 7:30

Cada punto se tacha a mano. Si uno falla, decidan si se cambia el guion o se usa el plan B.

- [ ] El sitio publicado abre `/` y `/catalogo`, y F5 en `/catalogo` no da 404
- [ ] El perfil 1 sigue con la sesión del **administrador** (`/admin` abre sin pedir código)
- [ ] El perfil 2 sigue con la sesión del **estudiante**; su carrito está vacío (sin número en la barra) y la cuenta **no** quedó bloqueada en el ensayo (si lo está: Cuentas → «Bloqueadas» → desbloquear)
- [ ] El teléfono abre el sitio **sin sesión**
- [ ] En `/admin` → Cuentas → Pendientes está la cuenta por aprobar (la del ensayo ya quedó aprobada: creen otra)
- [ ] En `/admin` → Solicitudes: S1 sigue «Pendiente de aprobación» y S2, «Aprobada», ambas con fechas futuras. La S2 del ensayo quedó «Devuelta»: creen otra y apruébenla. Si alguna venció, creen otra
- [ ] GitHub → Actions → «Enviar correos»: el workflow está activo y la última ejecución salió en verde
- [ ] En la bandeja del administrador está el resumen de las 06:30, si se crearon avisos durante la noche
- [ ] «Run workflow» de prueba: verde, con `Con error: 0`
- [ ] El PDF se descarga en el navegador de la demostración (hagan una entrega de prueba o «Descargar PDF» de una «En préstamo»)
- [ ] La carpeta de capturas está en el escritorio
- [ ] El portátil está conectado a la corriente; las notificaciones del sistema, silenciadas; las pestañas con datos privados, cerradas; el zoom del navegador, al 125 %
- [ ] Los dos repasan quién dice qué en cada paso del guion de 8 minutos
