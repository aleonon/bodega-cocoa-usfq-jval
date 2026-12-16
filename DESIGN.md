# DESIGN.md — Bodega COCOA

> **Sistema de diseño del frontend · Desarrollo Web 3 · USFQ**  
> **Versión:** 1.0 · 22 de noviembre de 2026  
> **Equipo:** Juanes Vargas y Ailyn León  
> **Fuente visual:** [`docs/diseno/brand-board.html`](docs/diseno/brand-board.html), versión 2.0 del brand board, basada en el moodboard del equipo.  
> **Fuente funcional:** [`docs/prd/prd.md`](docs/prd/prd.md).  
> **Estado:** guía de diseño para el MVP; decisiones técnicas visuales sujetas a validación con el equipo.

**Lee este archivo antes de crear o modificar cualquier pantalla.** El PRD define qué hace el producto y sus reglas; este archivo define cómo se presenta y se comporta visualmente. Si una especificación funcional contradice este documento, prevalece el PRD: corregir el diseño y actualizar ambos documentos en el mismo cambio. **No inventar una regla de negocio para justificar una decisión visual.**

## 1. Concepto

**Less friction. More creation.** Bodega COCOA es una plataforma de reserva de equipos y espacios audiovisuales que combina el carácter de una publicación editorial con la claridad de un catálogo digital y la precisión de una herramienta de operaciones.

**Tres palabras clave:** editorial · preciso · elegante.

**Dirección:** *Editorial Creative Commerce*, con tipografía contundente, una serif editorial más expresiva, gran presencia del producto y navegación ligera. **Liquid Glass** es un tratamiento selectivo de superficies flotantes, **no** un efecto aplicado a toda la interfaz.

**Usuarios y contexto:**

| Perfil | Contexto | Prioridad de interfaz |
| --- | --- | --- |
| Estudiante COCOA | Busca y reserva desde móvil o computadora, a menudo entre clases | Identificar recursos, consultar fechas y completar una solicitud sin confusión |
| Profesor COCOA | Consulta y solicita recursos para actividades académicas | Acceso claro, reserva rápida y seguimiento del estado |
| Administrador de bodega | Trabaja principalmente con listas, fechas, solicitudes, entregas y devoluciones | Tablas legibles, acciones verificables, alertas y control del inventario |

### Principios

1. **Editorial fuera, preciso dentro:** los grandes titulares se concentran en páginas de entrada y secciones narrativas; formularios, calendarios y panel de administración priorizan claridad.
2. **Una acción principal evidente por contexto:** el botón primario indica el siguiente paso; la solicitud *enviada* no se presenta nunca como *aprobada*.
3. **Producto protagonista:** imágenes reales y consistentes de cámaras, lentes, audio y espacios. No usar fotografías de equipos distintos como si fueran el inventario real.
4. **El estado siempre es explícito:** texto + señal visual; diferenciar el estado de la reserva, el estado físico del equipo y su ocupación temporal.
5. **Glass con propósito:** reservar transparencias y desenfoques para navegación, filtros o paneles elevados, y proporcionar un fallback opaco.
6. **Privacidad visible en el flujo:** un estudiante solo ve su propio historial; las operaciones administrativas se muestran únicamente a roles autorizados. Los permisos se verifican en servidor (PRD §4.5).
7. **Responsive de verdad:** no encoger el diseño de escritorio sin rediseñar jerarquías y controles para móvil.

## 2. Color

La identidad central tiene **cuatro colores**. Los colores de estados son exclusivamente semánticos: no agregan nuevos acentos decorativos a la marca.

| Token | HEX | Nombre | Uso |
| --- | --- | --- | --- |
| `--color-black` | `#000000` | Black | Titulares display, recursos de alto contraste |
| `--color-red` | `#D81C22` | COCOA Red | Acentos editoriales, detalles de marca y CTA ocasionales |
| `--color-coal` | `#1E1E1E` | Coal | Texto principal, botones principales, estado activo |
| `--color-white` | `#FFFFFF` | White | Fondo principal y superficies |
| `--color-paper` | `#F5F5F5` | Paper (gris 50, v3) | Secciones suaves. El fondo de página es siempre `--color-white` |
| `--color-soft` | `#F5F5F5` | Soft (gris 50, v3) | Fondo de las fotos de producto |
| `--color-line` | `#E5E5E5` | Line (gris 200, v3) | Divisores de 1 px en lugar de cajas |
| `--color-line-strong` | `#C4C4C4` | Line strong | Delimitadores de mayor presencia; verificar contraste en campos |
| `--color-muted` | `#6B6B6B` | Muted (gris 500, v3) | Texto secundario: 5.3:1 sobre blanco, 4.9:1 sobre gris 50 |
| `--color-gray-700` | `#3A3A3A` | Gris 700 | Texto secundario con más peso |

