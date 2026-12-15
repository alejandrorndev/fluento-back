# Plan de implementación, corte 12: Escuchar

Fecha: 2026-12-15
Spec: `docs/specs/2026-12-15-fase-4-design.md`, "La Web Speech API", "Capa de voz común", "Algoritmo de puntaje de pronunciación" (solo la normalización) y "Corte 12: Escuchar". Sigue los patrones de los cortes 10 y 11.

## Objetivo

Fluento lee en voz alta los textos en inglés de la app con la voz del navegador, y el usuario practica el oído en la sección Escuchar: elige la palabra que oyó y escribe dictados cortos. Se construye además la capa de voz común (síntesis, reconocimiento y ajustes) que usa el corte 13.

## Convenciones

- Rama `develop`. **Un commit por repositorio para todo el corte**; los docs van en un commit aparte.
- Jest y ESLint, nunca Vitest ni oxlint.
- Se reutiliza lo de los cortes anteriores: ids opacos con `RANDOM`, servicio transaccional con la fila bloqueada, `GamificationService.addPoints`, evaluación de logros al terminar y el patrón de retomar con `GET`.
- Back y front en paralelo (ver "Proceso en paralelo").

---

## Back

### B1. Normalización y comparación de texto (`src/common/speech/`)

- `normalize.ts`: `normalizeSpeech(text): string[]` (tokens) y `normalizedText(text): string`, con las reglas de la spec (minúsculas, apóstrofos, contracciones, puntuación, guiones, números 0–20).
- `levenshtein.ts`: distancia de edición entre dos cadenas.
- Pruebas: `normalize.spec.ts` y `levenshtein.spec.ts`. Se escriben aquí porque el corte 13 agrega el puntaje LCS sobre la misma normalización.

### B2. Migración `1796990000000-Listening`

- Tabla `listening_sessions` con las columnas de "Datos" de la spec, FK a `users` con `ON DELETE CASCADE` e índice `user_id` + `status`.
- Entidad `src/listening/listening-session.entity.ts`; se registra en `entities.ts` y la migración en `migrations.ts`.
- Se prueba up/down en `fluento-db-test` dentro de una transacción con rollback antes de registrarla.

### B3. Reglas puras (`src/listening/listening.rules.ts`)

- `pickWords(studied, levelWords, today, random)`: primero las de repaso (`next_review_on` ≤ hoy), luego las demás estudiadas, luego las del nivel; sin repetir; 10 o error.
- `pickDistractors(word, pool, random)`: 3 términos del mismo nivel, de preferencia del mismo tema, con texto normalizado distinto al correcto y entre sí.
- `dictationText(word)`: el ejemplo si tiene ≤ `dictationMaxWords` palabras; si no, el término.
- `gradeDictation(expected, text)`: `{ correct, almost }` con la tolerancia `floor(largo / typoCharsPerEdit)`.
- `sessionPoints(items)`: puntos por tipo y bono perfecto.
- Se agrega `gameConfig.listening` en `src/common/game.config.ts`.

### B4. Errores

- En `src/common/errors/error-code.ts`: `LISTENING_SESSION_NOT_FOUND`, `LISTENING_SESSION_FINISHED`, `LISTENING_ITEM_ALREADY_ANSWERED` y `LISTENING_NOT_ENOUGH_WORDS`.
- `src/listening/listening.errors.ts` con los `AppError` (404, 409, 409, 409) y los `ValidationError` de `itemId` y `optionId` ajenos.

### B5. Servicio (`src/listening/listening.service.ts`)

- **Crear:** abandona la sesión activa, elige las palabras, arma 6 `choose` y 4 `dictation` mezclados, genera los ids opacos y guarda.
- **Responder**, en una transacción y con la sesión bloqueada:
  - 409 si la sesión no está activa o el ítem ya tiene respuesta;
  - 400 si el ítem o la opción no son de la sesión, o si llega `text` en un `choose` (o `optionId` en un `dictation`);
  - guarda la respuesta y devuelve `{ correct, almost, expected, pointsAwarded, feedbackEs? }`.
- **Completar:** calcula los puntos, los suma con `addPoints`, marca `completed`, evalúa logros y arma el `summary`.
- **Obtener:** devuelve la sesión con las respuestas ya dadas, para retomar. Nunca incluye cuál es la opción correcta de un ítem sin responder.
- No toca la racha ni `user_words`.

### B6. Endpoints (`src/listening/listening.controller.ts`)

- `POST /listening/sessions`, `GET /listening/sessions/:id`, `POST /listening/sessions/:id/answers` y `POST /listening/sessions/:id/complete`, como en la spec, con Swagger completo y los DTOs en `src/listening/dto/`.
- `ListeningModule` registrado en `app.module.ts`.

### B7. Logros

