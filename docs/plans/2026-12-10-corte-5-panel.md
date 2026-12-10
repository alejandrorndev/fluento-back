# Plan de implementación, corte 5: panel

Fecha: 2026-12-10
Spec: `docs/specs/2026-12-10-fase-0-1-design.md`, secciones 2.3, 5.1 (`/dashboard`, `/topics`, `/words`) y fila 5 de la sección 8. Cierra las fases 0 y 1.

## Objetivo

La pantalla de inicio es un panel con el progreso del usuario y lo que toca hoy, con selector de tema antes de estudiar. "Mi vocabulario" muestra en qué caja está cada palabra. El mensaje de récord de racha es exacto.

## Convenciones

- Rama `develop`. **Un commit por repositorio para todo el corte.**
- Jest y ESLint, con las verificaciones de siempre. "Hoy" con la zona del usuario.

---

## Back

### P1. `GET /api/v1/dashboard`

```json
{
  "user": { "name": "Estudiante", "cefrLevel": "B1" },
  "stats": { "totalPoints": 420, "gameLevel": 3, "pointsForCurrentLevel": 400, "pointsForNextLevel": 900, "currentStreak": 4, "longestStreak": 9, "studiedToday": false },
  "today": {
    "dueReviews": 12,
    "newWordsAvailable": 10,
    "openSessionId": null,
    "nextReviewOn": null
  },
  "vocabulary": { "total": 300, "started": 85, "mastered": 12 }
}
```

- `stats`: la misma forma y cálculo que `GET /me/stats` (reutilizar el servicio, sin duplicar lógica).
- `today.dueReviews`: palabras con `next_review_on <= hoy`.
- `today.newWordsAvailable`: `min(cupo diario restante, palabras nunca vistas)`.
- `today.openSessionId`: id de la sesión abierta o `null`.
- `today.nextReviewOn`: si `dueReviews` es 0, la fecha del próximo repaso (la menor `next_review_on` futura) o `null` si no hay ninguno; si `dueReviews` > 0, `null`.
- `vocabulary.started`: filas de `user_words`; `mastered`: las que están en caja 5.

### P2. Progreso en `/topics` y `/words`

- `GET /topics`: cada tema agrega `startedWords` (palabras del tema con fila en `user_words` del usuario).
- `GET /words`: cada elemento agrega `progress`: `{ box, nextReviewOn, correctCount, wrongCount }` o `null` si nunca se estudió.
- `GET /words` acepta el filtro `box`: `1`–`5` o `new` (sin fila en `user_words`). Inválido → `400 VALIDATION_ERROR`.

### P3. Récord de racha exacto

- El resumen de sesión agrega `isNewStreakRecord: boolean`: verdadero solo si `streakAfter` supera el `longestStreak` que había antes de completar (empatar no cuenta).
- Se guarda dentro del `summary` JSONB. Los resúmenes guardados sin ese campo se leen como `false`.

### P4. Pruebas

- e2e de `/dashboard`: usuario nuevo (0 repasos, 10 nuevas, sin sesión, `nextReviewOn` nulo); con sesión abierta; tras completar la sesión del día (0 nuevas, `nextReviewOn` igual a la fecha del primer repaso); con `FakeClock` al día siguiente (repasos pendientes de las falladas); conteos de `started` y `mastered`.
- e2e de `startedWords`, `progress` y el filtro `box` (incluido `new` e inválido).
- `isNewStreakRecord`: primera racha (1 > 0 → verdadero), empatar el récord → falso, superarlo → verdadero.

## Front

Tipos: los generados; si el back no está listo, archivo provisional único `src/features/dashboard/api-types.ts` más intersecciones marcadas en los `api.ts` existentes, que se eliminan antes del commit.

### F1. Panel en `/`

- La pantalla de estado del sistema se mueve a `/status` (con un enlace discreto "Estado del sistema" al pie de la página).
- Saludo con el nombre y el nivel MCER.
- Tarjetas de juego: 🔥 racha (con récord), ⭐ puntos y `LevelProgress`.
- Tarjeta "Hoy":
  - con sesión abierta: "Tienes una sesión a medias" y botón "Continuar" → `/study/:id`;
  - con repasos o nuevas disponibles: "N repasos y M palabras nuevas te esperan", selector de tema y botón "Estudiar ahora";
  - sin nada: "¡Estás al día!" y "Tu próximo repaso es el <fecha en español>" (o, si no hay, invitación a esperar al cupo de mañana), con enlace a "Mi vocabulario";
  - si ya estudió hoy, una marca "✅ Meta de hoy cumplida".
- Progreso del vocabulario: barras o anillos de empezadas y dominadas sobre el total.
- Estados de carga y error como en el resto.

### F2. Selector de tema

- Componente reutilizable `TopicPicker`: chips "Todos" más los temas por categoría, cada uno con `startedWords/totalWords`.
- Se usa en la tarjeta "Hoy" y en `/study`. El tema elegido se envía como `topicId` al crear la sesión. Si había una sesión abierta, se retoma esa (el back ignora el tema) y el front lo avisa.

### F3. Mi vocabulario con progreso

- Cada tarjeta muestra su estado: "Nueva" o "Caja N" con cinco puntos de progreso, "Dominada" en la caja 5, y la fecha del próximo repaso.
- Filtro nuevo "Estado": Todas, Nuevas, Caja 1 … Caja 4, Dominadas (`box=5`), guardado en la URL como los demás.
- El chip de cada tema muestra `startedWords/totalWords`.

### F4. Resumen de sesión

Usa `isNewStreakRecord` en lugar de la aproximación del corte 4.

### F5. Pruebas

Panel en sus cuatro estados (sesión abierta, por estudiar, al día con fecha, al día sin fecha), selector de tema enviando `topicId`, aviso al retomar una sesión abierta con otro tema, filtro por estado en vocabulario y su URL, insignias de caja, `isNewStreakRecord` en el resumen y la ruta `/status`.

## Verificación final

1. Al abrir la app se ve el panel con racha, puntos, nivel y lo que toca hoy.
2. Elegir "Reuniones" y estudiar crea una sesión solo con palabras nuevas de ese tema.
3. Tras completar, el panel dice "¡Estás al día!" con la fecha del próximo repaso y la marca de meta cumplida.
4. "Mi vocabulario" filtrado por "Nuevas" excluye las estudiadas; por "Caja 2" muestra las acertadas.
5. Lint, build y todas las pruebas en verde en ambos repos.