**Ronda 2 (v3, 15 dic 2026):** sin beige ni tonos cálidos de papel; neutros fríos. El rojo tiene presencia con criterio (≈ 10–15 % de lo visible): acción principal de cada pantalla (píldora roja, **un solo acento por pantalla**), subrayado de 3 px de la pestaña activa y de la navegación, línea de 2 px bajo los títulos de página, contador del carrito, hover y foco de enlaces, banda roja de la portada. Nunca como fondo general ni como texto sobre fotos. Texto sobre foto: solo blanco, sobre una capa negra sólida del 60–62 % (peor caso medido ≥ 5.7:1).

**Peso cromático orientativo del brand board:** 70 % blanco, 15 % negro, 10 % carbón, 5 % rojo. Es una guía de composición, no una métrica obligatoria de píxeles.

### Contraste

- Negro/blanco: **21:1**; carbón/blanco: **aprox. 16.7:1**; rojo/blanco: **aprox. 5.1:1**. Son combinaciones aptas para texto normal.
- **No** usar negro ni carbón como texto sobre rojo; tampoco texto rojo pequeño sobre superficies con transparencia variable.
- El texto sobre vidrio debe conservar **≥ 4.5:1** después de componer la transparencia con lo que hay detrás. Si no se garantiza, usar fondo opaco.
- No usar gris de bajo contraste como texto informativo. El borde decorativo no sustituye el contorno visible de un campo o su foco.

### Colores funcionales

| Estado semántico | Texto | Fondo | Aplicación |
| --- | --- | --- | --- |
| Éxito / aprobado / devuelto | `#23653C` | `#E7F2EA` | Confirmaciones positivas |
| Informativo / en préstamo | `#244C90` | `#E8EEF8` | Estado en curso, información |
| Advertencia / pendiente | `#8A5A00` | `#FFF2D7` | Solicitudes pendientes, precaución |
| Error / rechazo / daño | `#A6282C` | `#FBEAEB` | Errores, rechazado, daño, extravío, atraso |
| Neutro / mantenimiento / cancelación | `#4C4C4C` | `#EFEFEF` | Estados no activos o neutros |

Los estados funcionales deben contrastarse contra su fondo **en el navegador** antes de usarse. Algunos pares podrían necesitar un tono más oscuro en texto si no alcanzan 4.5:1: priorizar accesibilidad por encima del código de color ilustrativo del board. **No reutilizar un color sin texto de estado.**

## 3. Tipografía

La selección viene del moodboard: **Archivo Black** para titulares, **University Roman** para acentos editoriales e **Inter** para lectura e interacción. University Roman no tiene licencia web en el proyecto: desde la dirección de arte v2 (15 dic 2026) la sustituye **Instrument Serif Italic 400** (OFL), que reemplaza a Cormorant Garamond. Se usa **como máximo en una palabra por titular**; nunca en frases enteras, bajadas, párrafos, botones ni formularios.

| Token | Familia / peso | Uso |
| --- | --- | --- |
| `--font-display` | Archivo Black 400 | Titulares y composiciones de alto impacto |
| `--font-editorial` | Instrument Serif Italic 400, Georgia | Una sola palabra de acento dentro de un titular |
| `--font-body` | Inter 400/500/600 | 400 cuerpo · 500 interfaz y navegación · 600 botones, énfasis, etiquetas y títulos de sección |

### Escala (v3, ronda 2)

Todos los tamaños son tokens en `tokens.css` (`clamp()` entre 390 y 1280 px).