- Nuevas métricas en `achievements.rules.ts`: sesiones de Escuchar completadas, sesiones perfectas y dictados correctos.
- Se agregan `listening-first`, `listening-perfect` y `dictation-50` a `achievements.catalog.ts`; el catálogo queda en **29**.
- `newAchievements` solo en `complete`.

### B8. Panel

- `dashboard.listening: { sessionsCompleted, bestScore }` en `src/progress/` (DTO, servicio y reglas).

### B9. Pruebas

- **Unitarias:** B1 y B3 (prioridad de repaso, relleno por nivel, `LISTENING_NOT_ENOUGH_WORDS`, distractores distintos, dictado con ejemplo largo y corto, `almost` en los límites, puntos y bono).
- **E2E** (`test/listening.e2e-spec.ts`), con el candado de la base de pruebas:
  - sesión completa con 10/10 (bono) y con errores;
  - 6 `choose` y 4 `dictation`; las opciones no revelan la correcta;
  - dictado exacto, `almost` y vacío;
  - 409 al responder dos veces, al usar una sesión completada y sin contenido;
  - 400 con `itemId` u `optionId` ajenos y con el campo que no corresponde;
  - crear una nueva abandona la anterior sin puntos;
  - retomar con `GET`;
  - que no cambien la racha ni `user_words`;
  - los 3 logros, el catálogo en 29 y el panel.

---

## Front

### F1. Mocks de voz (`src/test/speech-mocks.ts`)

- `installSpeechSynthesisMock({ voices })`: `getVoices`, `voiceschanged`, `speak`/`cancel` con eventos `start` y `end`, y `speaking`.
- `installSpeechRecognitionMock()`: devuelve un controlador para emitir resultados intermedios y finales, errores y `end`.
- `uninstallSpeechMocks()` y la opción de simular "sin soporte".

### F2. Síntesis (`src/shared/speech/`)

- `speech-prefs.ts`: leer y guardar `fluento.speech`, con valores por defecto y tolerancia a valores corruptos.
- `voices.ts`: carga de voces con `voiceschanged` y espera máxima; elección de voz según la spec.
- `speak.ts`: `speak(text, { rate? })`, que cancela lo anterior.
- `useSpeech()`: hook con `supported`, `ready`, `speaking`, `speak` y `cancel`.
- `SpeakButton.tsx`: 🔊 con `aria-label` "Escuchar: <texto>", estado "sonando" y opción `slow` (🐢).

### F3. Reconocimiento (`src/shared/speech/`)

- `recognizer.ts`: envoltorio con `lang` del acento, `interimResults`, `maxAlternatives: 5`, una frase y tiempo máximo de 8 s; estados y errores de la spec; resultado `{ alternatives }` sin vacíos ni repetidos.
- `useRecognizer()`: hook con `state`, `interim`, `error`, `start` y `stop`.
- `MicButton.tsx`: 🎤 grande, "Escuchando…", mensajes de error en español, aviso de privacidad una sola vez y el aviso de "sin soporte".
- Lo usa el corte 13; aquí solo se prueba.

### F4. Ajustes de voz

- `VoiceSettings.tsx`: acento, voz (con "Automática"), velocidad y "Probar".
- Ubicación según el shell: página `/settings` o la hoja "Más". Se decide al implementar y se anota en "Desviaciones".

### F5. 🔊 en las pantallas existentes

- Estudiar (término y ejemplo; en los ejercicios de escribir en inglés, después de responder), Mis palabras, Gramática (ejemplos), Diálogos (líneas del personaje y opciones), Historias (párrafos sin marcadores y término del glosario) y Supervivencia (término, después de responder si revela la respuesta).

### F6. Navegación y rutas

- "Escuchar" (`/listening`) en `nav-items.ts` con un icono SVG de auriculares, y la ruta en `routes.tsx`.

### F7. Página Escuchar (`src/features/listening/`)

- `ListeningPage.tsx`: inicio, "Empezar" y "Continuar" si hay una sesión activa (el id se recuerda en `localStorage` y se retoma con `GET`).
- `ChooseItem.tsx`: audio al aparecer, 🔊, 🐢, 4 opciones con teclas 1–4 y feedback.
- `DictationItem.tsx`: 🔊, 🐢, campo de texto con Enter, "No lo entendí" y feedback con `almost`.
- `ListeningSummary.tsx`: aciertos, puntos, bono, logros nuevos, "Otra sesión" y "Volver al panel". Invalida estadísticas, panel y logros.
- Estado en un reductor puro con pruebas.
- Sin síntesis de voz: el aviso de la spec, sin crear sesión.

### F8. Panel

- Tarjeta "Escuchar" en `DashboardPage.tsx` con sesiones completadas y mejor resultado n/10; se actualizan los fixtures del panel.

### F9. Pruebas

