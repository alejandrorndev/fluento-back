# Plan de implementación, corte 3: sesión de estudio

Fecha: 2026-12-10
Spec: `docs/specs/2026-12-10-fase-0-1-design.md`, secciones 3.2, 4.1–4.5, 5.1 (sesiones), 5.2, 5.3, 5.4 y fila 3 de la sección 8.

## Objetivo

El usuario empieza una sesión, ve las tarjetas de presentación de las palabras nuevas, responde ejercicios de opción múltiple y de escritura, recibe corrección inmediata con puntos, ve los reintentos al final y cierra la sesión con un resumen básico. Las palabras se mueven entre cajas de Leitner y vuelven el día que les toca.

## Alcance respecto al spec

- **Entra:** `user_words`, `study_sessions`, `attempts`, reglas de cajas, armado de sesión, ejercicios, calificación, reintentos, puntos por respuesta (base y bono de aciertos seguidos) y un `complete` básico.
- **Queda para el corte 4:** `user_stats`, total de puntos del usuario, nivel de juego, racha, bono diario y los campos del resumen que dependen de ellos (`dailyBonus`, `levelBefore/After`, `streakBefore/After`). En este corte los puntos se guardan en `attempts` y en la sesión, pero no se acumulan en el usuario.
- **Decisión nueva:** `POST /study-sessions/:id/complete` se adelanta a este corte en versión básica, porque sin él una sesión terminada quedaría abierta para siempre y bloquearía crear otra.

## Convenciones

- Rama `develop`. **Un commit por repositorio para todo el corte.**
- Jest y ESLint. Back: `pnpm lint && pnpm build && pnpm test && pnpm test:e2e`. Front: `pnpm lint && pnpm format:check && pnpm test && pnpm build`.
- Toda fecha "de hoy" se calcula con `localDateIn(user.timezone, clock.now())`. Ningún código llama a `new Date()`.
- Toda aleatoriedad se inyecta (función `random: () => number`), para que las pruebas sean deterministas.

---

## Back, parte R: reglas puras

Funciones sin base de datos ni Nest, con pruebas unitarias exhaustivas. La parte P las importa con estas firmas exactas.

**`src/common/game.config.ts`**

```ts
export const gameConfig = {
  session: { maxExercises: 15, maxRetriesPerWord: 1 },
  boxes: { min: 1, max: 5, intervalDays: { 1: 1, 2: 2, 3: 4, 4: 8, 5: 16 } },
  exerciseTypeByBox: { 1: 'choice', 2: 'choice', 3: 'write', 4: 'write', 5: 'write' },
  choice: { optionsCount: 4 },
  points: { choice: 10, write: 15, streakBonus: 20, streakEvery: 5, dailyBonus: 30 },
} as const;
```

**`src/common/clock/local-date.ts`** (se amplía): `addDays(date: string, days: number): string` sobre fechas `YYYY-MM-DD`.

**`src/review/review.rules.ts`**

- `nextBox(currentBox: number | null, isCorrect: boolean): number`: `null` es palabra nueva (cuenta como caja 1). Acierto sube una caja hasta 5; fallo vuelve a 1.
- `nextReviewOn(box: number, isCorrect: boolean, today: string): string`: acierto → `today + intervalDays[box]`; fallo → `today + 1`.

**`src/study/exercise.rules.ts`**

- `exerciseTypeForBox(box: number | null): 'choice' | 'write'`.
- `pickDistractors(target: WordLike, candidates: WordLike[], count: number, random): WordLike[]` con la prioridad del spec 4.2 (mismo tipo y nivel → mismo tipo → cualquiera), sin el propio objetivo y sin repetir `meaningEs` (ni con el objetivo ni entre sí). `WordLike = { id, meaningEs, partOfSpeech, cefrLevel }`.
- `shuffle<T>(items: T[], random): T[]` (Fisher–Yates, sin mutar).
- `normalizeAnswer(text: string): string`: minúsculas, recorta y colapsa espacios.
- `expectedWrittenAnswer(exampleEn: string): string`: el texto dentro de `{{…}}`.
- `blankExample(exampleEn: string): string`: reemplaza `{{…}}` por `____`.
- `isWriteAnswerCorrect(given: string, exampleEn: string): boolean`.
- `orderNewWordsByLevel<T extends { cefrLevel }>(words: T[], userLevel): T[]`: nivel del usuario, inmediatamente inferior, inmediatamente superior, resto; estable dentro de cada grupo.

**`src/study/points.rules.ts`**

- `pointsForAnswer({ type, isCorrect, isRetry, consecutiveCorrectBefore }): { base, streakBonus, total, consecutiveCorrectAfter }`:
  - reintento → todo 0 y `consecutiveCorrectAfter = consecutiveCorrectBefore`;
  - fallo → 0 y racha de sesión a 0;
  - acierto → base por tipo; si la nueva racha es múltiplo de 5, `streakBonus = 20`.

## Back, parte P: persistencia y API

### Entidades y migración `StudySessions`

Según spec 3.2, con nombres de índices legibles como en el corte 2 y sin decoradores ni `enum` de TypeScript en la migración:

