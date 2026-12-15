# Plan de implementación, corte 13: Pronunciar

Fecha: 2026-12-15
Spec: `docs/specs/2026-12-15-fase-4-design.md`, "Algoritmo de puntaje de pronunciación" y "Corte 13: Pronunciar". Se apoya en el corte 12: `2026-12-15-corte-12-escuchar.md` (normalización del back y capa de voz del front).

## Objetivo

El usuario escucha un modelo, lo dice en voz alta y recibe un puntaje palabra por palabra calculado por el back a partir de lo que reconoció el navegador. Además, en los diálogos puede decir su respuesta en lugar de hacer clic.

## Convenciones

- Rama `develop`. **Un commit por repositorio para todo el corte**; los docs van en un commit aparte.
- Jest y ESLint, nunca Vitest ni oxlint.
- Se reutiliza lo del corte 12: `src/common/speech/` en el back y `src/shared/speech/` (`MicButton`, `SpeakButton`, mocks) en el front.
- Back y front en paralelo (ver "Proceso en paralelo").

---

## Back

### B1. Puntaje (`src/common/speech/score.ts`)

- `scorePronunciation(target, alternatives)`: LCS sobre los tokens normalizados del corte 12, mejor alternativa (empate: la primera), `score` redondeado a 2 decimales, `quality` con los umbrales de `gameConfig.pronunciation` y `words` sobre las palabras originales del objetivo.
- `score.spec.ts` con todos los ejemplos de la spec, empates, umbrales exactos, contracciones (`I'm`), números y puntuación pegada. Estos casos se copian tal cual a la prueba del front (F2).

### B2. Migración `1797000000000-Pronunciation`

- Tabla `pronunciation_sessions` con las columnas de "Datos" de la spec, FK a `users` con `ON DELETE CASCADE` e índices `user_id` + `status` y `user_id` + `completed_on`.
- Entidad `src/pronunciation/pronunciation-session.entity.ts`; se registra en `entities.ts` y la migración en `migrations.ts`.
- Se prueba up/down en `fluento-db-test` dentro de una transacción con rollback antes de registrarla.

### B3. Reglas puras (`src/pronunciation/pronunciation.rules.ts`)

- `pickItems(words, dialogueLines, level, random)`: 5 palabras y 3 frases de 3 a 8 palabras (ejemplos del vocabulario y líneas `best` de los diálogos), sin repetir, con relleno del nivel inferior.
- `applyAttempt(item, result)`: agrega el intento, actualiza el mejor y `attemptsLeft`.
- `itemPoints(bestQuality)` y `cappedPoints(earned, awardedToday, cap)`.
- Se agrega `gameConfig.pronunciation` en `src/common/game.config.ts`.

### B4. Errores

- En `error-code.ts`: `PRONUNCIATION_SESSION_NOT_FOUND`, `PRONUNCIATION_SESSION_FINISHED` y `PRONUNCIATION_NO_ATTEMPTS_LEFT`.
- `src/pronunciation/pronunciation.errors.ts` con los `AppError` (404, 409, 409) y el `ValidationError` de `itemId` ajeno.

### B5. DTOs y validación

- `CreateAttemptDto { itemId, alternatives }` con `class-validator`: arreglo de 1 a 5 cadenas no vacías de máximo 200 caracteres (`@ArrayMinSize`, `@ArrayMaxSize`, `@IsString({ each: true })`, `@IsNotEmpty({ each: true })`, `@MaxLength(200, { each: true })`).
- `PronunciationSessionDto`, `PronunciationItemDto`, `PronunciationAttemptResultDto` y el DTO de `complete`, como en la spec.

### B6. Servicio (`src/pronunciation/pronunciation.service.ts`)

- **Crear:** abandona la sesión activa, elige los ítems y guarda.
- **Intentar**, en una transacción y con la sesión bloqueada:
  - 409 si la sesión no está activa, o si el ítem no tiene intentos o está saltado;
  - 400 si el ítem no es de la sesión;
  - puntúa, guarda el intento y responde.
- **Saltar:** marca `skipped`; conserva el mejor intento.
- **Completar:**
  - calcula los puntos ganados;
  - lee los puntos ya otorgados hoy (suma de `points_awarded` con `completed_on` = día local de `CLOCK`);
  - aplica el tope, suma con `addPoints`, guarda `completed_on`, `points_earned`, `points_awarded`, `cap_reached` y `excellent_count`;
  - evalúa logros y arma el `summary`.
