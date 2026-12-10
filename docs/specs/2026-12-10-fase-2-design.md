# Fase 2: más asignaturas sin IA

Fecha: 2026-12-10

## Objetivo

Que Fluento se sienta como un juego con varias formas de practicar: un modo **Supervivencia** con vidas, **palabras propias**, **Gramática** con lecciones que se desbloquean y **logros**. Todo es código determinista, sin IA (principio 1 de la visión general).

## Cortes

| Corte | Qué se construye | Depende de |
|---|---|---|
| **6. Supervivencia** | Modo de 5 vidas con el vocabulario, récord, desbloqueo a las 20 palabras empezadas | Fase 1 |
| **7. Palabras propias** | Agregar, editar y borrar palabras propias, que entran al estudio con prioridad | Fase 1 |
| **8. Gramática** | 12 lecciones A1–B1 con explicación y ejercicios, desbloqueo en orden | Fase 1 |
| **9. Logros** | Catálogo de logros que se otorgan al cumplir metas en todos los modos | Cortes 6–8 |

Cada corte se construye de punta a punta (migración → back → front), back y front en paralelo como en la fase 1, un commit por repositorio y corte en `develop`.

Reglas generales para todos los cortes:
- Los puntos de cualquier modo suman a `user_stats.total_points` con `GamificationService.addPoints` y recalculan el nivel de juego.
- La **racha** y el **bono diario** siguen siendo exclusivos de la sesión de estudio diaria (fase 1). Los demás modos no los tocan.
- Los valores de juego nuevos van en `gameConfig` (`src/common/game.config.ts`).
- Los errores nuevos se agregan al catálogo `ErrorCode` con mensaje en español.
- Toda respuesta que necesite el front se documenta en Swagger y el front genera sus tipos con `pnpm gen:api`.

---

## Corte 6: Supervivencia

### Reglas

- **Desbloqueo:** el modo se abre cuando el usuario ha empezado al menos `gameConfig.survival.unlockStartedWords` (20) palabras (filas en `user_words`). Antes, `SURVIVAL_LOCKED`.
- **Vidas:** se empieza con `gameConfig.survival.lives` (5). Cada respuesta incorrecta quita una vida. Con 0 vidas la partida termina.
- **Ejercicios:** uno a la vez, de palabras que el usuario ya empezó, elegidas al azar (con el `RANDOM` inyectado) sin repetir dentro de la partida. Si se agotan, la partida termina como **completada** (`finishedReason: 'cleared'`).
  - Tipo: `choice` si la palabra está en caja 1–2; `write` en caja 3–5. Mismo formato y mismos generadores que la sesión de estudio (opciones opacas, distractores de la misma parte del discurso y nivel, `blankMarkers`).
- **Puntos:** `gameConfig.survival.pointsPerCorrect` (5) por acierto. Se suman al terminar la partida, con `addPoints`.
- **No toca el repaso espaciado:** la caja, la fecha de repaso y los contadores de `user_words` no cambian.
- **Récord:** `user_stats.best_survival_score` (aciertos de la mejor partida). Al terminar, si `score` lo supera se actualiza e `isNewRecord: true`.
- **Una partida abierta a la vez:** si existe, `POST /survival-runs` la devuelve (200) en lugar de crear otra (201).
- **Abandono:** `POST /survival-runs/:id/abandon` termina la partida (`finishedReason: 'abandoned'`); se otorgan los puntos ganados hasta ahí.

### Datos

Migración `SurvivalRuns`:
- Tabla `survival_runs`: `id uuid pk`, `user_id uuid fk users on delete cascade`, `status enum survival_run_status ('open','finished')`, `finished_reason enum ('lost','cleared','abandoned') null`, `lives integer`, `score integer` (aciertos), `current_exercise jsonb null` (ejercicio vigente con la respuesta correcta, nunca expuesta tal cual), `used_word_ids uuid[]`, `points_awarded integer default 0`, `started_at timestamptz`, `finished_at timestamptz null`, `created_at`, `updated_at`.
- Índice único parcial: un solo `open` por usuario.
- `user_stats.best_survival_score integer not null default 0`.

### API

| Método y ruta | Respuesta |
|---|---|
| `GET /api/v1/survival` | `200 SurvivalStatusDto { unlocked, startedWords, requiredWords, bestScore, openRunId: uuid \| null }` |
| `POST /api/v1/survival-runs` | `201`/`200 SurvivalRunDto` · `409 SURVIVAL_LOCKED` |
| `GET /api/v1/survival-runs/:id` | `200 SurvivalRunDto` · `404 SURVIVAL_RUN_NOT_FOUND` |
| `POST /api/v1/survival-runs/:id/answers` | cuerpo `{ exerciseId, optionId? , text? }` → `200 SurvivalAnswerResultDto` · `409 SURVIVAL_RUN_FINISHED` · `409 EXERCISE_ALREADY_ANSWERED` (exerciseId distinto del vigente) |
| `POST /api/v1/survival-runs/:id/abandon` | `200 SurvivalRunDto` · `409 SURVIVAL_RUN_FINISHED` |

