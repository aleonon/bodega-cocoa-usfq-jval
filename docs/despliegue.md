# Despliegue en Render (Static Site)

Guía para publicar el cliente de Bodega COCOA (`client/`) en una URL pública de Render. Deja listo el sitio para **CA-5.1** (recargar `/catalogo` no da 404 y no hay llamadas a `localhost`) y **CA-5.2** (el código publicado no contiene claves secretas, costos ni series) de la [spec 01](specs/01-recorrido-2-dic.md), y explica cómo comprobarlos. La evidencia solo existe cuando el sitio está publicado y pasas la lista de comprobación del final.

No hay servidor propio: Render solo sirve los archivos que genera `npm run build` (`client/dist`), y el navegador habla directamente con Supabase usando la **clave pública**. Los permisos los impone la base (RLS y funciones), no el sitio.

## Antes de empezar

- Tienes cuenta en [Render](https://render.com) y acceso al repositorio en GitHub.
- El SQL de `supabase/sql/` ya está ejecutado en orden (ver [`supabase-pasos-manuales.md`](supabase-pasos-manuales.md)).
- Lo que quieres publicar está en `main` en GitHub: `git pull --rebase` y luego `git push`.
- Tienes a mano, desde Supabase:
  - la **URL del proyecto** (`https://<ref>.supabase.co`): botón **Connect** arriba en el panel, o **Project Settings → Data API**;
  - la **clave pública**: **Project Settings → API Keys** → *Publishable key* (`sb_publishable_…`); si tu proyecto usa las antiguas, pestaña **Legacy API Keys** → *anon public*.
  Nunca la *Secret key* (`sb_secret_…`) ni la `service_role`.
- Para comprobar el build en tu equipo: Node 22 (22.12 o superior) y, dentro de `client/`, `npm install && npm run build`. Debe terminar en `✓ built in …` sin avisos.

## Los 8 pasos

### 1. Crear el Static Site conectado a GitHub

En el panel de Render: **New → Static Site**. Si es la primera vez, pulsa **Connect GitHub** y autoriza a Render a ver el repositorio. Elige el repositorio del proyecto y la rama **`main`**.

### 2. Nombre y Root Directory

- **Name**: el que quieras; forma la URL pública `https://<sitio>.onrender.com`.
- **Root Directory**: `client`

Así Render trabaja dentro de `client/`, donde están `package.json` y el código de la interfaz. El resto del repositorio (SQL, documentos) no se publica.

### 3. Build Command

```
npm install && npm run build
```

`npm run build` comprueba los tipos (`tsc -b`) y genera el sitio con Vite. Vite 8 necesita Node 22.12 o superior; `client/package.json` lo declara en `engines` (`22.x`), pero para no depender de eso agrega también la variable `NODE_VERSION` = `22` en el paso 5. En los registros del build verás qué versión de Node usó Render.

### 4. Publish Directory

```
dist
```

Es relativo al Root Directory: Render publica `client/dist`.

### 5. Variables de entorno

En **Environment Variables** (o **Advanced → Add Environment Variable**) agrega estas tres:

| Clave | Valor |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://<ref>.supabase.co` (la URL del proyecto) |
| `VITE_SUPABASE_ANON_KEY` | la clave **pública**: `sb_publishable_…` o la antigua *anon public* (`eyJ…`) |
| `NODE_VERSION` | `22` (la versión de Node para compilar; no es secreta) |

**Son públicas a propósito.** Vite copia todas las variables `VITE_…` dentro del JavaScript que se descarga cualquier visitante, así que cualquiera puede leerlas con las herramientas del navegador. Eso está bien para la clave pública: solo permite lo que RLS y las funciones de la base autorizan.

**Nunca pongas aquí la clave secreta** (*Secret key* `sb_secret_…` ni la `service_role`): saltaría RLS y quedaría a la vista de todo el mundo. El cliente se niega a arrancar si detecta una (`client/src/api/supabase.ts`: la página queda en blanco y el aviso sale en la consola), pero para entonces la clave ya estaría publicada. Si te pasa, rótala de inmediato en Supabase y corrige la variable.

Como Vite las copia **al compilar**, si cambias una variable después hay que volver a compilar: **Manual Deploy → Clear build cache & deploy**.

### 6. Crear el sitio y revisar el primer despliegue

Pulsa **Create Static Site** (o **Deploy Static Site**). En **Logs** debe verse `npm run build` y al final `✓ built in …`, sin errores. Cuando el estado sea **Live**, la URL `https://<sitio>.onrender.com` ya responde.

### 7. Regla de reescritura para las rutas del cliente

La aplicación decide qué pantalla mostrar en el navegador (`/catalogo`, `/entrar`, `/carrito`…), pero esos archivos no existen en el servidor. Sin esta regla, recargar `/catalogo` o abrir un enlace directo da **404**.

En el sitio: **Redirects/Rewrites → Add Rule**:

| Source | Destination | Action |
| --- | --- | --- |
| `/*` | `/index.html` | **Rewrite** |

Tiene que ser **Rewrite**, no *Redirect*: la URL del navegador no cambia y la aplicación abre la pantalla correcta. Render no aplica la regla a archivos que sí existen, así que `/assets/…` (JS, CSS y fuentes) se siguen sirviendo normalmente. Guarda la regla; si al probar todavía ves el 404, haz **Manual Deploy → Deploy latest commit**.

### 8. Agregar la URL pública en Supabase

En Supabase: **Authentication → URL Configuration**.

- **Site URL**: `https://<sitio>.onrender.com`
- **Redirect URLs** → **Add URL**: `https://<sitio>.onrender.com/**`
  Deja también `http://localhost:5173/**` para seguir probando en tu equipo con `npm run dev`.

El acceso usa un código de 6 dígitos que se escribe en la propia página, pero Supabase arma con estos valores cualquier enlace que vaya en los correos de Auth. Sin ellos, un enlace podría llevar a `localhost`.

## Lista de comprobación después de desplegar

### Automática (CA-5.1 y CA-5.2)

Desde la raíz del repositorio, con la URL real:

```
node scripts/revisar-publicado.mjs https://<sitio>.onrender.com
```

No necesita credenciales ni dependencias: descarga lo mismo que cualquier visitante, incluidos los archivos JS que se cargan después. Debe terminar en `✔ Todo cumple.` (código de salida 0). Comprueba:

- `/`, `/catalogo`, `/entrar` y una ruta inventada responden 200 con `index.html` (la regla del paso 7).
- Los archivos de `/assets` llegan como JavaScript, no reescritos.
- El cliente apunta a `https://<ref>.supabase.co` y no hay ninguna URL local (`localhost`, `127.0.0.1`…) fuera de los dos valores internos conocidos de las librerías (`http://localhost` y `http://localhost:9999`).
- Si la ruta se *redirige* en vez de reescribirse, lo dice (la acción del paso 7 debe ser **Rewrite**).
- No hay ninguna clave `sb_secret_…` ni ningún JWT con `role: service_role`.
- No aparecen `cost_price` ni `serial_number`.

### En el navegador

- [ ] Abre `https://<sitio>.onrender.com/catalogo` y **recarga** la página (Ctrl+R o Cmd+R): se ve el catálogo, no un 404.
- [ ] Abre directamente la ficha de un equipo (`/catalogo/<slug>`) y recarga: se ve la ficha.
- [ ] Abre `/entrar`: aparece el formulario «Correo USFQ».
- [ ] Abre las herramientas del navegador (F12) → **Network**, recarga y escribe `localhost` en el filtro: **no debe aparecer ninguna petición**. Todas las llamadas de datos van a `https://<ref>.supabase.co`.
- [ ] En la pestaña **Console** no hay errores en rojo. Si faltan las variables, la página queda en blanco y el único aviso es «Falta configurar VITE_…» en la consola.

### Búsqueda de claves en `client/dist` (opcional, en tu equipo)

Si compilas en tu equipo con las mismas variables, puedes revisar `client/dist` directamente. Ten en cuenta que **la búsqueda literal siempre encuentra dos archivos, y es lo esperado**:

```
grep -rlE "service_role|sb_secret_" client/dist
```

- `assets/index-….js`: la guarda propia de `api/supabase.ts` que **rechaza** claves secretas (el mensaje «tiene una clave secreta (service_role)» y la comprobación `startsWith("sb_secret_")`).
- `assets/supabase-….js`: una comprobación equivalente dentro de la librería supabase-js.

Lo que **no** debe aparecer es una clave de verdad. Estos dos comandos deben salir vacíos:

```
grep -rEo "sb_secret_[A-Za-z0-9_-]{20,}" client/dist
grep -rEoh "eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+" client/dist
```

Si el segundo encuentra algo (pasa con la clave *anon* antigua, que es un JWT), es la clave pública; `scripts/revisar-publicado.mjs` la decodifica y avisa solo si su rol es `service_role`.

Igual pasa con `localhost`: aparece unas cinco veces dentro de react-router y supabase-js como valor interno (por ejemplo, la base `http://localhost` para analizar URLs). No son peticiones; la prueba que cuenta es la pestaña **Network**.

## Si algo falla

| Síntoma | Causa probable | Qué hacer |
| --- | --- | --- |
| Página en blanco; en **Console**: «Falta configurar VITE_SUPABASE_URL…» | Faltan las variables o tienen otro nombre | Revisa el paso 5 y haz **Clear build cache & deploy** |
| Página en blanco; en **Console**: «…tiene una clave secreta (service_role)…» | Pusiste la clave secreta | Rótala en Supabase **ya** (quedó publicada), pon la clave pública y vuelve a desplegar |
| Recargar `/catalogo` da 404 | Falta la regla del paso 7 o es *Redirect* | Crea la regla `/*` → `/index.html` con **Rewrite** |
| El catálogo carga pero vacío o con error | El SQL no está aplicado o la URL es de otro proyecto | Revisa `VITE_SUPABASE_URL` y los pasos de `supabase-pasos-manuales.md` |
| El build falla con un error de versión de Node | Render usó un Node antiguo | Agrega `NODE_VERSION` = `22` y vuelve a desplegar |
| Los enlaces de los correos llevan a `localhost` | Falta la URL en Supabase | Paso 8 |
| Justo después de un despliegue, una pantalla no abre o sale un error al navegar | La pestaña tenía cargada la versión anterior, cuyos archivos ya no existen | Recarga la página (Ctrl+R o Cmd+R) |
