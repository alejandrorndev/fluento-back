# Plan de implementación, corte 10: diálogos

Fecha: 2026-12-15
Spec: `docs/specs/2026-12-15-fase-3-design.md`, "Reglas generales" y "Corte 10: Diálogos" (Contenido, Reglas del juego, Datos, API, Logros nuevos, Front y Pruebas).

## Objetivo

El usuario conversa con un personaje eligiendo entre 3 respuestas por turno. Cada elección recibe feedback en español y cambia la reacción del personaje. Al terminar ve estrellas, puntos y logros. Hay 12 diálogos guionados en JSON, sin IA.

## Convenciones

- Rama `develop`. **Un commit por repositorio para todo el corte**; los docs van en un commit aparte.
- Jest y ESLint, con las mismas verificaciones de los cortes anteriores.
- Se toma la gramática (corte 8) como modelo: contenido en `content/`, validación pura, seeder idempotente, reglas puras, servicio transaccional.
- Back y front en paralelo (ver "Proceso en paralelo").

---

## Back

### D1. Contenido y validación (`src/dialogues/seed/`)

- Tipos del JSON en `dialogues.types.ts`; `category` y `quality` como enums en `dialogues.enums.ts`.
- `dialogue-validation.ts`: función pura que recibe la lista de archivos y devuelve errores claros (archivo, nodo y regla). Comprueba todo lo de "La validación del seed comprueba" del spec: nombre `NN-slug.json` y `order`, `start`, `next`, sin ciclos, alcanzabilidad, que todo camino termine, de 4 a 8 turnos por camino, textos no vacíos, exactamente 3 opciones con una `best` y al menos una `wrong`, y que no se repitan los `slug` ni los `order`.
- Los turnos por camino se cuentan con un recorrido en profundidad (DFS) sobre el grafo acíclico.
- Se escriben los 12 diálogos del catálogo inicial en `content/dialogues/`, con el `feedbackEs` útil y nodos de recuperación donde tenga sentido.

### D2. Migración `Dialogues`

- Tablas `dialogues`, `dialogue_runs` y `user_dialogues` según "Datos" del spec. Las FK a `users` y a `dialogues` llevan `ON DELETE CASCADE`.
- Índice único `user_dialogues (user_id, dialogue_id)`, más un índice en `dialogue_runs (user_id, dialogue_id, status)` para encontrar la partida abierta.
- El seeder (`dialogue-seeder.ts`) hace upsert por `slug` y se registra en `src/seed/run-seed.ts`. Si la validación falla, aborta sin escribir.

### D3. Reglas puras (`dialogues.rules.ts`)

- `pointsForQuality(quality, config)`.
- `starsFor(turnPoints, turns, config)` con `ratio = puntos / (5 × turnos)` y los umbrales 0.9 y 0.6.
- `nextDialogue(list)` para el panel: el primer recomendado sin completar y, si no hay, el primero sin completar.
- Se agrega `gameConfig.dialogues` en `src/common/game.config.ts`.

### D4. Servicio (`dialogues.service.ts`)

- **Iniciar:** abandona la partida abierta de ese diálogo (sin puntos ni progreso), crea el run en el nodo `start` y genera ids opacos barajados con el `RANDOM` inyectado, que se guardan en `options`.
- **Elegir**, en una transacción y con el run bloqueado:
  1. Valida el estado (409 `DIALOGUE_RUN_FINISHED`) y el `choiceId` (400).
  2. Guarda el turno en `turns` y suma los puntos con `GamificationService.addPoints`.
  3. Avanza al siguiente nodo y genera ids nuevos.
  4. Si el nodo es final: calcula las estrellas, aplica el bono de primera vez, actualiza `user_dialogues`, evalúa logros y arma el `summary`.
- **Abandonar** y **obtener** el run (para retomar).
- **Nunca** salen `quality` ni `feedbackEs` antes de elegir. Los DTO de nodo se construyen solo desde `options`.
- Los errores van en `dialogues.errors.ts` con los códigos del spec.

### D5. Endpoints

- `DialoguesController` (`/dialogues`, `/dialogues/:slug`, `/dialogues/:slug/runs`) y `DialogueRunsController` (`/dialogue-runs/:id`, `/choices`, `/abandon`), como en "API" del spec.
- DTO con decoradores de Swagger completos, para que `gen:api` produzca tipos útiles.

### D6. Logros

- Se agregan `dialogue-first`, `dialogue-perfect` y `dialogues-all` a `achievements.catalog.ts`.
- El target de `dialogues-all` es el total de diálogos cargados.
- Las reglas leen `user_dialogues`. `newAchievements` solo va en el turno que termina la partida.

