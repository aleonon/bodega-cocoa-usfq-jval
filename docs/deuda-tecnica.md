# Deuda técnica — correcciones recibidas el 16 de diciembre de 2026

> Las cuatro correcciones llegaron el **16 de diciembre de 2026, día de la presentación**, después de cerrar la entrega. Ninguna entró: no hubo tiempo de construirlas, probarlas ni revisarlas sin arriesgar lo que ya funcionaba.
> Resumen en [pendientes.md](pendientes.md), sección «Correcciones del 16 dic 2026». Los esfuerzos son estimaciones e incluyen pruebas y revisión.

## CR-A · Entrar / registrarse: bloque centrado y más separado del margen superior

| Campo | Detalle |
|---|---|
| Origen | Corrección recibida el 16 dic 2026 (día de la presentación) |
| Estado | Pendiente |
| Por qué no entró | Llegó el día de la presentación. Es solo CSS y de bajo riesgo, pero no quedaba tiempo de medirla a 390 y 1280 px ni de recorrerla con teclado (M10) antes de presentar |
| Esfuerzo | ≈ 1 h |
| Propuesta técnica | En `client/src/componentes/cuenta/Cuenta.module.css` (no en `paginas.pagina`, que comparte el catálogo), centrar la columna del formulario y subir su margen superior con tokens `--space-*`, cuidando el panel de foto de escritorio y la franja de 180 px de móvil.<br>Sin cambiar textos ni lógica. Comprobar a 390 y 1280 px que en celular el formulario no quede debajo del pliegue |

## CR-B · Reemplazar el texto «Fotografía pendiente» por un placeholder visual

| Campo | Detalle |
|---|---|
| Origen | Corrección recibida el 16 dic 2026 (día de la presentación) |
| Estado | Pendiente |
| Por qué no entró | Llegó el día de la presentación. Es casi solo CSS y de bajo riesgo, pero **contradice lo escrito**: AGENTS.md («Diseño») y los criterios CA-2.1 (spec 01) y CA-6.1 (spec 02) piden el placeholder «Fotografía pendiente». Además, 3 pruebas (`catalogo.test.tsx`, `catalogo-secciones.test.tsx`, `portada.test.tsx`) buscan ese texto |
| Esfuerzo | ≈ 2 h, más actualizar la spec y AGENTS.md |
| Propuesta técnica | En `client/src/componentes/catalogo/Imagen.tsx`, cambiar el `<p>` visible por un ícono o patrón en CSS (colores solo desde `tokens.css`) y conservar `role="img"` con `aria-label` «Fotografía pendiente de <nombre>». Ojo con el caso `decorativa` (la portada), que hoy no lleva `aria-label`: decidir si queda sin marcador a propósito.<br>Las pruebas que buscan el texto visible (`catalogo.test.tsx:96` y `:105`, `portada.test.tsx:88`) se reescriben, y AGENTS.md y los criterios se ajustan en el mismo cambio |

## CR-C · Etiquetas de estado en las tarjetas, distintas para usuario y administrador

| Campo | Detalle |
|---|---|
| Origen | Corrección recibida el 16 dic 2026 (día de la presentación) |
| Estado | Pendiente |
| Por qué no entró | Llegó el día de la presentación y requiere SQL con RLS y RPC. Hoy `assets.status` solo se compara con `'disponible'` (`04_reservas.sql`), y `anon` y `authenticated` leen esa columna (`02_seguridad_catalogo.sql:54`). Agregar estados toca el cálculo de disponibilidad y la aprobación, que son la garantía contra la doble reserva: no se cambia sin pruebas |
| Esfuerzo | ≈ 1–2 días |
| Propuesta técnica | Persona: «Disponible»/«No disponible» derivado de `get_availability`; revocar el `select` de `assets.status` a `anon` y `authenticated` (y ajustar `supabase/tests/02_seguridad_catalogo.test.mjs`) para que «dañado» no llegue al navegador. Administrador: partir de `disponible`, `mantenimiento` y `baja` (`docs/contexto-proyecto.md:67`) más los que confirme el cliente («dañado»); «reservada» no se guarda, se calcula de las reservas.<br>Una RPC `admin_cambiar_estado_unidad` (`SECURITY DEFINER`, `search_path = ''`, valida `auth.uid()` y el rol en `profiles`, `audit_log`) en un SQL nuevo con el siguiente número libre (el 08 ya lo usa el catálogo completo). Un `check` en `assets` modifica la tabla del profesor: solo tras revisar los valores reales y dejarlo justificado |

## CR-D · Panel del administrador: editar equipos, subir más fotos, cambiar descripciones y agregar productos

| Campo | Detalle |
|---|---|
| Origen | Corrección recibida el 16 dic 2026 (día de la presentación) |
| Estado | Pendiente |
| Por qué no entró | Llegó el día de la presentación y requiere SQL con RLS, RPC y Storage. Además, «Subida de fotos por el administrador (1–3 imágenes)» está en el **no-alcance** de las specs 01 y 02 (decisión E30-02) (ver «Fuera de alcance» en [pendientes.md](pendientes.md)). El catálogo es el esquema del profesor y AGENTS.md pide no rediseñarlo: necesita una spec nueva antes de construirse |
| Esfuerzo | ≈ 3–5 días, más la spec |
| Propuesta técnica | RPC del administrador `admin_crear_producto` y `admin_editar_producto` sobre `products` y `product_images`, que ya existen y ya tienen `is_primary` y `sort_order` (`client/src/api/catalogo.ts` lee hasta `MAX_IMAGENES = 3`): `SECURITY DEFINER`, `search_path = ''`, rol validado en `profiles`, `execute` revocado a `anon`, `audit_log`, sin costos ni series.<br>Fotos al bucket público `catalogo` que ya existe, con políticas de escritura solo para el administrador (rol en `profiles`, nunca `user_metadata`). Lo llama solo `client/src/api/*.ts`, desde una pantalla «Equipos» en `/admin`. La spec decide si se sube el tope de 3 fotos |