| Uso | Móvil | Escritorio | Token | Estilo |
| --- | ---: | ---: | --- | --- |
| Titular de portada (lockup) | 42 px | 66 px | `--text-hero` | «Bodega» en Instrument Serif Italic encima de «COCOA» en Archivo Black blanco sobre un bloque rojo sólido; interlineado 0.9, pegados y alineados a la izquierda |
| Frase de la banda roja | 28 px | 44 px | `--text-phrase` | Instrument Serif Italic, blanca sobre rojo sólido |
| Título de página | 28 px | 40 px | `--text-title` | Archivo Black 400, mayúsculas, línea roja de 2 px debajo |
| Título de sección | 22 px | 28 px | `--text-section` | **Inter 600** en todos los tamaños |
| Subtítulo | 17 px | 20 px | `--text-subtitle` | Inter |
| Nombre de equipo en tarjeta | 17 px | 17 px | `--text-card-name` | Inter 600, interlineado 1.3 |
| Cuerpo | 16 px | 16 px | `--text-base` | Inter 400, interlineado 1.55 |
| Botón | 15 px | 15 px | `--text-button` | Inter 600 |
| Secundario | 14 px | 14 px | `--text-sm` | Inter 400/500 |
| Etiqueta | 12 px | 12 px | `--text-label` | Inter 600, mayúsculas, tracking +0.08em |

- **Archivo Black** solo en titulares de 28 px o más, siempre con peso 400 (sin negrita sintética: `font-synthesis: none`).
- **Excepción wordmark / logotipo:** «Bodega COCOA.» en la navegación y el pie va en Archivo Black a 20 px (`--text-wordmark`).
- **Instrument Serif Italic:** como máximo una palabra por titular, de 28 px o más; en rojo sobre fondo claro, en blanco sobre foto. Única frase entera aprobada: la de la banda roja de la portada.
- Fechas y horas con números tabulares. Las etiquetas de 12 px son solo rótulos breves en mayúsculas; los textos informativos, estados y ayudas siguen en 14 px o más.

Fuentes autoalojadas, solo subconjunto latino (incluye ñ y tildes). No condensar ni estirar horizontalmente Archivo Black. Texto de lectura alineado a la izquierda.

## 4. Espaciado, forma y retícula

| Token | Valor | Uso sugerido |
| --- | --- | --- |
| `--space-1` | 4 px | Separaciones mínimas |
| `--space-2` | 8 px | Icono y texto; detalle cercano |
| `--space-3` | 12 px | Elementos compactos |
| `--space-4` | 16 px | Campos, tarjetas y separación estándar |
| `--space-5` | 24 px | Padding de tarjetas y bloques |
| `--space-6` | 32 px | Separación entre grupos |
| `--space-7` | 48 px | Márgenes / secciones |
| `--space-8` | 64 px | Composición editorial |
| `--space-9` | 88 px | Respiro vertical en escritorio |

| Token | Valor | Uso |
| --- | --- | --- |
| `--radius-control` | 12 px | Campos de formulario y avisos |
| `--radius-button` | 999 px | Botones: píldora (v3) |
| `--radius-card` | 20 px | Tarjetas y fotos: sin sombra; al pasar el cursor o con foco, sombra roja suave `--shadow-card-hover` (rojo al 16 %, 0 12 px 32 px, 200 ms, sin movimiento) |
| `--radius-panel` | 28 px | Bandas de carbón (búsqueda, disponibilidad) y franja del catálogo |
| `--radius-product` | 20 px | Fotografía de producto sobre gris 50 |
| `--radius-pill` | 999 px | Cápsula de navegación, botones, chips, contador del carrito e insignias de estado |
| `--shadow-panel` | `0 16px 40px rgba(0,0,0,.07)` | Superficies elevadas grandes |
| `--shadow-soft` | `0 10px 28px rgba(0,0,0,.05)` | Elevación discreta |

**Retícula recomendada (propuesta del equipo):** escritorio de 12 columnas; tablet de 8; móvil de 4. Contenedor máximo cercano a 1320 px, con márgenes fluidos y amplios. La portada puede usar asimetría editorial, pero la tabla, el carrito, el calendario y el checkout deben usar retículas predecibles.

**Fotos de producto:** sobre gris 50 con `mix-blend-mode: multiply` (el fondo blanco se integra). **Fondos fotográficos:** decorativos, solo CSS; texto encima solo blanco y sobre capa negra sólida (60–62 %). Entrar lleva `entrar.jpg` en un panel (escritorio) o franja de 180 px (móvil).

**Dirección de arte v3 (ronda 2):** botones y chips en píldora; campos con radio de 12 px; tarjetas de 20 px. Líneas de 1 px en gris 200 y espacio negativo en lugar de encerrar todo en cajas. Foco: anillo doble de 3 px (blanco por dentro, negro por fuera).

