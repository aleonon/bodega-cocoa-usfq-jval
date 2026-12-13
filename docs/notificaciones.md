# Correos de avisos (CA-12.1 a CA-12.7)

> Spec 02, épica 12 y decisión RC2-03. Última revisión: 13 dic 2026.
> **Estado:** CA-12.1 a CA-12.4, CA-12.6 y CA-12.7 están hechos en la base y el script. **CA-12.5 está pendiente en el cliente** (ver el final).
> **Nunca** pegues el token, la contraseña SMTP ni otras claves en el repositorio, en un chat ni en el código.

## Cómo funciona

Hoy la cola `email_outbox` guarda los avisos de cuentas y solicitudes. Con `06c_notificaciones.sql` y un script, esos avisos llegan por correo.

| Pieza | Qué hace |
|---|---|
| **La base** (`supabase/sql/06c_notificaciones.sql`) | Decide **qué** sale y **cuándo**. Cada aviso lleva destinatario, asunto, texto, ruta del enlace (`/admin?pestana=solicitudes`…) y la hora desde la que puede salir (`send_after`). |
| **El script** (`scripts/enviar-correos.mjs`) | Encola los recordatorios, toma lo que ya puede salir, lo agrupa por destinatario, lo envía por SMTP (nodemailer) y lo marca. |
| **GitHub Actions** (`.github/workflows/enviar-correos.yml`) | Ejecuta el script cada 10 minutos y cuando lo pides a mano. |

El script entra con la **clave pública** y un **token** propio (`MAIL_TOKEN`). Las tres funciones que usa (`mail_enqueue_reminders`, `mail_take_pending` y `mail_mark`) rechazan cualquier llamada sin ese token. La base guarda solo su hash sha256, en `private.mail_token`. No se usa `service_role`.

**La única barrera es el token.** La clave pública está en el JavaScript del sitio, así que cualquiera puede llamar a esas funciones como `anon`. Que una sesión de la aplicación (`authenticated`) no pueda ejecutarlas es solo orden, no protección. Si el token se filtra, cámbialo (paso 2).

### Qué avisos salen

| Aviso | Para | Cuándo sale |
|---|---|---|
| «Tienes una solicitud nueva» (CA-12.1), con enlace a `/admin?pestana=solicitudes` | Cada administrador habilitado | Con horario |
| «Tienes una cuenta por revisar» (CA-12.2), con enlace a `/admin?pestana=cuentas` | Cada administrador habilitado | Con horario |
| «Recordatorio: una solicitud sigue pendiente» (CA-12.3), una sola vez por solicitud, si sigue pendiente 6 h después de enviada y su retiro aún no llegó | Cada administrador habilitado | Con horario |
| Cuenta aprobada o rechazada; solicitud aprobada, rechazada o editada (CA-12.7) | La persona | En el acto |

Hay avisos que se registran pero **no se envían** (estado `omitido`):

- la cuenta deshabilitada y la entrega, porque CA-12.7 no los pide (quedan diferidos);
- las filas «a todos los administradores» que dejan el 03 y el 04, porque las reemplazan los avisos por administrador de arriba;
- los avisos al administrador de una solicitud o cuenta que ya se decidió antes de que saliera el correo.

**Horario (CA-12.4):** los avisos al administrador salen entre las **06:30** (incluida) y las **23:30** (excluida), hora de Ecuador. Lo que se genera entre las 23:30 y las 06:30 espera a las 06:30. A esa hora, si una persona tiene varios avisos, recibe **un solo correo**: «Tienes N avisos nuevos», con el enlace de cada uno. El script toma como máximo 100 avisos por ejecución: si alguna vez hubiera más pendientes a la vez, alguien podría recibir dos resúmenes. Esa regla vive en la base (`private.hora_envio_admin`): aunque el script corra de madrugada, la base no le entrega avisos al administrador.

**Una sola vez y reintentos (CA-12.6):** un aviso marcado `enviado` no se vuelve a tomar. Si el envío falla, el aviso se reintenta en las siguientes ejecuciones. «Hasta 5 veces» son **5 intentos en total**: el primero y 4 reintentos. Al quinto fallo queda `fallido` y el error se guarda en `last_error`. Si una ejecución se corta después de tomar un aviso y antes de marcarlo, la siguiente lo cuenta como un intento fallido.

Los reintentos van sin espera entre ellos. Con el cron cada 10 minutos, se gastan en unos 40 a 50 minutos. Si el SMTP estuvo caído más tiempo, vuelve a encolar los fallidos de las últimas horas desde el SQL Editor:

```sql
update public.email_outbox
   set status = 'pendiente', attempts = 0, last_error = null, claimed_until = null
 where status = 'fallido' and created_at > now() - interval '1 day';
```

**El plazo del recordatorio** está en `app_settings` (`admin_reminder_hours` = 6). Si lo cambias a `null`, se desactiva. Las solicitudes creadas antes de pegar el 06c por primera vez no reciben recordatorio (la fecha queda en `private.mail_install`). El recordatorio tampoco se encola mientras el aviso «solicitud nueva» de ese administrador no haya salido, ni antes de que pase el plazo desde que salió. Así, una solicitud enviada a las 23:45 no trae a las 06:30 la «nueva» y el «recordatorio» juntos.

