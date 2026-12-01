# Contexto del proyecto — Bodega COCOA 2.0

> Documento de referencia, más largo que `AGENTS.md`. Se lee cuando una tarea lo necesite.
> Si algo de aquí contradice el PRD, `DESIGN.md` o una decisión registrada, **detente y avisa**.
> Última actualización: 30 de noviembre de 2026.

## 1. Producto

**Bodega COCOA 2.0** — plataforma web responsive para reservar equipos audiovisuales y espacios de COCOA (Universidad San Francisco de Quito). Materia: Desarrollo Web 3. Equipo: Juanes Vargas y Ailyn León (confirmar ortografía del segundo nombre antes de entregar).

Lema: **Menos fricción. Más creación.**

- La experiencia del estudiante usa patrones de e-commerce (explorar → buscar → carrito → solicitar), pero **no es una tienda**: no hay precios, pagos ni botón «Comprar».
- Toda reserva requiere **aprobación manual del administrador** y se aprueba o rechaza **completa** (no hay aprobación parcial).
- El administrador gestiona cuentas, solicitudes, inventario, entregas y devoluciones.
- Hito funcional: **2 de diciembre de 2026**. Prioridad: el flujo vertical completo antes que funciones secundarias.

## 2. Idioma y tono

- **Todo en español**: interfaz, microcopy, correos, errores, marca, documentación y mensajes de commit. Tuteo consistente. Sin frases editoriales en inglés.
- Se conservan en su idioma original solo las **marcas y modelos** de los equipos (Sony FX3, Auray DUSM-1…).
- Código del cliente con nombres en español, como en clase. La base de datos usa nombres en inglés (heredados del esquema del profesor) y valores de estado en español sin tildes.
- Nunca muestres errores técnicos crudos al usuario.

## 3. Fuentes y jerarquía de autoridad

Documentos: `docs/prd/prd.md` (PRD v1.1), `docs/prd/revision.md`, `DESIGN.md`, `docs/diseno/brand-board.html`, `README.md`.

Negocio: (1) respuestas confirmadas del cliente → (2) aclaraciones confirmadas del equipo → (3) PRD y revisión → (4) supuestos provisionales etiquetados → (5) propuestas técnicas nuevas, sujetas a aprobación.
Diseño: (1) moodboard y brand board vigente → (2) `DESIGN.md` → (3) reglas de accesibilidad → (4) propuestas nuevas, sin sustituir decisiones en silencio.

`docs/fuentes/` (entrevista y moodboard originales) **no está en el repositorio**: no inventes lo que dijeron.

## 4. Decisiones vigentes (30 nov 2026)

| ID | Decisión | Origen | ¿Requiere ratificación del cliente? |
|---|---|---|---|
| E30-01 | Aprobación **todo o nada** por solicitud. Se revierte E23-03. Si un artículo no puede entregarse, el administrador rechaza con motivo y el estudiante envía otra solicitud. El administrador no modifica el contenido de una solicitud | Equipo; coincide con lo que el cliente dijo según el docente | Sí: confirmar que coincide con lo que dijo |
| E30-02 | El administrador puede subir de **1 a 3** imágenes por recurso. El 3 es capacidad de la interfaz (parámetro `MAX_IMAGENES_RECURSO`), no requisito del cliente | Equipo | Sí. *Diferido: el 2 de diciembre el administrador no sube fotos; se usan las del profesor* |
| E30-03 | Todo en español, incluida la marca | Equipo | No |
| E30-04 | Acceso con **correo institucional**: `@estud.usfq.edu.ec` (estudiantes) y `@usfq.edu.ec` (docentes y personal). Registro → verificación del correo (código de un solo uso de Supabase Auth) → **aprobación del administrador** → cuenta habilitada → puede reservar | Equipo | Sí: sustituye el inicio con Microsoft (D04) |
| E30-05 | Stack: **Supabase (Postgres + Auth + Storage) + React/Vite**, sobre el catálogo entregado por el profesor. Sin servidor propio. *(Pendiente de confirmar con el profesor si se exige además un servidor Express)* | Equipo | No (decisión técnica) |
| E30-06 | «Editora 01–15» son computadoras (estaciones) del **Laboratorio MS-204** | Equipo | Sí. *Diferido: fuera del alcance del 2 de diciembre* |