**Regla:** no envolver todo en tarjetas, no abusar de sombras, no ocupar espacios en blanco por decoración. Preferir superficies planas con separadores nítidos cuando sea suficiente.

## 5. Tokens CSS listos para `tokens.css`

Crear `client/src/styles/tokens.css` (o ubicación equivalente según el stack) e importarlo una sola vez. **Usar variables, no hexadecimales dispersos en componentes.** Este bloque es el punto de partida del frontend; el HTML v2 contiene los valores visuales de referencia.

```css
:root {
  /* Identidad */
  --color-black: #000000;
  --color-red: #D81C22;
  --color-coal: #1E1E1E;
  --color-white: #FFFFFF;
  --color-paper: #F5F5F5;
  --color-soft: #F5F5F5;
  --color-line: #E5E5E5;
  --color-line-strong: #C4C4C4;
  --color-muted: #6B6B6B;

  /* Semántica: no usar como acentos decorativos */
  --color-success: #23653C;
  --color-success-bg: #E7F2EA;
  --color-info: #244C90;
  --color-info-bg: #E8EEF8;
  --color-warning: #8A5A00;
  --color-warning-bg: #FFF2D7;
  --color-error: #A6282C;
  --color-error-bg: #FBEAEB;
  --color-neutral: #4C4C4C;
  --color-neutral-bg: #EFEFEF;

  /* Tipografía. University Roman sin licencia web: la sustituye Instrument Serif. */
  --font-display: "Archivo Black", Impact, sans-serif;
  --font-editorial: "Instrument Serif", Georgia, serif;
  --font-body: "Inter", Arial, sans-serif;

  /* Espaciado */
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 24px;
  --space-6: 32px;
  --space-7: 48px;
  --space-8: 64px;
  --space-9: 88px;

  /* Forma y elevación */
  --radius-control: 12px;
  --radius-card: 20px;
  --radius-panel: 28px;
  --radius-product: 20px;
  --radius-pill: 999px;
  --shadow-panel: 0 16px 40px rgba(0, 0, 0, .07);
  --shadow-soft: 0 10px 28px rgba(0, 0, 0, .05);

  /* Liquid Glass selectivo */
  --glass-surface: rgba(255, 255, 255, .8);
  --glass-border: rgba(255, 255, 255, .92);
  --glass-blur: 18px;
  --glass-shadow: 0 10px 34px rgba(0, 0, 0, .08);

  /* Interacción */
  --focus-ring: #000000;
  --control-min-height: 44px;
  --motion-fast: 180ms;
  --motion-standard: 240ms;
}
```

### Patrón Liquid Glass

```css
.glass-surface {
  background: var(--glass-surface);
  border: 1px solid var(--glass-border);
  border-radius: var(--radius-pill);
  box-shadow: var(--glass-shadow);
  -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(130%);
  backdrop-filter: blur(var(--glass-blur)) saturate(130%);
}

@supports not ((backdrop-filter: blur(1px)) or
               (-webkit-backdrop-filter: blur(1px))) {
  .glass-surface {
    background: var(--color-white);
    border-color: var(--color-line);
  }
}

@media (prefers-reduced-transparency: reduce) {
  .glass-surface {
    background: var(--color-white);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    scroll-behavior: auto !important;
    transition-duration: .01ms !important;
    animation-duration: .01ms !important;
  }
}
```

No usar glass encima de fondos que cambien la legibilidad del texto ni en tablas extensas. La transparencia **no** justifica ocultar los bordes ni los estados de foco. No multiplicar zonas de blur por toda la página, especialmente en móvil.

## 6. Componentes y reglas de interacción

