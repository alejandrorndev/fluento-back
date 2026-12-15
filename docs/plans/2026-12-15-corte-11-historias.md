# Plan de implementación, corte 11: historias con decisiones

Fecha: 2026-12-15
Spec: `docs/specs/2026-12-15-fase-3-design.md`, "Reglas generales" y "Corte 11: Historias con decisiones" (Contenido, Reglas del juego, API, Logros nuevos, Front y Pruebas). Se apoya en el corte 10: `2026-12-15-corte-10-dialogos.md`.

## Objetivo

El usuario lee relatos cortos en inglés, toca las palabras marcadas para ver su traducción y guardarlas, responde preguntas de comprensión y toma decisiones que llevan a finales distintos. Hay 6 historias guionadas en JSON, sin IA.

## Convenciones

- Rama `develop`. **Un commit por repositorio para todo el corte**; los docs van en un commit aparte.
- Jest y ESLint, con las mismas verificaciones de los cortes anteriores.
- Se reutiliza lo del corte 10: el recorrido del grafo de la validación, los ids opacos con `RANDOM`, el patrón de run y de servicio transaccional, y el chat de feedback del front cuando aplique.
- Back y front en paralelo (ver "Proceso en paralelo").

---

## Back

### H1. Contenido y validación (`src/stories/seed/`)

- Tipos del JSON en `stories.types.ts`; `ending.type` como enum.
- `story-validation.ts`: función pura. Reutiliza las comprobaciones comunes del grafo del corte 10; conviene extraerlas a `src/content/graph-validation.ts` en este corte, sin cambiar el comportamiento de los diálogos. Además comprueba:
  - de 2 a 4 finales, con el `id` del final único;
  - de 3 a 6 decisiones y al menos 2 preguntas por camino;
  - de 1 a 3 párrafos por nodo;
  - que la pregunta tenga 4 opciones con `answer` entre ellas;
  - que la decisión tenga 2 o 3 opciones;
  - que los marcadores `{{a|b|tipo}}` estén bien formados (las tres partes sin estar vacías, `tipo` válido y sin llaves sueltas).
- Se escriben las 6 historias del catálogo inicial en `content/stories/`: 2 A1, 2 A2 y 2 B1.

### H2. Migración `Stories`

- Tabla `stories`: `slug` único, `order` único, `title`, `cefr_level`, `summary_es`, `cover`, `start_node` y `nodes` jsonb.
- Tabla `story_runs`: `id`, `user_id`, `story_id`, `status` (`active`/`completed`/`abandoned`), `current_node`, `answered` (si la pregunta del nodo actual ya se respondió), `options` jsonb (ids opacos de la pregunta y de la decisión), `correct_answers`, `questions`, `points`, `ending_id`, `started_at` y `finished_at`.
- Tabla `user_story_endings`: `user_id`, `story_id`, `ending_id` y `found_at`, con un índice único sobre los tres.
- Las FK llevan `ON DELETE CASCADE`.
- El spec no detalla las columnas de `story_runs`; estas siguen el modelo de `dialogue_runs` y se documentan en el commit.
- El seeder hace upsert por `slug` y se registra en `run-seed.ts`.

### H3. Reglas puras (`stories.rules.ts`)

- Puntos por respuesta correcta.
- Bono por final nuevo.
- `nextStory(list)` para el panel: la primera recomendada sin final y, si no hay, la que tenga menos finales descubiertos.
- Se agrega `gameConfig.stories` en `src/common/game.config.ts`.

### H4. Servicio (`stories.service.ts`)

- **Iniciar:** abandona la lectura abierta de esa historia y genera los ids opacos barajados de la pregunta y de la decisión.
- **Responder**, en una transacción y con el run bloqueado:
  - 409 si la pregunta ya se respondió;
  - 400 si el `optionId` no es del nodo actual;
  - suma con `addPoints` si la respuesta es correcta.
- **Decidir:**
  - responde 400 `STORY_QUESTION_PENDING` si falta responder la pregunta;
  - avanza al siguiente nodo.
- **Al llegar a un final:**
  - registra el final en `user_story_endings`, si es nuevo;
  - aplica el bono de final nuevo;
  - evalúa logros;
  - arma el `summary`.
- `paragraphsEn` sale crudo con los marcadores. **Nunca** sale `answer` ni `explanationEs` antes de responder.

### H5. Endpoints

- `StoriesController` y `StoryRunsController`, como en "API" del spec, con Swagger completo.
- En `GET /stories/:slug`, los finales no descubiertos solo se cuentan, sin título.

### H6. Logros

- Se agregan `story-first`, `story-all-endings` y `stories-all`; el catálogo queda en **26**.
- `newAchievements` solo va en el `decide` que llega a un final.

### H7. Panel

- Se agrega `dashboard.stories: { endingsFound, endingsTotal, next }`.

### H8. Pruebas

- **Unitarias:**
  - los casos inválidos (los del corte 10 y además: un solo final, cinco finales, camino con 2 decisiones, camino con una sola pregunta, `answer` fuera de las opciones, marcador mal formado);
  - que las 6 historias reales sean válidas;
  - las reglas de puntos y de `nextStory`.
