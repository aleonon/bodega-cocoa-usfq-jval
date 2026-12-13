# Bodega COCOA 2.0 — AGENTS.md

Plataforma web para reservar equipos de COCOA (USFQ). Lema: «Menos fricción. Más creación.»
No es una tienda: sin precios ni «Comprar». Toda reserva la aprueba el administrador, completa (todo o nada).
Antes de editar lee `DESIGN.md`, la spec vigente en `docs/specs/` y, si hace falta, `docs/contexto-proyecto.md`.

## Stack
- `client/`: React + Vite + TypeScript, react-router-dom, `@supabase/supabase-js`, CSS con tokens (`client/src/styles/tokens.css`). Sin Tailwind ni kits de UI.
- Base de datos: Supabase (Postgres, Auth, Storage). Sin servidor propio. SQL versionado en `supabase/sql/` (01, 02, 03… se ejecutan en orden en el SQL Editor).
- El catálogo (`products`, `assets`, `stock_items`, `kits`…) lo entregó el profesor: no lo rediseñes ni lo reimportes; agrega tablas encima.

## Convenciones
- Sí: interfaz, errores, correos, commits y documentación en español, tuteo. Marcas y modelos en su idioma.
- Sí: BD con nombres en inglés (como el esquema del profesor) y valores de estado en español (`pendiente`, `aprobada`). Código del cliente con nombres en español, como en clase.
- Sí: solo `client/src/api/*.ts` llama a Supabase. Los componentes no llaman a Supabase ni escriben colores sueltos.
- Sí: cada pantalla con cargando, vacío, error recuperable y éxito.
- Nunca: costos, números de serie, notas internas ni datos de otros usuarios hacia el navegador.
- Nunca: claves en el código ni en git. El cliente usa solo la clave pública (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`). No uses `service_role`.
- Nunca: tablas en `public` sin RLS y sin `GRANT` explícito (desde 2026 Supabase ya no las expone solas).
- Nunca: funciones `SECURITY DEFINER` sin `search_path = ''` ni sin validar `auth.uid()` y el rol dentro del cuerpo.
  - Única excepción (RC2-05, `docs/specs/02-ajustes-cliente.md`), solo a validar `auth.uid()` y el rol (el `search_path = ''` sigue siendo obligatorio): `mail_enqueue_reminders`, `mail_take_pending` y `mail_mark` del 06c las ejecuta `anon` desde el script de correos, sin sesión y sin `service_role`. Las protege un token aleatorio de 24 bytes (`openssl rand -hex 24`) cuyo sha256 vive en `private.mail_token`. Si se filtra, se pueden leer, retener y marcar avisos de la cola: se rota fijando uno nuevo. No agregues otras sin una decisión nueva.
- Nunca: confiar en `user_metadata` para permisos. Nadie cambia su propio `status` ni `user_type`.
- Nunca: dependencias nuevas sin justificarlas en una línea.

## Dominio
- Cuenta: `sin_verificar` → `pendiente` → `habilitado` | `rechazado` | `deshabilitado`. Solo `habilitado` usa carrito y envía solicitudes.
- Solicitud: `pendiente` («Pendiente de aprobación») → `aprobada` → `en_prestamo` → `devuelta`; alternos `rechazada`, `cancelada`, `vencida`.
- El carrito no reserva y vive 60 min. Enviar la solicitud retiene unidades hasta que se rechace, cancele o venza.
- Unidades con serie (`assets`): restricción `EXCLUDE` con `btree_gist`. Lotes (`stock_items`): bloqueo de fila y suma de reservas.
- Horas en UTC en la BD; se muestran en `America/Guayaquil`, 24 h.

## Diseño
`DESIGN.md` manda sobre cualquier skill. Contraste ≥ 4.5:1, objetivos táctiles ≥ 44 px, foco visible. Sin foto: placeholder «Fotografía pendiente».

## Cómo trabajar
1. Responde primero con un plan de máximo 15 líneas y tus supuestos. Si dudas, pregunta.
2. Trabaja contra los criterios de `docs/specs/`. Un commit por criterio; el mensaje lleva su id (por ejemplo `CA-3.5`).
3. Antes de dar algo por terminado corre lint, tests y build, y reporta exactamente qué corriste y qué salió. Nunca afirmes pruebas que no corriste.
4. Lo que no está en la spec vigente no se construye: anótalo como diferido.
5. Comandos (se crean en el prompt de cimientos): `npm run dev` · `npm test` · `npm run lint` · `npm run build`.