- `SurvivalRunDto { id, status, finishedReason, lives, maxLives, score, bestScore, exercise: ExerciseDto | null, pointsAwarded }` — `exercise` es el vigente (mismo `ExerciseDto` de la sesión: `choice`/`write`), nulo si terminó.
- `SurvivalAnswerResultDto { correct, correctAnswer: { term, meaningEs }, lives, score, finished, finishedReason, pointsAwarded, isNewRecord, nextExercise: ExerciseDto | null }`.
- Corrección de `write`: misma normalización que la sesión de estudio (reutilizar la función existente).
- Escritura con transacción y bloqueo de la fila de la partida, como en las respuestas de la sesión.

### Front

- **Panel:** tarjeta "Supervivencia ❤️" con el récord y "Jugar". Bloqueada: "🔒 Aprende 20 palabras para desbloquear (12/20)" con barra de progreso.
- **Nav:** enlace "Supervivencia".
- **`/survival`:** inicio con reglas breves ("Tienes 5 vidas. Cada error cuesta una. ¿Hasta dónde llegas?"), récord y "Empezar" (o "Continuar partida").
- **`/survival/:runId`:** corazones arriba (llenos/vacíos, animación al perder uno solo con movimiento permitido), puntaje, el ejercicio (reutilizar los componentes de ejercicio de la sesión), retroalimentación igual que en la sesión y botón "Siguiente". Botón "Terminar partida" con confirmación.
- **Fin de partida:** "¡Sin vidas!" / "¡Las respondiste todas!" / "Partida terminada", aciertos, puntos ganados, "🏆 ¡Nuevo récord!" si aplica, "Jugar otra vez" y "Volver al inicio".
- Recargar a mitad de partida la retoma.

### Pruebas

Unitarias de reglas (vidas, fin por vidas y por agotamiento, puntos, récord, selección sin repetir, tipo por caja). e2e: bloqueo con menos de 20 palabras, partida completa hasta perder, `cleared`, abandono, una sola abierta, no cambia `user_words`, no toca racha ni bono, no filtra la respuesta, errores. Front: corazones, flujo hasta fin, récord, bloqueo en el panel, retomar.

---

## Corte 7: Palabras propias

### Reglas

- Una palabra propia es una fila de `words` con `source = 'user'` y `created_by` = usuario. Solo la ve y la estudia su dueño.
- Campos: `term` (obligatorio, 1–60), `meaningEs` (obligatorio, 1–120), `partOfSpeech` (obligatorio), `cefrLevel` (opcional, por defecto el nivel del usuario), `exampleEn` (opcional; si se da, debe contener `term` sin distinguir mayúsculas y se guarda con el marcador `{{...}}` en la primera aparición), `exampleEs` (opcional).
- Tema: todas van al tema especial **"Mis palabras"** (`slug: my-words`), creado por migración, que no cuenta en el contenido del seed.
- No se puede repetir un `term` entre las palabras propias del mismo usuario (sin distinguir mayúsculas): `409 WORD_ALREADY_EXISTS`.
- **Estudio:** las palabras propias nunca vistas van **primero** en la selección de nuevas (antes del orden por nivel).
- **Ejercicio `write` sin ejemplo:** se pregunta "Escribe en inglés: {meaningEs}" (`prompt` en lugar de oración con espacio). Ampliar `WriteExerciseDto` con `prompt: string | null` y `sentence` nulo en ese caso, de forma compatible.
- Distractores de `choice`: de las palabras del seed con la misma parte del discurso (y las propias del usuario).
- Borrar una palabra propia borra su progreso (`user_words`, en cascada) pero no los intentos históricos (`attempts.word_id` pasa a nulo o se conserva por diseño actual: revisar la FK y documentar la decisión).
- Límite: `gameConfig.myWords.max` (500) por usuario.

### API

`GET /api/v1/my-words` (paginado como `/words`), `POST /api/v1/my-words` (201), `PATCH /api/v1/my-words/:id`, `DELETE /api/v1/my-words/:id` (204). `GET /words` y `GET /topics` incluyen las propias del usuario y el tema "Mis palabras" (solo si tiene alguna). `WordDto` agrega `isMine: boolean`.

### Front