- **Obtener:** para retomar.
- No toca la racha ni `user_words`.

### B7. Endpoints (`src/pronunciation/pronunciation.controller.ts`)

- `POST /pronunciation/sessions`, `GET /pronunciation/sessions/:id`, `POST /pronunciation/sessions/:id/attempts`, `POST /pronunciation/sessions/:id/items/:itemId/skip` y `POST /pronunciation/sessions/:id/complete`, con Swagger completo.
- `PronunciationModule` registrado en `app.module.ts`. Necesita leer `words` y `dialogues` (repositorios de solo lectura).

### B8. Logros

- Nuevas métricas: sesiones de Pronunciar completadas, sesiones con al menos un ítem `good` o `excellent` e ítems `excellent` en total.
- Se agregan `pronunciation-first`, `pronunciation-excellent-50` y `pronunciation-sessions-10`; el catálogo queda en **32**.

### B9. Panel

- `dashboard.pronunciation: { sessionsCompleted, excellentTotal }`.

### B10. Pruebas

- **Unitarias:** B1 y B3 (selección 5 + 3, largo de las frases, relleno del nivel inferior, intentos, puntos y tope con varios saldos).
- **E2E** (`test/pronunciation.e2e-spec.ts`), con el candado de la base de pruebas:
  - sesión completa con `excellent`, `good` y `retry`;
  - 3 intentos como máximo, el cuarto da 409; cuenta el mejor aunque el último sea peor;
  - saltar y luego intentar da 409;
  - alternativas inválidas (0, 6, cadena vacía, más de 200 caracteres) dan 400; `itemId` ajeno da 400;
  - 409 en una sesión completada; crear una nueva abandona la anterior;
  - tope diario: varias sesiones el mismo día llegan a 100 y `capReached`; al día siguiente (moviendo `CLOCK`) vuelve a sumar;
  - que no cambien la racha ni `user_words`;
  - los 3 logros, el catálogo en 32 y el panel.

---

## Front

### F1. Puntaje en el cliente (`src/shared/speech/score.ts`)

- Copia del algoritmo del back (normalización, LCS, calidad y `words`), sin dependencias.
- Un comentario en la cabecera dice que el back es la fuente de verdad y que cualquier cambio se hace en los dos lados.

### F2. Pruebas del puntaje

- `score.test.ts` con los mismos casos que `score.spec.ts` del back.

### F3. Navegación y rutas

- "Pronunciar" (`/pronunciation`) en `nav-items.ts` con un icono SVG de micrófono, y la ruta en `routes.tsx`.

### F4. Página Pronunciar (`src/features/pronunciation/`)

- `PronunciationPage.tsx`: inicio, "Empezar" y "Continuar" (retoma con `GET`); sin reconocimiento, el aviso de la spec y un enlace a Escuchar.
- `PronunciationItem.tsx`: texto grande y `textEs`, 🔊 y 🐢 con `SpeakButton`, 🎤 con `MicButton` que envía las alternativas, y "No puedo hablar ahora".
- `PronunciationResult.tsx`: palabras coloreadas (verde/rojo, con icono o tachado), la calidad, "Lo que entendí: …", "Intentar de nuevo (quedan N)" y "Siguiente".
- `PronunciationSummary.tsx`: conteo por calidad, puntos, mensaje de tope diario, logros nuevos, "Otra sesión" y "Volver al panel". Invalida estadísticas, panel y logros.
- Estado en un reductor puro con pruebas.

### F5. 🎤 en los diálogos

- En la pantalla de la conversación, un 🎤 "Di tu respuesta" junto a las 3 opciones, solo si hay reconocimiento.
- Puntúa las alternativas contra las 3 opciones con `score.ts`; resalta la mejor si llega a 0.6 y espera la confirmación con un clic; si ninguna llega, "No reconocí ninguna opción".
- No cambia la API de los diálogos.

### F6. Panel

- Tarjeta "Pronunciar" en `DashboardPage.tsx` con sesiones completadas e ítems excelentes; se actualizan los fixtures del panel.

### F7. Pruebas

- Pronunciar con los mocks de voz: intento con palabras coloreadas, reintentos hasta agotar, saltar, resumen con y sin tope, retomar, sin soporte, errores del micrófono.
- Diálogos: el 🎤 resalta la opción y exige confirmar; ninguna opción reconocida; sin soporte no aparece.
- Tarjeta del panel.

