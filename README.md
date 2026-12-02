# Bodega COCOA — Plataforma de reservas

Proyecto final de **Desarrollo Web 3** · Universidad San Francisco de Quito.

**Cliente:** Bodega COCOA, USFQ

## Integrantes

- Juanes Vargas
- Ailyn León

Plataforma web adaptable a computadoras y móviles para que estudiantes y profesores autorizados de COCOA exploren el catálogo de equipos audiovisuales y espacios, soliciten varios artículos en una sola reserva y sigan su estado; y para que el personal de la bodega apruebe solicitudes, controle el inventario y registre entregas y devoluciones. No es una tienda: no hay precios ni pagos, y toda reserva la aprueba el administrador, completa.

> *Menos fricción. Más creación.*

## Stack

- **Cliente:** React + Vite + TypeScript, `react-router-dom` y `@supabase/supabase-js`, con CSS basado en tokens (sin Tailwind ni kits de UI).
- **Base de datos:** Supabase (Postgres, Auth y Storage), sin servidor propio. Los permisos y las reglas viven en la base: RLS, restricciones y funciones RPC. El SQL versionado irá en `supabase/sql/`.
- **Catálogo:** el que entregó el profesor (`products`, `assets`, `stock_items`, `kits`…). No se reimporta ni se rediseña; las tablas propias se agregan encima.
- **Despliegue previsto:** Render (Static Site).

> **Nota sobre el acceso (D04):** el cliente pidió iniciar sesión con Microsoft institucional. Mientras TI de USFQ no autorice registrar la aplicación, el acceso se hace con un **código de un solo uso enviado al correo institucional** (`@estud.usfq.edu.ec` o `@usfq.edu.ec`) más la aprobación del administrador. Es un **sustituto provisional** pendiente de ratificación del cliente (decisión E30-04 del PRD).

## Documentos

| Documento | Descripción |
| --- | --- |
| [`docs/prd/prd.md`](docs/prd/prd.md) | PRD v1.2: problema, usuarios, alcance del MVP y del avance 3, reglas de negocio, decisiones, supuestos y criterios de éxito. |
| [`docs/prd/revision.md`](docs/prd/revision.md) | Revisión adversarial del PRD: huecos encontrados en la v1.0 y correcciones aplicadas en la v1.1. |
| [`docs/specs/01-recorrido-2-dic.md`](docs/specs/01-recorrido-2-dic.md) | Spec 01: recorrido y criterios de aceptación del avance 3 (2 dic 2026). |
| [`docs/AUDITORIA-avance-3.md`](docs/AUDITORIA-avance-3.md) | Auditoría del avance 3: evidencia y resultado de cada criterio de la spec 01. |
| [`docs/preguntas-abiertas.md`](docs/preguntas-abiertas.md) | Preguntas pendientes para el cliente y el profesor, con el supuesto que usamos mientras tanto. |
| [`docs/despliegue.md`](docs/despliegue.md) | Guía de despliegue en Render (Static Site), configuración de Supabase y lista de comprobación posterior para verificar CA-5.1 y CA-5.2 en la URL pública. |
| [`docs/contexto-proyecto.md`](docs/contexto-proyecto.md) | Contexto ampliado del proyecto: dominio, stack, seguridad y decisiones vigentes. |
| [`docs/diseno/brand-board.html`](docs/diseno/brand-board.html) | Brand board v2.0: concepto, color, tipografía, componentes y pantallas. |
| [`DESIGN.md`](DESIGN.md) | Sistema de diseño del frontend: tokens, componentes y reglas de uso para el equipo y el agente de desarrollo. |
| [`AGENTS.md`](AGENTS.md) | Reglas de trabajo para agentes de desarrollo ([`CLAUDE.md`](CLAUDE.md) añade lo específico de Claude Code). |

La versión anterior del brand board se conserva en [`docs/diseno/v1/`](docs/diseno/v1/).

## Ver el brand board

Abrir `docs/diseno/brand-board.html` en el navegador. La hoja de estilos `brand-board-02.css` debe quedar en la misma carpeta.

## Estado

- **Avance 1:** PRD, `DESIGN.md` y brand board.
- **Avance 2 (25 nov 2026):** PRD revisado (v1.1), revisión adversarial y reorganización del repositorio.
- **Avance 3 (2 dic 2026):** demo funcional del recorrido catálogo → registro → aprobación de cuenta → carrito y solicitud → decisión del administrador, según la [spec 01](docs/specs/01-recorrido-2-dic.md). Preparación documental lista (PRD v1.2, 30 nov 2026); el código está en construcción.