- "Mi vocabulario": botón "＋ Agregar palabra" que abre un formulario en un diálogo (reutilizar `Dialog`), chip de filtro "Mis palabras", insignia "Mía" en la tarjeta con acciones Editar y Borrar (con confirmación).
- Validación en el formulario igual a la del back, con mensajes en español.

### Pruebas

CRUD, validaciones, duplicado, aislamiento entre usuarios, prioridad en la sesión, ejercicio `write` sin ejemplo, límite. Front: agregar, editar, borrar, filtro.

---

## Corte 8: Gramática

### Contenido

- Carpeta `content/grammar/`, un JSON por lección; seed idempotente (`pnpm seed` también carga gramática).
- **12 lecciones** en orden:

| # | slug | Lección | Nivel |
|---|---|---|---|
| 1 | `verb-to-be` | El verbo *to be* | A1 |
| 2 | `articles` | Artículos *a / an / the* | A1 |
| 3 | `present-simple` | Presente simple | A1 |
| 4 | `prepositions-time-place` | Preposiciones *in / on / at* | A1 |
| 5 | `present-continuous` | Presente continuo | A2 |
| 6 | `past-simple` | Pasado simple (regulares e irregulares) | A2 |
| 7 | `comparatives-superlatives` | Comparativos y superlativos | A2 |
| 8 | `future-will-going-to` | Futuro: *will* y *going to* | A2 |
| 9 | `modals` | *Can, should, must, have to* | B1 |
| 10 | `present-perfect` | Presente perfecto | B1 |
| 11 | `conditionals-0-1` | Condicionales cero y primero | B1 |
| 12 | `passive-voice` | Voz pasiva | B1 |

- Forma de una lección:
  ```json
  {
    "slug": "verb-to-be",
    "order": 1,
    "title": "El verbo to be",
    "cefrLevel": "A1",
    "summaryEs": "Úsalo para decir quién eres, cómo estás y dónde estás.",
    "explanationEs": ["Párrafo corto 1", "Párrafo corto 2"],
    "table": { "headers": ["Sujeto", "Afirmativo", "Negativo"], "rows": [["I", "am", "am not"]] },
    "examples": [{ "en": "She {{is}} a developer.", "es": "Ella es desarrolladora." }],
    "exercises": [
      { "type": "choice", "promptEn": "They ___ at the office.", "options": ["is", "are", "am", "be"], "answer": "are", "explanationEs": "Con they se usa are." },
      { "type": "order", "words": ["is", "she", "tired"], "answer": "she is tired", "promptEs": "Ordena: Ella está cansada." }
    ]
  }
  ```
- Cada lección: 2–4 párrafos de explicación en español sencillo (≤ 60 palabras cada uno), tabla opcional, 4–6 ejemplos, **10 ejercicios** (7–8 `choice` con exactamente 4 opciones y un solo `___`, 2–3 `order` de 3–8 palabras). Contexto mezclado trabajo/vida diaria, como el vocabulario.
- Validación del seed: orden 1..12 sin huecos, slugs únicos, opciones únicas con la respuesta incluida, `___` único, `order.answer` = palabras de `words` en algún orden (mismo multiconjunto, ignorando mayúsculas en la primera y la puntuación final).

### Reglas

- **Desbloqueo en orden:** la lección 1 está abierta; la N se abre al **aprobar** la N−1. Aprobar = `gameConfig.grammar.passPercent` (70 %) o más.
- **Intento:** el usuario responde los 10 ejercicios y envía todo junto; el back corrige y guarda el intento. Las opciones se barajan por intento con el `RANDOM` inyectado (ids opacos, como en `choice`); `order` envía las palabras barajadas.
- **Puntos:** `gameConfig.grammar.pointsPerCorrect` (5) por acierto en cada intento + `gameConfig.grammar.firstPassBonus` (20) la primera vez que se aprueba.
- **Progreso:** `best_score`, `attempts`, `passed_at`.
- `order`: correcto si la frase normalizada (minúsculas, espacios simples, sin puntuación final) coincide con `answer` o con alguna de `alsoAccepted` (opcional en el JSON: otros órdenes válidos, p. ej. "if you study you will pass" para "you will pass if you study").

### Datos

Migración `Grammar`: `grammar_lessons` (id, slug único, order único, title, cefr_level, summary_es, content jsonb con explicación, tabla y ejemplos, exercises jsonb, timestamps), `grammar_attempts` (id, user_id, lesson_id, exercises jsonb servido con las respuestas correctas, status `open`/`submitted`, score, total, points_awarded, started_at, submitted_at), `user_grammar_lessons` (user_id, lesson_id, best_score, attempts, passed_at, unique user+lesson).

### API