### F8. Verificación visual

- Con datos simulados: `/pronunciation` (ítem, escuchando, resultado con palabras coloreadas, resumen con tope), el 🎤 en un diálogo y la tarjeta del panel.
- 360, 768, 1280 y 1920 px, claro y oscuro, sin desplazamiento horizontal.

---

## Proceso en paralelo

1. El back y el front arrancan a la vez con el contrato de la spec.
2. El front escribe los tipos provisionales en `src/features/pronunciation/api-types.ts`, con casts marcados `Provisional (fase 4)`.
3. Cuando el back esté listo, se corre `pnpm gen:api` contra el back levantado en un puerto propio y **se borra el archivo provisional antes del commit**.
4. Las diferencias de contrato se corrigen en el back.

## Hecho cuando

1. Se completa una sesión de 8 ítems (5 palabras y 3 frases): cada intento devuelve el puntaje, la calidad y las palabras coloreadas; hay 3 intentos como máximo y cuenta el mejor.
2. "No puedo hablar ahora" salta el ítem.
3. Los puntos se suman al completar y nunca pasan de 100 por día local; el resumen avisa cuando se alcanza el tope.
4. Recargar a mitad de la sesión la retoma.
5. En los diálogos, decir una opción la resalta y se confirma con un clic; sin reconocimiento, el 🎤 no aparece.
6. Los casos de prueba del puntaje son los mismos en back y front, y pasan en los dos.
7. Aparecen los 3 logros nuevos; el catálogo muestra 32. El panel muestra la tarjeta "Pronunciar".
8. Capturas sin desplazamiento horizontal de 320 a 1920 px, en claro y oscuro.
9. Back: `pnpm lint && pnpm test && pnpm test:e2e && pnpm build` en verde. Front: `pnpm lint && pnpm format:check && pnpm test && pnpm build` en verde, sin el archivo de tipos provisional.

## Desviaciones al implementar

Implementado en back `src/pronunciation` y `src/common/speech/score.ts`, y en front `src/features/pronunciation`, `src/shared/speech/score.ts` y los diálogos. Cambios respecto al spec y a este plan:

- **Error nuevo** `PRONUNCIATION_NO_CONTENT` (409): `POST /pronunciation/sessions` sin ningún contenido. Con contenido escaso, la sesión puede tener menos de 8 ítems: completa con el nivel inferior (y los de más abajo) y, como último recurso, con los superiores.
- **Normalización duplicada:** `score.ts` tiene su propia normalización y Escuchar sigue usando `normalizeListeningText` (`src/listening/listening.rules.ts`). Hay que unirlas más adelante.
- **Migración:** `pronunciation_sessions` agrega un índice único parcial `pronunciation_sessions_user_id_active_key` (una sola sesión activa), además de los índices `user_id` + `status` y `user_id` + `completed_on`.
- **Campos extra en los DTO**, que no rompen el contrato:
  - `PronunciationItemDto` agrega `bestWords` (las palabras marcadas del mejor intento, para retomar).
  - `PronunciationAttemptResultDto` agrega `itemId` y `bestScore`.
  - En el resumen, `skipped` cuenta los ítems sin ningún intento; un ítem saltado después de intentar cuenta por su mejor calidad.
- **El tope diario** se cuenta por el día local del usuario (`CLOCK` + `users.timezone`).
- **Resumen al recargar:** el back no guarda el resumen, así que al recargar una sesión ya completada la página muestra "Sesión terminada" con un enlace a `/pronunciation`, sin el resumen.
- **Retomar:** como en Escuchar, solo por la URL (`/pronunciation/:sessionId`); el inicio no ofrece "Continuar".
- **Archivos del front:** la página se partió en `PronunciationStartPage` (`/pronunciation`) y `PronunciationSessionPage` (`/pronunciation/:sessionId`), con `PronunciationItemCard`, `AttemptResult` y `PronunciationSummary`. El 🎤 de los diálogos está en `SayYourAnswer.tsx` y `spoken-choice.ts`.
- **Pruebas:** las e2e necesitan `pnpm test:e2e --testTimeout=60000` en una máquina cargada. Los errores previos de `tsc` en `src/dialogues/dialogues.rules.spec.ts` y `src/stories/stories.rules.spec.ts` (tipos literales) siguen ahí; no afectan a Jest. Al cerrar la fase: back 580 unitarias y 281 e2e; front 487.