- Preferencias y elección de voz; `SpeakButton` (oculto sin voces, cancela lo anterior, "sonando").
- `recognizer` y `MicButton`: cada estado y error, tiempo máximo con temporizadores falsos, aviso de privacidad una sola vez, sin soporte.
- Ajustes de voz: cambiar acento, voz y velocidad, y "Probar".
- Escuchar: `choose` con teclado, dictado con Enter y "No lo entendí", `almost`, resumen, retomar, sin síntesis.
- Tarjeta del panel y al menos una pantalla existente con 🔊.

### F10. Verificación visual

- Con datos simulados: `/listening` (inicio, `choose`, dictado con feedback y resumen), los ajustes de voz y la tarjeta del panel.
- 360, 768, 1280 y 1920 px, claro y oscuro, sin desplazamiento horizontal.

---

## Proceso en paralelo

1. El back y el front arrancan a la vez con el contrato de la spec.
2. El front escribe los tipos provisionales en `src/features/listening/api-types.ts`, con casts marcados `Provisional (fase 4)`.
3. Cuando el back esté listo, se corre `pnpm gen:api` contra el back levantado en un puerto propio y **se borra el archivo provisional antes del commit**.
4. Las diferencias de contrato se corrigen en el back.

## Hecho cuando

1. El 🔊 suena en las seis pantallas con la voz y la velocidad elegidas, y se oculta sin voces en inglés.
2. Los ajustes de voz se guardan en `fluento.speech` y sobreviven a una recarga.
3. Se completa una sesión de Escuchar de 10 ítems (6 + 4); el dictado acepta `almost`; los puntos se suman al completar y 10/10 da +10.
4. Responder dos veces da 409, y una sesión nueva abandona la anterior.
5. Recargar a mitad de la sesión la retoma.
6. Aparecen los 3 logros nuevos; el catálogo muestra 29. El panel muestra la tarjeta "Escuchar".
7. `MicButton` y el reconocedor están probados con mocks, aunque todavía no los use ninguna pantalla.
8. Capturas sin desplazamiento horizontal de 320 a 1920 px, en claro y oscuro.
9. Back: `pnpm lint && pnpm test && pnpm test:e2e && pnpm build` en verde. Front: `pnpm lint && pnpm format:check && pnpm test && pnpm build` en verde, sin el archivo de tipos provisional.

## Desviaciones al implementar

Implementado en back `src/listening` y front `src/features/listening` y `src/shared/speech`. Cambios respecto al spec y a este plan:

- **Normalización duplicada:** no hay `normalize.ts` en `src/common/speech/`. El dictado usa `normalizeListeningText` en `src/listening/listening.rules.ts`, y el corte 13 agregó su propia normalización en `src/common/speech/score.ts`. Hay que unirlas más adelante. `levenshtein.ts` sí quedó en `src/common/speech/`.
- **Migración:** `listening_sessions` agrega `item_count` y un índice único parcial `listening_sessions_user_id_active_key` (una sola sesión activa por usuario), además del índice `user_id` + `status`.
- **Campos extra en los DTO**, que no rompen el contrato:
  - `ListeningSessionDto` agrega `correctCount`, `total` y `summary` (`null` salvo en una sesión `completed`).
  - `ListeningAnswerResultDto` agrega `itemId`, `correctOptionId` (`null` en dictado), `term`, `meaningEs`, `optionId` y `text`. `feedbackEs` solo llega en `almost`.
  - `ListeningSummaryDto` agrega `chooseTotal`, `dictationTotal`, `almostCount` y `pointsAwarded` (`points + perfectBonus`).
  - `GET /listening/sessions/:id` da 400 `VALIDATION_ERROR` si el id no es un uuid.
- **Ajustes de voz:** van en una página nueva `/settings` ("Ajustes", última entrada de `nav-items.ts`; en el celular queda en la hoja "Más"), con el panel Voz.
- **Archivos del front:** la capa de voz quedó en `synthesis.ts`, `preferences.ts`, `useSpeak.ts`, `SpeakButton.tsx`, `recognition.ts`, `useSpeechRecognition.ts` y `MicButton.tsx`, en lugar de los nombres de F2 y F3. La página se partió en `ListeningStartPage` (`/listening`) y `ListeningSessionPage` (`/listening/:sessionId`), y la tarjeta del panel quedó en `src/features/dashboard/ListeningCard.tsx`. `SpeakButton` usa un ícono SVG de altavoz en vez del emoji.
- **Retomar:** solo por la URL (`/listening/:sessionId`). El inicio no recuerda la sesión activa en `localStorage` ni ofrece "Continuar".
- **Pruebas:** las e2e necesitan `pnpm test:e2e --testTimeout=60000` en una máquina cargada. `tsc` muestra errores previos de tipos literales en `src/dialogues/dialogues.rules.spec.ts` y `src/stories/stories.rules.spec.ts`; no afectan a Jest.