- `user_words`: único (`user_id`, `word_id`); índice (`user_id`, `next_review_on`); `box` con check 1–5.
- `study_sessions`: `status` enum `session_status` (`open`, `completed`); `plan` JSONB; contadores; índice único parcial por `user_id` donde `status = 'open'`.
- `attempts`: `exercise_type` enum `exercise_type`; único (`session_id`, `exercise_id`).

Elemento del `plan`: `{ exerciseId, wordId, type, isNew, isRetry, optionWordIds?, answered }`.

### Servicios

- `review` (`ReviewService`): lee los repasos pendientes y aplica `nextBox`/`nextReviewOn` sobre `user_words` dentro de la transacción que recibe.
- `study` (`StudySessionsService`): armado (spec 4.1), lectura, respuesta y cierre. Usa `@CurrentUser()`.

### Endpoints

**`POST /api/v1/study-sessions`** cuerpo `{ topicId?: uuid }`.
- Si hay sesión `open`: `200` con ella (aunque se envíe otro `topicId`).
- Si no: arma la sesión (spec 4.1) y responde `201`.
- Sin repasos ni palabras nuevas: `409 NOTHING_TO_STUDY`. `topicId` inexistente: `404 TOPIC_NOT_FOUND`.

**`GET /api/v1/study-sessions/:id`** → `200` con la sesión; `404 SESSION_NOT_FOUND` si no existe o es de otro usuario.

Forma de la sesión (`StudySessionDto`):

```json
{
  "id": "uuid",
  "status": "open",
  "topicId": null,
  "startedAt": "2026-12-10T15:00:00.000Z",
  "completedAt": null,
  "progress": { "answered": 3, "total": 15, "consecutiveCorrect": 2, "pointsEarned": 35 },
  "exercises": [ "ExerciseDto…" ],
  "summary": null
}
```

`ExerciseDto` (unión por `type`; todos llevan `exerciseId`, `type`, `isNew`, `isRetry`, `answered`):

```json
{
  "exerciseId": "uuid", "type": "choice", "isNew": true, "isRetry": false, "answered": false,
  "word": { "id": "uuid", "term": "postpone", "partOfSpeech": "verb", "cefrLevel": "B1" },
  "prompt": { "exampleEn": "We had to postpone the meeting." },
  "options": [ { "id": "uuid", "text": "posponer" } ],
  "presentation": { "meaningEs": "posponer", "exampleEn": "We had to postpone the meeting.", "exampleEs": "Tuvimos que posponer la reunión." },
  "result": null
}
```

```json
{
  "exerciseId": "uuid", "type": "write", "isNew": false, "isRetry": false, "answered": false,
  "word": { "id": "uuid", "partOfSpeech": "noun", "cefrLevel": "B1" },
  "prompt": { "exampleEnWithBlank": "The ____ is on Friday.", "meaningEs": "fecha límite" },
  "result": null
}
```

- `exampleEn` va siempre sin llaves. En `write` no se envía `term`.
- `presentation` solo si `isNew` y no es reintento; en los demás casos es `null`.
- `options` solo en `choice` (4 opciones mezcladas, cuyo `id` es el id de la palabra); en `write` es `null`.
- `result` es `null` mientras no se responde; al responder es el `AnswerResultDto` (sin `sessionProgress` ni `retryExercise`).
- Orden: el del plan, con los reintentos al final en el orden en que se agregaron.

**`POST /api/v1/study-sessions/:id/answers`** cuerpo `{ exerciseId: uuid, answer: string }` (en `choice`, `answer` es el id de la opción).

`AnswerResultDto`:

```json
{
  "exerciseId": "uuid",
  "isCorrect": true,
  "answerGiven": "uuid-o-texto",
  "correctAnswer": "posponer",
  "word": { "id": "uuid", "term": "postpone", "meaningEs": "posponer", "exampleEn": "We had to postpone the meeting.", "exampleEs": "Tuvimos que posponer la reunión." },
  "points": { "base": 10, "streakBonus": 0, "total": 10 },
  "review": { "previousBox": null, "newBox": 2, "nextReviewOn": "2026-12-12" },
  "retryExercise": null,
  "sessionProgress": { "answered": 4, "total": 15, "consecutiveCorrect": 3, "pointsEarned": 45 }
}
```

- `correctAnswer`: el significado en `choice`; el texto esperado en `write`.
- `review.previousBox` es `null` para una palabra nueva. En un reintento, `review` es `null` y `points.total` es 0.
- `retryExercise`: el `ExerciseDto` agregado al final cuando se falla un ejercicio que no es reintento y la palabra aún no tiene reintento en la sesión; si no, `null`. Un reintento lleva `presentation: null`.
- `sessionProgress.total` incluye los reintentos agregados.
- Transacción única con la fila de la sesión bloqueada (`FOR UPDATE`): intento, `user_words` (se crea con `first_seen_on = hoy` si es nueva), plan y contadores de la sesión.
- Errores: `404 SESSION_NOT_FOUND`, `404 EXERCISE_NOT_FOUND`, `409 EXERCISE_ALREADY_ANSWERED`, `409 SESSION_ALREADY_COMPLETED`, `400 VALIDATION_ERROR` (incluye un `answer` vacío y, en `choice`, un id que no es una de las opciones).

