# Corte 5.1: Progreso continuo

Fecha: 2026-12-15

**Estado: hecho** (2026-12-15). Back `78cdea6`, front `2dc61f2`. Lo que cambió respecto al diseño está en "Desviaciones", al final.

Corte añadido a la fase 5, antes de la fase 6 (Despliegue). Decisión del usuario: **"lo que ganas es tuyo"**.
- Cada respuesta se guarda al momento y sus puntos se acreditan en ese instante, en todos los módulos.
- La **racha cuenta desde la primera respuesta del día**, en cualquier ejercicio y **aunque sea incorrecta**: quien respondió una sola vez, practicó.
- Abandonar no quita nada de lo ganado: solo se pierde el bono de cierre.

## Objetivo

Antes, varios módulos sumaban los puntos al terminar (Gramática, Diálogos, Historias, Escuchar, Pronunciar y Supervivencia) y la racha y el bono diario solo llegaban al completar una sesión de estudio. Quien dejaba un ejercicio a medias perdía lo que había hecho. Ahora el progreso se acredita respuesta a respuesta y todo lo que se deja a medias se puede retomar con "Continuar".

## Reglas comunes

1. **Cada respuesta se guarda al momento** en todos los módulos. Gramática era el único que no lo hacía.
2. **Los puntos se acreditan por respuesta**, en cuanto se puntúa. Terminar suma **solo el bono de cierre** (sesión perfecta, final nuevo, primera aprobación…). Nada se cuenta dos veces.
3. **Racha y bono diario**: la primera respuesta puntuada del día, en cualquier módulo y en la zona horaria del usuario, actualiza la racha (`currentStreak`, `longestStreak`, `lastStudyOn`) y da el bono diario (`gameConfig.points.dailyBonus`, 30). Es idempotente dentro del mismo día.
4. **Los logros se evalúan cada vez que se acredita progreso**: en cada respuesta y al terminar. Un logro puede llegar en cualquier respuesta.
5. **Abandonar no pierde lo ganado.** No hace falta un job de vencimiento.
6. **"Continuar"** en todo lo que se puede dejar a medias.
7. **Anti-farmeo**: cada ítem o ejercicio puntúa como mucho una vez por partida (el servidor ya rechaza respuestas repetidas), y Pronunciar conserva su tope diario.

## `ProgressAwardService`

Módulo nuevo `src/progress-award/` (`ProgressAwardModule` importa `GamificationModule` y `AchievementsModule` y exporta el servicio).

```ts
export interface AwardOptions { activity?: boolean } // true por defecto

@Injectable() export class ProgressAwardService {
  award(manager: EntityManager, user: User, points: number,
        opts?: AwardOptions): Promise<ProgressUpdateDto>;
  current(manager: EntityManager, user: User): Promise<ProgressUpdateDto>;
}
```

- `award` se llama **dentro de la transacción del módulo**, con su `manager`, y **después** de escribir lo que cuenta para los logros (respuesta guardada, sesión terminada…). Bloquea `user_stats`; si es la primera actividad del día (`lastStudyOn` distinto de hoy en `user.timezone`) suma el bono diario y mueve la racha; suma `points` (los negativos cuentan como 0); recalcula el nivel y evalúa los logros.
- Una acción con 0 puntos (respuesta incorrecta, cierre sin bono) **también llama a `award`**: cuenta como actividad.
- `activity: false`: suma puntos y evalúa logros sin tocar la racha ni el bono diario.
- `current`: el progreso actual sin otorgar nada ni evaluar logros (`pointsAwarded` 0, `dailyBonus` 0, `streakExtended` false, `newAchievements` vacío). Sirve para respuestas idempotentes.
- `GamificationService.addPoints` sigue existiendo, pero los módulos ya no lo usan para sus respuestas.

`ProgressUpdateDto` (Swagger, todos obligatorios):

| Campo | Qué es |
|---|---|
| `pointsAwarded` | Puntos de esta acción, sin el bono diario |
| `dailyBonus` | 30 en la primera actividad del día; si no, 0 |
| `totalPoints` | Total tras la acción, bono incluido |
| `gameLevel` | Nivel de juego tras la acción |
| `currentStreak` | Racha tras la acción |
| `streakExtended` | `true` solo en la acción que movió la racha hoy |
| `newAchievements` | Logros desbloqueados en esta acción |

