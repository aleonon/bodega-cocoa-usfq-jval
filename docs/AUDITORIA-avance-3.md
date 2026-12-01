# Auditoría del avance 3 — 2 de diciembre de 2026

> Criterios de [`docs/specs/01-recorrido-2-dic.md`](specs/01-recorrido-2-dic.md) (31 CA). Cada fila se llena cuando el criterio tiene **evidencia**: una prueba con su comando y su salida, una consulta o un recorrido en el navegador (con fecha). Sin evidencia, el resultado sigue «pendiente».
> **Resultado:** `pendiente` · `cumple` · `no cumple` · `parcial` (explicar en evidencia).
> Cómo se comprueba cada criterio: tabla «Verificación» de la spec 01.

| Criterio | Evidencia | Resultado |
| --- | --- | --- |
| CA-1.1 |  | pendiente |
| CA-1.2 |  | pendiente |
| CA-1.3 |  | pendiente |
| CA-1.4 |  | pendiente |
| CA-1.5 |  | pendiente |
| CA-1.6 |  | pendiente |
| CA-1.7 |  | pendiente |
| CA-2.1 | Pruebas `client/src/pruebas/catalogo.test.tsx` (CA-2.1) y `api-catalogo.test.ts` (columnas pedidas, suma de unidades). Recorrido real 1 dic 2026 (`scripts/revision-visual/evidencia.mjs`, proyecto real): `/catalogo` → 30 equipos, 24 con foto y 6 con «Fotografía pendiente», 5 kits; sin «$», precio, costo, «número de serie», «serial» ni «comprar» en pantalla (la única aparición de «serie» es el nombre del producto «ikan NP-F750 L-Series…»). | cumple |
| CA-2.2 | Pruebas `catalogo.test.tsx` (CA-2.2: tildes, mayúsculas, marca, chips, ?q= y ?categoria=). Recorrido real 1 dic 2026: `?q=tascam` y `?q=TASCAM` → 2 (Grabadora portátil Tascam DR-05, Tascam DR-40); `?q=tripode` → 4 (Trípode…); `?categoria=grabadoras-y-mezcladoras` → 2; la URL abierta directamente conserva la búsqueda. | cumple |
| CA-2.3 |  | pendiente |
| CA-2.4 | Pruebas `catalogo.test.tsx` (CA-2.4: esqueleto, vacío con el texto de la spec, error con «Reintentar» en /catalogo y en ambas fichas; kits que fallan no tumban los equipos). Recorrido real: `?q=zzzz` → mensaje de vacío. Esqueleto y error solo con API simulada (no se forzó un fallo de red real). | cumple (error y carga solo con API simulada) |
| CA-2.5 | Pruebas `catalogo.test.tsx` (CA-2.5). Recorrido real: `/catalogo/tascam-dr-40` → Categoría, Marca TASCAM, Modelo TCDR401, 9 unidades, 3 fotos; `/kits/kit-sony-pxw-z90v-1` → Sony PXW-Z90V × 1, Trípode Manfrotto MVH500A × 1. | cumple |
| CA-3.1 |  | pendiente |
| CA-3.2 |  | pendiente |
| CA-3.3 |  | pendiente |
| CA-3.4 |  | pendiente |
| CA-3.5 |  | pendiente |
| CA-3.6 |  | pendiente |
| CA-3.7 |  | pendiente |
| CA-3.8 |  | pendiente |
| CA-3.9 |  | pendiente |
| CA-4.1 |  | pendiente |
| CA-4.2 |  | pendiente |
| CA-4.3 |  | pendiente |
| CA-4.4 |  | pendiente |
| CA-4.5 |  | pendiente |
| CA-4.6 |  | pendiente |
| CA-4.7 |  | pendiente |
| CA-5.1 |  | pendiente |
| CA-5.2 |  | pendiente |
| CA-5.3 |  | pendiente |

## Resumen

**Total:** 31 criterios · **cumple:** 4 · **parcial:** 0 · **no cumple:** 0 · **pendiente:** 27.

Nota CA-5.3 (parcial, solo catálogo): a 390 y 1280 px, `/catalogo`, una ficha, un kit y el estado vacío tienen `scrollWidth == innerWidth` (sin desborde horizontal), medido con `scripts/revision-visual/capturar.mjs` el 1 dic 2026.