**`POST /api/v1/study-sessions/:id/complete`** (versión básica).

```json
{
  "summary": {
    "pointsEarned": 215, "correctCount": 13, "wrongCount": 2, "newWords": 6,
    "missedWords": [ { "term": "deadline", "meaningEs": "fecha límite" } ]
  }
}
```

- Solo con todos los ejercicios respondidos: si no, `409 SESSION_NOT_FINISHED`.
- Marca `completed` y `completed_at`. Si ya estaba completada, devuelve el mismo resumen sin cambiar nada.
- `correctCount` y `wrongCount` no cuentan reintentos; `newWords` cuenta ejercicios con `isNew` que no son reintento; `missedWords` son las palabras falladas en su primer intento.
- `GET` de una sesión completada incluye `summary`.

### Pruebas de la parte P

- e2e del recorrido: crear (201) → volver a crear devuelve la misma (200) → responder `choice` correcto y `write` incorrecto → aparece el reintento al final → responder el reintento (0 puntos, caja sin cambio) → `complete` → `GET` con `summary`.
- e2e de reglas con `FakeClock`: palabra acertada no vuelve hasta su fecha; fallada vuelve mañana; cupo diario de 10 nuevas agotado; tema con menos palabras nuevas que cupos; orden de los repasos por atraso.
- e2e de errores: todos los de esta sección, más dos envíos simultáneos de la misma respuesta (uno 201 o 200, otro 409; puntos contados una vez) y `complete` dos veces.
- La respuesta nunca filtra la respuesta correcta en ejercicios sin responder (prueba explícita).

## Front, parte S: sesión de estudio

Tipos: los generados. Mientras el back no esté listo, un único archivo provisional `src/features/study/api-types.ts` escrito desde este plan, que se elimina antes del commit tras `pnpm gen:api`.

### Rutas y flujo

- Cabecera: nuevo enlace "Estudiar" (`/study`).
- `/study`: pantalla de inicio con "Empezar sesión". Al pulsar: `POST /study-sessions` y navegar a `/study/:sessionId` (si había una abierta, se retoma). `NOTHING_TO_STUDY` muestra "¡Estás al día!" con enlace a "Mi vocabulario".
- `/study/:sessionId`: carga la sesión con `GET` y continúa en el primer ejercicio sin responder. Si la sesión está completada, muestra el resumen.

### Pantalla de la sesión

- Barra superior: progreso (`respondidos / total`, que crece al agregarse reintentos), puntos de la sesión y racha de aciertos de la sesión.
- **Tarjeta de presentación** (palabras nuevas): término grande, tipo y nivel, significado, frase y traducción; botón "¡Entendido!" que pasa al ejercicio. No llama a la API.
- **Opción múltiple:** término y frase; cuatro botones grandes con los significados; se puede responder con las teclas 1–4.
- **Escritura:** frase con el hueco, pista en español y un campo de texto; "Comprobar" con Enter.
- **Corrección inmediata:** verde con "+10 ⭐" (y "¡Racha x5! +20" cuando aplique), o rojo con la respuesta correcta; muestra la frase completa con la palabra resaltada y su traducción; botón "Continuar" (Enter). Los reintentos se marcan con la etiqueta "Repaso" y dicen que no suman puntos.
- Animaciones breves al acertar (rebote de la tarjeta y puntos que suben) que respetan `prefers-reduced-motion`.
- **Final:** al responder el último ejercicio, botón "Terminar sesión" → `complete` → resumen básico: puntos, aciertos, fallos, palabras nuevas y lista de palabras falladas, con botones "Otra sesión" y "Mi vocabulario". (El corte 4 agrega nivel y racha.)

### Errores (spec 5.4)

- Si falla el envío, el ejercicio sigue en pantalla con lo elegido o escrito y un aviso con "Reintentar".
- `EXERCISE_ALREADY_ANSWERED`: recarga la sesión y continúa desde el estado del servidor.
- `SESSION_NOT_FOUND`: mensaje y enlace a `/study`.

### Pruebas (Jest + MSW)

Un handler de MSW con estado que simula una sesión pequeña (una palabra nueva `choice`, una `choice` de repaso, una `write`), para recorrer: presentación → elegir correcto → corrección y puntos → escribir mal → aparece reintento → responder reintento → terminar → resumen. Además: teclas 1–4 y Enter, error de red al responder (conserva la respuesta y reintenta), `EXERCISE_ALREADY_ANSWERED`, `NOTHING_TO_STUDY`, retomar una sesión a medias y abrir una sesión completada.

## Verificación final

1. Con el back y el front corriendo, una sesión nueva tiene 10 palabras nuevas (cupo diario) y se puede completar de punta a punta.
2. Fallar una palabra la hace reaparecer una vez al final, sin puntos.
3. Recargar a mitad de sesión retoma en el mismo ejercicio.
4. Al terminar, "Otra sesión" responde "¡Estás al día!" porque el cupo de nuevas se agotó y no hay repasos para hoy.
5. Lint, build y todas las pruebas en verde en ambos repos.