| Componente | Forma y tipografía | Contenido / comportamiento obligatorio |
| --- | --- | --- |
| **Navbar** | Cápsula flotante fija en liquid glass (radio completo, blur y saturación, brillo de borde, sombra suave, alternativa opaca); Inter 500 de 14 px; activo con subrayado rojo de 3 px; hover y foco con texto rojo sobre píldora blanca opaca (5.1:1) | Logo, catálogo, espacios, mis reservas, perfil; enlaces claros; en móvil priorizar acciones principales |
| **Navegación móvil** | Cápsula flotante o barra inferior compacta | Etiquetas comprensibles e iconos; estado activo; no superponer al botón de checkout ni contenido importante |
| **Botón primario** | Negro `#000000` con texto blanco, píldora de 44–48 px, Inter 600 de 15 px; al pasar el cursor, rojo | Una acción principal; nombre accionable («Enviar solicitud»), nunca «Reserva confirmada» antes de aprobación |
| **Botón secundario** | Transparente, borde negro de 1,5 px, píldora | Acciones auxiliares o retorno |
| **Botón acento** | Rojo `#D81C22`, texto blanco, píldora | **Un solo acento por pantalla**: su acción principal |
| **Botón terciario** | Enlace subrayado; subrayado rojo al pasar el cursor | Acciones menores: quitar, reenviar, cambiar |
| **Acción destructiva** | Sin relleno rojo: borde oscuro, icono y texto explícito | Rechazar, Bloquear: el rojo de marca no debe confundirse con error |
| **Campo / formulario** | Inter 16 px, etiqueta persistente, borde visible | Ayuda breve, errores debajo del campo, validación sin borrar los datos ingresados |
| **Buscador** | Banda de carbón con radio grande, etiqueta blanca y campo blanco; **no es fija** (RC2-06) | Buscar por nombre / categoría / tipo; permitir vaciar y recuperar resultados |
| **Filtros y calendario** | Chips en píldora (seleccionado: negro con ✓). En el catálogo, la disponibilidad es un `<details>` nativo **cerrado por defecto** (RC2-07) en una banda de carbón con chevron CSS; se abre si la URL ya trae fechas. «Consultar» en rojo solo ahí; en el Carrito, el selector queda secundario | Mostrar seleccionado, no disponible y habilitado con texto y diferencia visual; horario 24 h y bloques previstos de 30 min |
| **Tarjeta de equipo** | Superficie clara; imagen amplia, radio de producto, Inter | Foto verificable, nombre, tipo, datos pertinentes, disponibilidad para fechas elegidas y acción «Ver equipo» |
| **Tarjeta de espacio** | Fotografía que muestre el espacio real | Nombre, capacidad/detalles configurados, fechas disponibles y si se reserva completo o por estación |
| **Detalle de recurso** | Retícula imagen/información, móvil apilado | Hasta tres imágenes, descripción y datos del PRD, selector de fechas, CTA para añadir al carrito |
| **Carrito** | Lista clara de ítems y resumen separado | Fechas, cantidades, recursos y vencimiento de 1 h; posibilidad de retirar artículos; mensaje antes de perder contenido |
| **Checkout** | Formulario de baja fricción | Resumen, motivo académico, aceptación de políticas, «Enviar solicitud»; confirmar explícitamente «Pendiente de aprobación» |
| **Mis reservas** | Lista/tarjetas por fecha + estados | Próximas, anteriores, comprobante e información de retiro, cancelación cuando proceda |
| **Dashboard** | Sobrio, sin hero publicitario | Pendientes, retiros, devoluciones e incidencias; filtros; acciones administrativas con confirmación |
| **Tabla administrativa** | Filas legibles y acciones claras | Orden por prioridad operativa; columnas adaptadas a móvil sin ocultar datos críticos |
| **Checklist de entrega** | Lista por unidad, con casillas y resumen | Cada ítem efectivamente entregado, responsable, momento; permitir registrar faltantes y discrepancias según PRD |
| **Checklist de devolución** | Lista y estado por unidad | Entregado/devuelto, daños, faltantes y registro del administrador; no declarar libre un artículo sin verificación |
| **Modal / drawer** | Preferir superficie opaca; glass solo en borde/panel no crítico | Título, contexto, botones inequívocos, cierre por teclado, foco contenido y restaurado |
| **Toast / aviso** | Superficie con texto e icono | Informar resultado y siguiente acción; no ser único canal de errores críticos |

### Estados del componente (obligatorios)

| Estado UI | Ejemplo de texto | Comportamiento |
| --- | --- | --- |
| Cargando | «Consultando disponibilidad…» | Mostrar progreso legible; no disparar la misma operación repetidamente |
| Vacío | «Todavía no tienes reservas próximas.» | Mostrar siguiente acción: «Explorar catálogo» |
| Error recuperable | «No pudimos cargar los horarios. Inténtalo de nuevo.» | Explicar la situación y ofrecer reintento |
| Error de validación | «Selecciona una fecha de devolución válida.» | Mostrar junto al campo pertinente, con foco accesible |
| Éxito de solicitud | «Solicitud enviada. Está pendiente de aprobación.» | Mostrar comprobante/identificador y enlace a Mis reservas |
| Éxito administrativo | «Reserva aprobada. Se notificará al solicitante.» | Actualizar estado y auditoría; no afirmar envío de correo antes de confirmarlo |
| Sin disponibilidad | «Este equipo no está disponible para esas fechas.» | Ofrecer otra fecha o recurso, sin mentir sobre unidades |