Provisionales siguen siéndolo (ver PRD §6–§7): retención al enviar, ventana común del carrito, último turno 17:00 / cierre 17:20, vencimiento al inicio, checklist por unidad.
**Desviación a documentar:** el cliente pidió inicio de sesión con Microsoft (D04). La verificación por código enviado al correo institucional es un **sustituto provisional** hasta que TI de USFQ permita registrar la app. Deja el acceso detrás de una interfaz `ProveedorAcceso` en el cliente para poder cambiarlo (Supabase Auth admite otros proveedores; evalúa el de Microsoft cuando TI lo autorice).

## 5. Stack y base de datos

- **client/**: React + Vite + TypeScript, `react-router-dom`, `@supabase/supabase-js`, CSS con tokens. Sin Tailwind ni kits de UI. Fuentes autoalojadas (`@fontsource`).
- **Base de datos:** Supabase (Postgres, Auth, Storage). Sin servidor propio. La seguridad y las reglas viven en la base: RLS, restricciones y funciones RPC.
- **Catálogo:** lo entregó el profesor (Semana 16) en `catalogo_demo.sql` (30 productos). Tablas: `categories`, `products`, `assets` (unidades con serie), `stock_items` (lotes por cantidad), `product_images`, `kits`, `kit_items`; vistas `v_catalogo` y `v_kits`. **No se reimporta ni se rediseña.** Ese archivo contiene costos y series del cliente: va en `data-private/` (ignorado por git), nunca en el repositorio.
- **Tablas propias** (scripts en `supabase/sql/`, en orden): `02_seguridad_catalogo`, `03_cuentas`, `04_reservas`.
- Pruebas: Vitest + Testing Library en el cliente; pruebas de SQL con PGlite (Postgres en Node, sin Docker) en `supabase/tests/`; prueba de concurrencia contra el proyecto real con la clave pública y cuentas de prueba.
- PGlite **no es Supabase**: no tiene Auth, Storage ni concurrencia real. Lo que solo se puede comprobar en el proyecto real se dice en el reporte.

```
client/   supabase/{sql,tests}   scripts/   docs/{prd,diseno,specs}   data-private/ (ignorado por git)
```

**Convenciones de BD:** nombres de tablas y columnas en inglés (heredados del profesor), valores de estado en español sin tildes, `timestamptz` en UTC, rangos `tstzrange` con límites `[)`. Cada tabla nueva lleva `ENABLE ROW LEVEL SECURITY` y `GRANT` explícitos.

## 6. Dominio y estados (textos de UI exactos)

- **Solicitud:** `pendiente` «Pendiente de aprobación» → `aprobada` «Aprobada» → `en_prestamo` «En préstamo» → `devuelta` «Devuelta». Terminales alternos: `rechazada`, `cancelada`, `vencida`. «Devolución atrasada» es un **indicador calculado**, no un estado, y no libera inventario.
- **Vencida** = solicitud aún pendiente al llegar su hora de inicio. No es lo mismo que una devolución atrasada.
- **Unidad con serie (`assets.status`):** `disponible`, `mantenimiento`, `baja`. La **ocupación** por fechas se calcula desde las reservas y **nunca** se guarda en `status`. Solo `disponible` se puede reservar.
- **Lote por cantidad (`stock_items.quantity`):** sin serie; se reserva por cantidad.
- **Producto (`products`):** es el modelo que ve el usuario. Puede tener unidades con serie o lotes por cantidad (en el demo, nunca ambos; en la base completa hay 7 casos con doble registro por aclarar con el cliente).
- **Kit (`kits` + `kit_items`):** reservar un kit reserva sus componentes (producto × cantidad); `kit_items.asset_id` es nulo en el demo, así que se asignan unidades libres cualquiera. `kits.available_count` es histórico y **no** se usa para disponibilidad.
- **Disponibilidad en UI:** «Disponible», «No disponible», «Reservado», «En préstamo», «En mantenimiento». Sin fechas elegidas, no afirmes disponibilidad: muestra «N unidades».
- **Cuenta:** `sin_verificar` → `pendiente` → `habilitado` | `rechazado` | `deshabilitado`. Autenticarse **no** equivale a poder reservar.
- **Carrito:** una ventana común de inicio y fin para todos los artículos; vive como máximo 1 hora; se vacía al enviar. El carrito **no reserva** inventario.
- **Entrega:** checklist por unidad (entregada / faltante). Fuera del alcance del 2 de diciembre.
- **Espacios y estaciones** (Laboratorio MS-204 y Editoras 01–15): fuera del alcance del 2 de diciembre. El profesor pregunta al cliente si las salas entran al catálogo.
- **Zona horaria:** guarda en UTC; muestra en `America/Guayaquil` (UTC−5, sin horario de verano); formato de 24 horas.

## 7. Seguridad y datos (no negociable)

1. Toda autorización se valida **en la base** (RLS y funciones); ocultar botones no cuenta.
2. El esquema del profesor deja **lectura pública** en todas las tablas, incluida `assets` con `cost_price`, `serial_number`, `purchased_on` y `notes`. Se corrige en `02_seguridad_catalogo.sql`: `anon` y `authenticated` solo leen `assets(id, product_id, status)`. Comprobado en PGlite que las vistas `v_catalogo` y `v_kits` siguen funcionando.
3. Con el valor nuevo de Supabase (tablas sin exposición automática), el SQL del profesor solo concede `SELECT` a las vistas y el catálogo falla con «permission denied»: por eso los `GRANT` son explícitos. Comprobado en PGlite, no en un proyecto real.
4. Concurrencia: unidades con serie → restricción `EXCLUDE USING gist (asset_id WITH =, during WITH &&) WHERE (active)`; lotes por cantidad → bloqueo de fila (`FOR UPDATE`) y suma de reservas solapadas ≤ cantidad. Reserva atómica: todo o nada.
5. Aprobar exige verificación atómica: solicitud `pendiente`, `inicio > ahora` y unidades aún retenidas.
6. Acceso **sin contraseñas** para usuarios reales: código de un solo uso de Supabase Auth al correo institucional (6 dígitos, 10 min). Dominio validado con el hook *Before User Created*; la aprobación del administrador es una segunda barrera (`profiles.status`). Respuestas que no revelen si un correo existe.
7. El correo por defecto de Supabase solo envía a miembros del equipo del proyecto y tiene un límite muy bajo. Para estudiantes hace falta SMTP propio. Plan B para la demostración: cuentas de prueba con contraseña, etiquetadas como demostración.
8. Nadie cambia su propio `status` ni `user_type`. `user_metadata` no sirve para permisos.
9. Secretos solo en variables de entorno; `.env*`, `data-private/` y reportes no se commitean. En el cliente solo la clave pública. Nunca compartas credenciales con el agente.
10. Auditoría de acciones sensibles en `audit_log`, escrita desde funciones.
11. Datos personales mínimos: nombre, correo, tipo de usuario y carrera.
12. Los proyectos gratuitos de Supabase se pausan tras una semana de poca actividad y tienen 500 MB: entra al panel antes de cada demostración.

## 8. Diseño y accesibilidad

- Identidad: **Editorial Creative Commerce + Liquid Glass**, en español. Blanco domina; rojo `#D81C22` solo como acento; carbón `#1E1E1E`; negro `#000000`.
- Tipografías: Archivo Black (titulares), University Roman (acentos; hasta tener licencia, **Cormorant Garamond**), Inter (interfaz, formularios, tablas, datos). Archivo Black nunca en párrafos.
- Usa solo variables de `tokens.css`; no dispersar hexadecimales.
- Contraste ≥ 4.5:1 en texto, ≥ 3:1 en bordes de controles; objetivos táctiles ≥ 44 px; texto informativo ≥ 14 px; foco visible; estados con texto + icono, nunca solo color; `prefers-reduced-motion`.
- **Liquid Glass:** solo navbar, navegación móvil, buscador/filtros flotantes y avisos; modales y tablas opacos. Sobre vidrio claro solo texto carbón o negro (alfa ≥ 0.68); nada de texto muted ni rojo sobre vidrio. Fallback opaco sin `backdrop-filter`, con `prefers-reduced-transparency` y con `prefers-contrast: more`. Detalle en `DESIGN.md`.
- Fotografía: nunca sustituyas en silencio fotos de inventario real por imágenes de otros modelos. Si falta la imagen, usa un **placeholder explícito** («Fotografía pendiente»).
- Estados obligatorios en cada pantalla: cargando, vacío, error recuperable, error de validación, éxito.

## 10. Estado

Avance 3 (2 de diciembre): prototipo funcional sobre el catálogo demo. Alcance en `docs/specs/01-recorrido-2-dic.md`. Orden: preparar repositorio → SQL de seguridad y cuentas → SQL de reservas → cimientos del cliente → catálogo → acceso → carrito y solicitud → panel del administrador → despliegue en Render (Static Site) → ensayo.