| Método y ruta | Respuesta |
|---|---|
| `GET /api/v1/grammar/lessons` | lista con `{ slug, order, title, cefrLevel, summaryEs, status: 'locked' \| 'available' \| 'passed', bestScore, total }` |
| `GET /api/v1/grammar/lessons/:slug` | explicación, tabla y ejemplos · `403 GRAMMAR_LESSON_LOCKED` · `404` |
| `POST /api/v1/grammar/lessons/:slug/attempts` | `201` intento con ejercicios sin respuestas (ids opacos) |
| `POST /api/v1/grammar/attempts/:id/submit` | cuerpo `{ answers: [{ exerciseId, optionId? , words?: string[] }] }` → resultado por ejercicio (correcto, respuesta correcta, explicación), puntaje, aprobado, puntos, `unlockedLesson: slug \| null` · `409 GRAMMAR_ATTEMPT_SUBMITTED` |

### Front

- Nav "Gramática". **`/grammar`**: camino vertical de 12 lecciones agrupadas por nivel con estado (🔒 bloqueada, ▶ disponible, ✅ aprobada con mejor puntaje).
- **`/grammar/:slug`**: explicación (párrafos, tabla, ejemplos con la parte clave resaltada) y "Practicar". Práctica: un ejercicio a la vez; `choice` con 4 botones; `order` con fichas para tocar y armar la frase (y deshacer). Al final se envía y se muestra el resultado con la explicación de cada fallo, puntos y "🔓 Desbloqueaste: …". Botones "Repetir" y "Siguiente lección".
- Panel: tarjeta "Gramática" con la próxima lección disponible.

### Pruebas

Validación del contenido real (12 lecciones), desbloqueo, intento completo, aprobado y no aprobado, bono solo la primera vez, puntos, `order` normalizado, no filtrar respuestas. Front: camino con estados, lección, ejercicio `order`, resultado y desbloqueo.

---

## Corte 9: Logros

### Catálogo (en código, `src/achievements/achievements.catalog.ts`)

| Código | Nombre | Condición | Icono |
|---|---|---|---|
| `first-session` | Primer paso | Completar la primera sesión de estudio | 👣 |
| `words-10` / `words-50` / `words-100` / `words-250` | Coleccionista I–IV | Palabras empezadas ≥ 10 / 50 / 100 / 250 | 📚 |
| `mastered-10` / `mastered-50` | Maestro I–II | Palabras en caja 5 ≥ 10 / 50 | 🏆 |
| `streak-3` / `streak-7` / `streak-30` | En racha I–III | Racha ≥ 3 / 7 / 30 días | 🔥 |
| `level-5` / `level-10` | Subiendo I–II | Nivel de juego ≥ 5 / 10 | ⭐ |
| `perfect-session` | Sin errores | Sesión completada sin fallos en el primer intento | 💯 |
| `survival-10` / `survival-25` | Superviviente I–II | Partida con ≥ 10 / 25 aciertos | ❤️ |
| `own-words-5` | Mi diccionario | 5 palabras propias | ✍️ |
| `grammar-first` / `grammar-a1` / `grammar-all` | Gramático I–III | Aprobar 1 lección / todas las A1 / todas | 📖 |
| `topic-complete` | Tema completo | Empezar todas las palabras de un tema del seed | 🗂️ |

### Reglas

- Tabla `user_achievements` (user_id, code, unlocked_at, unique user+code). Migración `Achievements`.
- Se evalúan después de: completar sesión, terminar partida de Supervivencia, enviar intento de gramática y crear palabra propia. Cada respuesta de esos endpoints agrega `newAchievements: AchievementDto[]` (los que se desbloquearon en esa acción).
- Evaluación pura e idempotente: `evaluateAchievements(snapshot) → codes`; se insertan solo los que faltan.
- **Retroactivos:** `GET /achievements` evalúa primero, así el usuario recibe los que ya merecía.
- Sin puntos por logro (evita inflar el nivel).

### API

`GET /api/v1/achievements` → `{ unlocked, total, items: [{ code, name, description, icon, unlockedAt: date-time | null, progress: { current, target } | null }] }`. `AchievementDto { code, name, description, icon }` en las respuestas de las acciones.

### Front

- Nav "Logros". **`/achievements`**: cuadrícula con desbloqueados a color y bloqueados en gris con barra de progreso.
- Al recibir `newAchievements` en cualquier modo: aviso emergente (`role="status"`) "🏅 ¡Logro desbloqueado! …" y tarjetas en los resúmenes.
- Panel: "🏅 7/22 logros" con enlace.

### Pruebas

Reglas puras por logro (umbral justo debajo y justo encima), idempotencia, retroactivos, `newAchievements` en cada acción. Front: cuadrícula, progreso, aviso emergente.

---

## Fuera de alcance

IA, voz, varios usuarios, tablas de clasificación, tienda o monedas, notificaciones.
