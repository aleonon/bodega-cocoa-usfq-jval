# Revisión visual con Chrome headless (sin dependencias)

Chrome headless no baja de 500 px de ancho con `--window-size`, así que estos scripts
emulan el ancho real (390, 1280…) con el protocolo de DevTools y el `WebSocket` de Node 22+.

```sh
# 1. En client/: npm run dev -- --port 5179 --strictPort
# 2. Chrome con depuración remota (macOS):
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new \
  --remote-debugging-port=9333 --user-data-dir=/tmp/perfil-cocoa about:blank &
# 3. Captura y medida de desborde (scrollWidth vs. innerWidth):
node scripts/revision-visual/capturar.mjs 9333 catalogo-390.png http://localhost:5179/catalogo 390
# 4. Evidencia del catálogo (conteos, búsqueda, fichas):
node scripts/revision-visual/evidencia.mjs 9333 http://localhost:5179
```

Usa el proyecto de Supabase de `client/.env.local` (solo lecturas públicas con la clave pública).
Las capturas no se versionan.