### Cambios de estado de una reserva

No crear estados nuevos porque hagan falta colores bonitos. Según PRD §4.4, los rótulos son:

| Estado de reserva | Rótulo en pantalla | Tratamiento semántico |
| --- | --- | --- |
| `pendiente` | **Pendiente de aprobación** | Advertencia |
| `aprobada` | **Aprobada** | Éxito |
| `en_prestamo` | **En préstamo** | Información |
| `devuelta` | **Devuelta** | Éxito |
| `rechazada` | **Rechazada** | Error |
| `cancelada` | **Cancelada** | Neutro |
| Indicador calculado | **Devolución atrasada** | Error / alerta, sin convertirlo automáticamente en un estado terminal |

Flujo principal: `pendiente → aprobada → en_prestamo → devuelta`. `rechazada` y `cancelada` interrumpen el flujo. **Las transiciones exactas son propuesta del PRD y aún requieren validación**; no permitir acciones irreversibles desde la interfaz sin comprobar permisos y reglas.

### Estados de inventario y disponibilidad

La existencia de una reserva **no cambia automáticamente la condición física** de una unidad. Representar la condición y la ocupación por fecha como dimensiones separadas.

| Contexto | Rótulo | Cómo mostrarlo |
| --- | --- | --- |
| Disponible para las fechas elegidas | **Disponible** | Positivo; con fechas si corresponde |
| No elegible o ocupado en las fechas | **No disponible** | Neutro con explicación breve |
| Ocupado por reserva aprobada | **Reservado** | Advertencia; indicar período |
| Ya retirado | **En préstamo** | Informativo; seguimiento administrativo |
| Condición física | **En mantenimiento** | Neutro, no elegible |
| Condición física | **Dañado** | Error, no elegible |
| Condición física | **Extraviado** | Error, no elegible |

La vista del estudiante puede resumir la disponibilidad sin revelar información de otros usuarios. El administrador puede consultar el estado y las incidencias. **Los nombres exactos del modelo persistido se decidirán en el avance 3; no confundirlos con etiquetas de UI.**

## 7. Datos y microcopy

| Dato | Formato en pantalla | Ejemplo |
| --- | --- | --- |
| Fecha corta | Día de la semana + día + mes, en español | `mar 24 nov` |
| Fecha completa | Día, mes y año | `24 de noviembre de 2026` |
| Hora | 24 horas, zona Ecuador | `08:30`, `16:30` |
| Rango | Inicio–fin, con separador claro | `08:30–10:00` |
| Retiro y devolución | Etiquetas distintas | `Retiro: mar 24 nov · 10:00` / `Devolución: jue 26 nov · 16:30` |
| Unidades | Número + sustantivo | `2 unidades disponibles` |
| Recurso individual | Nombre + código si existe | `Cámara Sony FX3 · Unidad 02` |
| Reserva | Identificador consistente | `#BC-1042` (ilustrativo) |
| Carrito | Tiempo visible cuando corresponda | `Tu carrito vence en 12 min` |
| Recordatorios | Indicar el evento exacto | `Retira tu equipo a las 10:00` / `Devuelve tu equipo a las 16:30` |

**Horarios importantes del PRD:** el cliente anotó atención entre **08:30 y 17:20** y franjas de **30 minutos**. **No** mostrar un último turno ficticio mientras no se confirme cómo se resuelve la incompatibilidad entre ambos valores. Las reservas requieren aprobación humana. Los correos de recordatorio están previstos para **30 min antes de retirar** y **30 min antes de devolver**, solo si la reserva sigue aprobada/vigente.

**Datos simulados:** todos los ejemplos de producto, stock, precio, foto y número de reserva del brand board son ilustrativos. No convertirlos en datos del catálogo real. Como es un préstamo, **no mostrar precios de venta ni botones «Comprar»**.

## 8. Tono de voz

Español claro, directo y humano; tuteo consistente; frases cortas y útiles. La identidad puede incorporar frases editoriales en inglés en espacios de marca, pero las acciones de reserva, los errores y las políticas se entienden sin saber inglés.

