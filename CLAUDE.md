@AGENTS.md

## Específico de Claude Code

- Empieza cada tarea en modo plan y no edites hasta que el plan esté aprobado.
- Una tarea por sesión. Al cambiar de tarea, limpia o compacta el contexto.
- Antes de dar una tarea por terminada, pásala por el subagente `revisor-adversarial` (`.claude/agents/revisor-adversarial.md`) y atiende sus hallazgos o justifica por qué no.
- Si se instala la skill Impeccable: `DESIGN.md` y la spec mandan; no usar `animate`, `delight`, `overdrive` ni `bolder`; `document` no reescribe `DESIGN.md`.
- Nunca pidas ni leas credenciales de la base de datos. Si algo exige una clave secreta, detente y dime qué paso debo hacer yo.