Toda respuesta de responder o de terminar gana `progress: ProgressUpdateDto`. Los campos que ya existían (`stats`, `newAchievements`, `pointsAwarded`…) se conservan y salen de `progress`; por ejemplo, `newAchievements === progress.newAchievements`.

## Por módulo

### Estudio

- `POST /study-sessions/:id/answers`: `AnswerResultDto` gana `progress`. La primera respuesta del día, aunque falle, trae `dailyBonus: 30` y `streakExtended: true`.
- `POST /study-sessions/:id/complete`: gana `progress` (`pointsAwarded` 0, `dailyBonus` 0, `streakExtended` false). **Ya no da racha ni bono diario**; sigue evaluando logros. Un complete repetido devuelve el estado actual con `newAchievements: []`.
- `GET /me/stats` y el panel reflejan la racha desde la primera respuesta, sin esperar a completar.

### Gramática

- `POST /grammar/attempts/:id/answers` (nuevo): guarda y corrige un ejercicio. Responde `GrammarAnswerResultDto` = `{ result, pointsAwarded (5 o 0), answered, total, attemptPoints, progress }`. Errores: 404 `GRAMMAR_ATTEMPT_NOT_FOUND`, 404 `EXERCISE_NOT_FOUND`, 409 `EXERCISE_ALREADY_ANSWERED`, 409 `GRAMMAR_ATTEMPT_SUBMITTED` y 400 `VALIDATION_ERROR` (`optionId` o `wordIds` inválidos).
- `GET /grammar/attempts/:id` (nuevo): el intento con lo ya respondido, para retomar. `GrammarAttemptDto` gana `status`, `results` y `attemptPoints`.
- `POST /grammar/lessons/:slug/attempts`: 201 con un intento nuevo, o **200 con el intento abierto** de esa lección si ya hay uno.
- `GET /grammar/lessons` y `GET /grammar/lessons/:slug` ganan `openAttemptId: string | null`.
- `POST /grammar/attempts/:id/submit` pasa a ser "terminar": el cuerpo es opcional (`{}`), calcula el puntaje con lo guardado, actualiza el mejor puntaje, desbloquea la siguiente lección y suma **solo el bono** de primera aprobación (20). Sigue aceptando `{ answers }` por compatibilidad: corrige solo los ejercicios sin respuesta guardada. Si falta alguno, 400 `VALIDATION_ERROR`. `GrammarAttemptResultDto` gana `attemptPoints` (aciertos más bono, lo que se muestra como "ganaste N") y `progress`.

### Diálogos e Historias

- `GET /dialogues`, `GET /dialogues/:slug`, `GET /stories` y `GET /stories/:slug` ganan `activeRunId: string | null`.
- `POST /dialogue-runs/:id/choices`: cada turno acredita sus puntos (5, 2 o 0) al instante. El turno final acredita en una sola llamada sus puntos más `summary.bonus` (10 la primera vez). Gana `progress`.
- `POST /story-runs/:id/answer`: acredita los puntos de la pregunta (0 si falla, que igual es actividad). Gana `progress`.
- `POST /story-runs/:id/decide`: la decisión que llega a un final acredita solo `summary.bonus` (10 si el final es nuevo, 0 si no). Gana `progress`, no nullable.
- `summary.points` (= `run.points`) queda solo para mostrar: ya está acreditado.

### Escuchar, Pronunciar y Supervivencia

- Panel: `dashboard.listening.activeSessionId` y `dashboard.pronunciation.activeSessionId` (`string | null`). Supervivencia ya tenía `openRunId` en `GET /survival`.
- **Escuchar**: `POST /listening/sessions/:id/answers` acredita 5 por `choose` y 8 por `dictation` correctos y gana `progress` (`ListeningAnswerResponseDto`). `complete` acredita solo el bono de sesión perfecta (10 o 0) y gana `progress`.
- **Pronunciar**: `POST /pronunciation/sessions/:id/attempts` gana `pointsAwarded` y `progress`. Un ítem acredita 5 (`excellent`) o 2 (`good`) la primera vez que puntúa y, si mejora, solo la diferencia; la misma calidad nunca se paga dos veces. El tope de 100 por día se aplica en cada acreditación: con el tope alcanzado `pointsAwarded` es 0, pero el intento cuenta como actividad. `complete` gana `progress` con 0 puntos y evalúa logros.
- **Supervivencia**: `POST /survival-runs/:id/answers` acredita 5 por acierto (0 por fallo, que igual es actividad) y gana `progress`. `pointsAwarded` pasa a ser lo acreditado en la partida hasta ahora (`score × 5`). Terminar o abandonar registra el récord y evalúa logros sin bono. `abandon` gana `progress` y no cuenta como actividad.