Un aviso al administrador también se omite si, cuando va a salir, el destinatario ya no es administrador habilitado (por ejemplo, después de `05b_admin_unico`). Los textos que escribe la persona (su nombre) van entre comillas «…» y sin `://`. Eso **reduce**, pero no evita del todo, que el cliente de correo convierta un texto en enlace: Gmail también enlaza `www.…` y algunos dominios sueltos.

**Enlaces (CA-12.5):** el enlace completo es `SITE_URL` + ruta. Para que abra la pestaña pedida después de iniciar sesión, `/admin` tiene que mandar a `/entrar?volver=…` cuando no hay sesión. Ver «Pendiente en el cliente» al final.

## 1. Crear el token

En tu equipo, en una terminal:

```sh
openssl rand -hex 24
```

Copia el resultado: son 48 caracteres. Ese es el token. Lo vas a poner en dos lugares: en Supabase (paso 2) y en GitHub (paso 3).

## 2. Pegar en Supabase

En **SQL Editor → New query**, en este orden:

1. [`supabase/sql/06c_notificaciones.sql`](../supabase/sql/06c_notificaciones.sql), completo, y **Run**. Va después del 06b y antes del 07 (ver el paso 5g de [supabase-pasos-manuales.md](supabase-pasos-manuales.md)).
2. Copia [`supabase/sql/06c_token.ejemplo.sql`](../supabase/sql/06c_token.ejemplo.sql) como `supabase/sql/06c_token.local.sql`. Ese nombre está en `.gitignore`, así que nunca se sube. En la copia, cambia `PEGA_AQUI_EL_TOKEN` por tu token. Pégala y pulsa **Run**. Si dejas el marcador, la base responde «Cambia el marcador…» y no cambia nada.

**Después de pulsar Run, borra la consulta del editor y no la guardes con «Save».** El SQL Editor guarda el historial y los fragmentos, y ahí el token estaría en claro. Si la guardaste por error, bórrala en la lista de consultas.

Para cambiar el token más adelante, repite el paso 1 y este punto 2 con uno nuevo, y actualiza el secreto `MAIL_TOKEN` en GitHub.

## 3. Secretos en GitHub

En el repositorio: **Settings → Secrets and variables → Actions → New repository secret**. Crea estos siete. Aquí van solo los nombres; los valores los escribes tú en GitHub:

| Secreto | Qué es |
|---|---|
| `SUPABASE_URL` | La URL del proyecto: `https://<ref>.supabase.co` |
| `SUPABASE_ANON_KEY` | La clave **pública** (`sb_publishable_…` o la antigua *anon public*). **Nunca** la secreta ni `service_role` |
| `MAIL_TOKEN` | El token del paso 1 |
| `SMTP_USER` | La cuenta que envía, por ejemplo una cuenta de Gmail de COCOA |
| `SMTP_PASS` | Con Gmail, una **contraseña de aplicación**: la cuenta necesita verificación en dos pasos; se crea en *Cuenta de Google → Seguridad → Contraseñas de aplicaciones*. No es la contraseña normal |
| `SMTP_FROM` | El remitente, por ejemplo `Bodega COCOA <cuenta@gmail.com>`. Con Gmail tiene que ser la misma cuenta, o un alias verificado |
| `SITE_URL` | La URL pública del sitio, sin `/` final: `https://<sitio>.onrender.com` (paso 6 de [despliegue.md](despliegue.md)) |

Si no usas Gmail, crea también dos **variables** (pestaña *Variables*; no son secretas): `SMTP_HOST` y `SMTP_PORT`. Si no las creas, el script usa `smtp.gmail.com` y `465`.

## 4. Probar con `--simulacro` (en tu equipo)

El simulacro imprime los correos que se enviarían, con destinatario, asunto y texto. **No** envía, **no** marca y **no** encola recordatorios. No necesita las variables SMTP.

1. Crea en la raíz un archivo `.env.correos`. Los archivos `.env*` están en `.gitignore`. Pon dentro `SUPABASE_URL=…`, `SUPABASE_ANON_KEY=…`, `MAIL_TOKEN=…` y `SITE_URL=…`.
2. Instala las dependencias: `npm ci`.
3. Ejecuta: `node --env-file=.env.correos scripts/enviar-correos.mjs --simulacro`.

**No hagas envíos reales desde tu equipo** (sin `--simulacro`): fuera de Actions no hay `concurrency` ni el tope de 10 minutos, y una ejecución local larga podría cruzarse con la del cron y duplicar correos. Para un envío real, usa el paso 5.

No ejecutes el simulacro en GitHub Actions: imprime direcciones y textos, y en un repositorio público cualquiera puede leer esos registros. La ejecución normal solo imprime números y los ids de los avisos.

## 5. Forzar un envío desde GitHub