### D7. Panel

- Se agrega `dashboard.dialogues: { next, completed, total }` en `src/progress/` (DTO, reglas y servicio).

### D8. Pruebas

- **Unitarias:** la validación (ciclo, nodo inalcanzable, camino corto, camino largo, dos `best`, `next` roto, `slug` repetido); que las 12 lecciones reales sean válidas (como `real-grammar-content.spec.ts`); los puntos y las estrellas en los umbrales.
- **E2E** (`test/dialogues.e2e-spec.ts`):
  - partida completa por el mejor camino y por un camino con errores;
  - que el nodo no filtre la calidad ni el feedback;
  - 409 al jugar una partida terminada y 400 con un `choiceId` ajeno;
  - que empezar de nuevo abandone la partida abierta;
  - el bono solo la primera vez;
  - que no cambien la racha ni `user_words`;
  - los logros y el panel.

---

## Front

### F1. Navegación

- Se agrega "Diálogos" (`/dialogues`) a `nav-items.ts`, con un icono SVG de burbujas en `icons.tsx`. En el celular queda en "Más".
- Se ajustan las pruebas de `AppShell`.

### F2. Lista (`src/features/dialogues/DialoguesPage.tsx`)

- Tarjetas agrupadas por nivel, con el filtro de categoría (chips que envuelven), la insignia "Recomendado" y las estrellas.
- Los textos de categoría van en `labels.ts`.

### F3. Conversación (`DialoguePage.tsx`)

- Chat con las burbujas del personaje y del usuario, y "Traducir" en cada burbuja del personaje.
- 3 opciones grandes que se eligen también con las teclas 1–3.
- Feedback ✅/👍/❌ con `feedbackEs` y la mejor respuesta cuando no se eligió; luego "Continuar".
- Una barra con el objetivo y el progreso de turnos.
- El estado de la partida va en un reductor puro (`dialogue-state.ts`) con sus propias pruebas.
- Al recargar se retoma con `GET /dialogue-runs/:id`; el id del run va en la URL o en `sessionStorage`.

### F4. Resumen

- Estrellas animadas (respetando `prefers-reduced-motion`), puntos y bono, el conteo mejor/aceptable/no adecuada, el aviso de logros nuevos que ya existe y los botones "Repetir" y "Más diálogos".
- Se invalidan `me/stats`, el panel y los logros.

### F5. Panel

- Tarjeta "Diálogos" en `GameCards.tsx` con el siguiente recomendado y "n/12" (tomado de `total`).

### F6. Pruebas

- Lista y filtro.
- Chat: elegir con clic y con teclado, traducir, el feedback de cada calidad y "Continuar".
- Resumen con y sin logros.
- Retomar al recargar.
- Tarjeta del panel.

### F7. Verificación visual

- Capturas de `/dialogues` y `/dialogues/:slug` (en mitad de la partida y en el resumen).
- Anchos: 360, 390, 768, 1024, 1280 y 1920 px.
- Modo claro y oscuro.
- Sin desplazamiento horizontal.
- Se siguen las reglas de capturas de la bitácora: protocolo DevTools para los anchos de celular y puertos propios.

---

## Proceso en paralelo

1. El back y el front arrancan a la vez con el contrato de "API" del spec.
2. El front escribe los tipos provisionales en un único archivo, `src/features/dialogues/api-types.ts`.
3. Cuando el back tenga los endpoints con Swagger, se levanta en un puerto propio y se corre `pnpm gen:api`. El front pasa a usar `schema.d.ts` y **se borra el archivo provisional antes del commit**.
4. Cualquier diferencia de contrato se corrige en el back, no con adaptadores en el front.

## Hecho cuando

1. `pnpm seed` carga los 12 diálogos; uno inválido hace fallar el seed con un mensaje claro.
2. Se puede jugar un diálogo de punta a punta. La respuesta de un nodo nunca trae la calidad ni el feedback.
3. Los puntos suben en la cabecera; el bono +10 solo se da la primera vez; la racha no cambia.
4. Las estrellas y los 3 logros nuevos aparecen; el catálogo muestra 23 logros.
5. El panel muestra la tarjeta "Diálogos" con el siguiente recomendado.
6. Recargar a mitad de partida la retoma.
7. Capturas sin desplazamiento horizontal de 320 a 1920 px, en claro y oscuro.
8. Back: `pnpm lint && pnpm test && pnpm test:e2e && pnpm build` en verde. Front: `pnpm lint && pnpm format:check && pnpm test && pnpm build` en verde, sin el archivo de tipos provisional.