- **E2E** (`test/stories.e2e-spec.ts`):
  - lectura completa hasta un final;
  - que no se filtre la respuesta;
  - `decide` bloqueado con la pregunta pendiente;
  - 409 al responder dos veces;
  - el bono de final nuevo una sola vez: releer hasta el mismo final no da bono y otro final sí;
  - "Finales n/m" en la lista y en el detalle;
  - que no cambien la racha ni `user_words`;
  - los logros y el panel.

---

## Front

### S1. Navegación

- Se agrega "Historias" (`/stories`) con un icono SVG de libro abierto. En el celular queda en "Más".

### S2. Lista (`src/features/stories/StoriesPage.tsx`)

- Tarjetas con la portada, el nivel, la insignia "Recomendada" y "Finales n/m".

### S3. Lectura (`StoryPage.tsx`)

- Columna de lectura de unos 680 px como máximo.
- Los marcadores se convierten en palabras subrayadas. Hay que ampliar el analizador de `src/features/grammar/marked-text.ts`, o crear uno nuevo, para que lea `{{palabra|traducción|tipo}}`.
- Glosario: una ventanita accesible (se abre con teclado, se cierra con Escape y devuelve el foco) con la traducción y "Agregar a mis palabras".
- Pregunta con las teclas 1–4 y feedback; después, la decisión con 2 o 3 botones.
- Transición entre nodos, respetando `prefers-reduced-motion`.
- El estado va en un reductor puro con pruebas. Se retoma con `GET /story-runs/:id`.

### S4. "Agregar a mis palabras"

- Usa el `POST /my-words` existente.
- `term` y `meaningEs` salen del marcador; `cefrLevel` es el de la historia; `exampleEn` es la oración sin los marcadores, porque el back rechaza las llaves.
- **Decidido (2026-12-15):** el marcador es `{{palabra|traducción|tipo}}`, así "Agregar a mis palabras" envía `partOfSpeech` sin pedírselo al usuario.
- Si responde `WORD_ALREADY_EXISTS`, muestra "Ya está en tu vocabulario". Si se agrega, se invalidan el vocabulario y los logros.

### S5. Final

- Muestra el tipo (🌟/🙂/🌧️), "Final nuevo", los puntos, las preguntas acertadas y "Finales descubiertos n/m" con "???" en los que faltan.
- Botones "Leer otra vez para descubrir otro final" y "Más historias".
- Aviso de logros nuevos. Se invalidan las estadísticas, el panel y los logros.

### S6. Panel

- Tarjeta "Historias" con los finales descubiertos y la siguiente recomendada.

### S7. Pruebas

- La lista.
- La lectura: glosario, agregar una palabra (éxito y `WORD_ALREADY_EXISTS`), la pregunta con teclado y la decisión bloqueada hasta responder.
- El final, con un final nuevo y con uno repetido.
- Retomar al recargar.
- La tarjeta del panel.
- El analizador de marcadores.

### S8. Verificación visual

- Capturas de `/stories`, de la lectura con el glosario abierto y del final.
- Los mismos anchos y temas que en el corte 10.
- Sin desplazamiento horizontal.

---

## Proceso en paralelo

1. El back y el front arrancan a la vez con el contrato del spec.
2. El front escribe los tipos provisionales en `src/features/stories/api-types.ts`.
3. Cuando el back esté listo, se corre `pnpm gen:api` contra el back levantado en un puerto propio y **se borra el archivo provisional antes del commit**.
4. Las diferencias de contrato se corrigen en el back.

## Hecho cuando

1. `pnpm seed` carga las 6 historias; una inválida hace fallar el seed con un mensaje claro.
2. Se puede leer una historia de punta a punta. La decisión no se puede tomar sin responder la pregunta, y la respuesta correcta no se filtra antes de responder.
3. Llegar a un final nuevo da +10 una sola vez. "Finales n/m" se actualiza en la lista, el detalle y el panel.
4. Tocar una palabra muestra la traducción, y "Agregar a mis palabras" la guarda o avisa que ya existe.
5. Aparecen los 3 logros nuevos; el catálogo muestra 26.
6. Recargar a mitad de la lectura la retoma.
7. Capturas sin desplazamiento horizontal de 320 a 1920 px, en claro y oscuro.
8. Back: `pnpm lint && pnpm test && pnpm test:e2e && pnpm build` en verde. Front: `pnpm lint && pnpm format:check && pnpm test && pnpm build` en verde, sin el archivo de tipos provisional.

## Desviaciones al implementar

Implementado en back `11e3366` y front `4b2a0f0`. Cambios respecto al spec y a este plan:

- `story_runs.answer_option_id` (nullable) reemplaza al booleano `answered`, para volver a mostrar la respuesta al retomar.
- Endpoint extra `POST /story-runs/:id/abandon`.
- `StoryRunDto` agrega `answer`, `correctAnswers` y `questions`.
- El resumen de la lectura agrega `points`.
- Los finales descubiertos se ordenan por `found_at`.
- `dashboard.stories.next` es `{slug, title}`.