En el repositorio: **Actions → Enviar correos → Run workflow → Run workflow**. En un minuto aparece la ejecución. Ábrela y mira el paso `node scripts/enviar-correos.mjs`. Debe decir algo como `Recordatorios encolados: 0. Avisos listos: 2. Correos a armar: 1.` y, al final, `Listo. Enviados: 1. Con error: 0. Sin marcar: 0.`

Si la ejecución sale en rojo:

| Mensaje | Qué hacer |
|---|---|
| `Faltan variables de entorno: …` | Crea los secretos que nombra (paso 3) |
| `… Token de correo no válido.` | O no pegaste `06c_token.local.sql` (paso 2), o el `MAIL_TOKEN` de GitHub no es el que pegaste en Supabase. Compruébalo con `select count(*) from private.mail_token;` (debe dar `1`) y repite el paso 2 con el mismo token. Es un solo mensaje para los dos casos a propósito: quien no tiene el token no debe saber si el envío está montado |
| `Correo … falló (EAUTH …)` | Usuario o contraseña SMTP incorrectos (con Gmail, revisa la contraseña de aplicación). Ante un error de conexión o de autenticación, el script no intenta los demás correos de esa ejecución: los marca con el mismo error (cuenta un intento). Corrige y vuelve a encolar con el SQL de arriba si llegaron a `fallido` |

## 6. Cómo sé que funcionó (en el SQL Editor)

| Consulta | Resultado esperado |
|---|---|
| `select status, count(*) from public.email_outbox group by 1;` | Las filas de antes del 06c están en `omitido` |
| `select id, kind, to_email, subject, send_after, status, attempts, last_error from public.email_outbox order by id desc limit 10;` | Los avisos nuevos tienen asunto y `send_after`; tras una ejecución, están en `enviado` |
| `select has_function_privilege('anon', 'public.mail_take_pending(text, integer, boolean)', 'execute'), has_function_privilege('authenticated', 'public.mail_take_pending(text, integer, boolean)', 'execute');` | `true`, `false`. Lo que de verdad protege es el token |

## Lo que conviene saber

- **El cron de GitHub no es puntual.** Las ejecuciones programadas pueden llegar varios minutos tarde, o saltarse cuando hay mucha carga. Por eso los avisos de las 06:30 pueden llegar algo después.
- **GitHub desactiva los workflows programados** de un repositorio público tras 60 días sin actividad. Si dejan de llegar correos, revisa **Actions** y vuelve a activarlo.
- **Duplicados.** Si el script envía un correo pero no logra marcarlo (por ejemplo, se corta la red), el aviso queda reservado 10 minutos y después se vuelve a enviar. Es raro, y es preferible a perder el aviso.
- **Límites de Gmail:** unos 500 correos al día por cuenta. De sobra para COCOA.
- **El intervalo:** el repositorio es **público**, así que Actions no cobra minutos y el flujo corre cada 10 minutos. Si pasara a privado, cada ejecución cuenta al menos 1 minuto: 6 por hora × 24 × 31 ≈ 4 464 minutos al mes, más que los 2 000 gratuitos. Ahí habría que cambiar el cron a `*/30 * * * *`, que da 48 × 31 ≈ 1 488 minutos al mes.

## Decisiones

- **Excepción a AGENTS.md:** `mail_enqueue_reminders`, `mail_take_pending` y `mail_mark` son `SECURITY DEFINER` y no validan `auth.uid()` ni el rol, porque el script no tiene sesión de usuario. En su lugar exigen el token (`private.exigir_token_correo`) y tienen `search_path = ''`. Conviene registrar esta excepción en la spec o en AGENTS.md cuando el equipo la apruebe.
- **Dependencia nueva `nodemailer`** (única en `dependencies`): Node no trae cliente SMTP y escribir uno propio sería más riesgoso. El workflow instala solo esta dependencia (`npm ci --omit=dev`).
- **Tipografía del correo:** el título va en Inter/Arial y no en Archivo Black (excepción a DESIGN.md): los clientes de correo no cargan fuentes web. Los colores salen de `tokens.css`.
- **Acciones de GitHub fijadas por SHA** (`actions/checkout`, `actions/setup-node`, etiqueta v4), porque el trabajo maneja `SMTP_PASS` y `MAIL_TOKEN`.
- **Sin tipos de aviso nuevos:** el 04 redefine `email_outbox_kind_check`. Los avisos al administrador usan `request_submitted` y `account_pending` con `payload.aviso` = `nueva` o `recordatorio`.

## Pendiente en el cliente (CA-12.5)

Hoy `/admin` está protegido solo con `<SoloAdmin>` (`client/src/rutas.tsx`). Sin sesión, `SoloAdmin` manda a `/` con un aviso, **no** a `/entrar?volver=/admin?pestana=…`. `/entrar` ya sabe volver (`rutaSegura`) y `PaginaAdmin` ya lee `?pestana=`, pero falta que la guarda pida la sesión primero: por ejemplo, envolver `/admin` también en `<RequiereSesion>`, o que `SoloAdmin` redirija a `/entrar?volver=…` cuando no hay usuario. Es de Juanes (`paginas/admin` y `rutas.tsx`).