### Front

- `src/shared/progress/`: `useProgressUpdate()` invalida `['me','stats']` y `['dashboard']`, muestra el aviso "🔥 ¡Racha de N días!" (con "+30 bono diario" si lo hubo) cuando `streakExtended` y pasa `progress.newAchievements` a `useAchievementsReceived`. Se llama en el `onSuccess` de cada respuesta y de cada cierre, en todos los módulos.
- Gramática: "Comprobar" por ejercicio, con retroalimentación inmediata, y "Continuar" con `openAttemptId`.
- "Continuar" en Diálogos, Historias, Escuchar y Pronunciar.
- Los puntos de una partida se muestran como ya ganados; los resúmenes separan el bono de cierre.
- El resumen de Estudio ya no presenta la racha ni el bono diario como premio de completar.
- Tipos regenerados con `gen:api`: no quedan tipos provisionales.

## Desviaciones

- **Cuerpo de la respuesta de Gramática**: es el `GrammarAnswerDto` de siempre, `{ exerciseId, optionId? | wordIds? }`, no `{ exerciseId, answer }`. Los errores por campo de `/answers` usan `field: 'optionId'` o `'wordIds'`, sin el prefijo `answers[i].` que conserva `submit`.
- **Terminar Gramática sin respuestas nuevas** (`{}`) llama a `award` con `activity: false`: no mueve la racha ni da bono diario. Con respuestas en el cuerpo (modo compatible) sí cuenta como actividad.
- **Una decisión intermedia de una historia no es actividad**: no se puntúa, y su `progress` sale de `current()`. Solo la decisión que llega a un final llama a `award`.
- **Pronunciar guarda un registro `awards`** dentro del jsonb `items` de la sesión (lo acreditado a cada ítem por día) para llevar el tope y la mejora de calidad, **sin migración**. Las sesiones de antes del corte no lo tienen. Su `complete` no tiene bono: `progress.pointsAwarded` es 0.
- **Supervivencia paga 5 por acierto** al instante. Una partida abierta desde antes del 5.1 no había acreditado nada: al terminar o abandonar se le paga lo que se le debe (`survivalOwedPoints`), así que el total de cualquier partida sigue siendo `score × 5`.
- **Completar Estudio ya no da bono diario ni racha.** El `summary` conserva su forma: `dailyBonus` siempre 0, `pointsEarned` = solo los puntos de las respuestas, `streakBefore === streakAfter` = la racha actual e `isNewStreakRecord` siempre false. Los resúmenes viejos guardados conservan sus valores.
- **Migración `1797020000000-GrammarAnswers`**: no agrega columnas (las respuestas caben en el jsonb `exercises`, con un `outcome` por ejercicio). Solo crea el índice único parcial `grammar_attempts_user_id_lesson_id_open_key` (un intento abierto por usuario y lección, `WHERE status = 'open'`) y antes borra los intentos abiertos duplicados, que estaban vacíos (antes del 5.1 todo se guardaba al enviar), dejando el más reciente. El `down` solo quita el índice.
- **Front**:
  - Gramática ya no tiene "Anterior": cada ejercicio se comprueba y queda guardado.
  - Si hay algo abierto, la introducción (la explicación de la lección, la portada de cada diálogo e historia) y las páginas de inicio de Escuchar y Pronunciar muestran "Continuar" y, al lado, "Empezar de nuevo" o "Empezar otra", que abandona lo abierto. Las listas de Diálogos e Historias también enlazan "Continuar".

## Pruebas

- Back: 791 unitarias y 430 e2e.
- Front: 610 pruebas.