| Así sí | Así no |
| --- | --- |
| «Tu solicitud está pendiente. COCOA la revisará y te avisará por correo.» | «¡Reserva confirmada!» antes de aprobación |
| «Este equipo no está disponible para esas fechas. Prueba con otro horario.» | «Error 409: stock conflict» |
| «Tu reserva fue aprobada. Revisa la hora de retiro.» | «Su requerimiento ha sido procesado exitosamente.» |
| «Devuelve tus equipos a las 16:30. Te enviaremos un aviso 30 minutos antes.» | «Tienes que venir a dejar tus cosas ASAP.» |
| «Falta verificar 1 equipo de tu checklist.» | «No se puede finalizar.» |

**No:** tecnicismos para usuarios, metáforas que oculten acciones, tono infantil, humor en errores, mensajes que confundan *solicitud* con *reserva aprobada*.

## 9. Accesibilidad, responsive y rendimiento

- Textos informativos en producto con **contraste ≥ 4.5:1**; verificar sobre el fondo efectivo, especialmente con Liquid Glass.
- Objetivos táctiles de al menos **44 × 44 px**, con excepciones justificadas y espacio suficiente.
- Campos con `<label>` real; iconos de solo imagen con nombre accesible. No usar placeholder como sustituto de etiqueta.
- Estados con texto + forma/icono; nunca solo color.
- Foco visible; elementos semánticos reales (`button`, `a`, `input`, `table`); orden de tabulación coherente.
- Menús, diálogos, selector de fechas y tabs accesibles por teclado y lectores de pantalla.
- Respetar `prefers-reduced-motion` y ofrecer alternativa opaca cuando la transparencia afecte la lectura.
- En móvil, prioridad al buscador, categorías, fechas, carrito y reservas; la barra flotante no puede bloquear contenido o teclado.
- Imágenes del catálogo con `alt` descriptivo, carga diferida cuando no sean críticas y dimensiones estables para evitar saltos.
- Limitar desenfoques grandes, efectos simultáneos y animaciones decorativas. La interacción debe seguir siendo rápida en equipos modestos.
- En contexto administrativo, nunca ocultar acciones críticas solo por `hover`.

## 10. No hacemos

1. No copiamos literalmente Arts Gallery, Books ni Zerouge: son referencias de ritmo, composición y tratamiento visual.
2. No usamos gradientes tecnológicos morados/azules, neones, emojis como iconos, sombras pesadas ni paneles glass en toda la página.
3. No usamos Archivo Black para párrafos, fichas técnicas, tablas ni formularios.
4. No sacrificamos legibilidad para hacer el diseño “más editorial”.
5. No mostramos una solicitud pendiente como confirmada.
6. No presentamos datos ficticios como inventario real ni fotografías que no corresponden al recurso.
7. No implementamos pagos, calificación algorítmica, multas automáticas o renovaciones sin respaldo en el PRD.
8. No inferimos roles o permisos solo desde botones escondidos: la seguridad se aplica en backend y base de datos.
9. No añadimos pantallas o estados no previstos sin actualizar el PRD, el brand board y este archivo.
10. No usamos la fuente University Roman sin licencia web válida.

## 11. Control de coherencia antes de implementar

- [ ] El PRD, el brand board y `DESIGN.md` usan los mismos términos para solicitudes y estados.
- [ ] Ninguna maqueta afirma que una solicitud se aprueba automáticamente.
- [ ] La disponibilidad depende de fechas y de condición operativa, no solo de una etiqueta estática.
- [ ] Todo texto de estado conserva contraste y tamaño apropiados en producción.
- [ ] La fuente editorial implementada corresponde a una licencia válida; hasta entonces se usa la alternativa identificada.
- [ ] El tratamiento Liquid Glass sigue siendo selectivo y tiene fallback opaco.
- [ ] Se conserva el checklist administrativo de entrega y devolución.
- [ ] Los dos recordatorios de 30 min están diferenciados por evento.
- [ ] Los ejemplos del brand board permanecen marcados como ilustrativos.
- [ ] Los supuestos del PRD no se implementan como hechos confirmados sin decisión del equipo.

---

**Uso y mantenimiento:** este archivo vive en la raíz del repositorio como contrato visual para el equipo y el agente de desarrollo. Los tokens pertenecen a `tokens.css`, los componentes respetan sus reglas y toda modificación visible debe mantenerse sincronizada con `docs/diseno/brand-board.html`.
