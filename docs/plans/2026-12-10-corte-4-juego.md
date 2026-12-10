# Plan de implementación, corte 4: juego

Fecha: 2026-12-10
Spec: `docs/specs/2026-12-10-fase-0-1-design.md`, secciones 3.2 (`user_stats`), 4.5–4.7, 5.1 (`complete`), 5.2 y fila 4 de la sección 8. Parte del corte 3: `2026-12-10-corte-3-sesion-de-estudio.md`.

## Objetivo

Los puntos de cada respuesta se acumulan en el usuario, se sube de nivel de juego, la racha diaria cuenta y la primera sesión del día da bono. El resumen de la sesión muestra nivel y racha, y la cabecera muestra siempre la racha y los puntos.

## Convenciones

- Rama `develop`. **Un commit por repositorio para todo el corte.**
- Jest y ESLint, con las mismas verificaciones de los cortes anteriores.
- "Hoy" y "ayer" con `localDateIn(user.timezone, clock.now())` y `addDays`.

---

## Back

### J1. Reglas puras (`src/gamification/`)

- `levelForPoints(points: number): number` = `floor(sqrt(points / 100)) + 1`.
- `pointsForLevel(level: number): number` = `100 * (level - 1)^2` (umbral de inicio de un nivel).
- `nextStreak({ currentStreak, longestStreak, lastStudyOn }, today): { currentStreak, longestStreak, lastStudyOn }` según spec 4.7.
- `displayedStreak({ currentStreak, lastStudyOn }, today): number`: 0 si `lastStudyOn` es anterior a ayer o nulo.
- `isFirstSessionOfDay(lastStudyOn, today): boolean`.
- Pruebas: umbrales 0/99/100/399/400/899/900/1600, racha el mismo día, al día siguiente, tras uno y varios días saltados, récord, y `displayedStreak` alrededor de la medianoche en la zona del usuario.

### J2. Tabla `user_stats` y migración `UserStats`

- Columnas del spec 3.2, `user_id` único con FK a `users` (`ON DELETE CASCADE`), contadores con valor por defecto 0.
- La migración crea la fila de cada usuario existente, con `total_points` igual a la suma de `attempts.points` de sus sesiones y `game_level` calculado con la misma fórmula (en SQL). `current_streak`, `longest_streak` y `last_study_on` se calculan a partir de las fechas locales de sus sesiones completadas, o se dejan en 0/nulo si el cálculo en SQL resulta frágil (documentar la decisión).
- El seed crea la fila del usuario predeterminado si no existe.
- Un usuario sin fila de `user_stats` es un error interno con mensaje claro (como el usuario predeterminado faltante).

### J3. Integración con la sesión

- **Al responder** (misma transacción del corte 3): suma `points.total` a `user_stats.total_points` y recalcula `game_level`. La respuesta agrega `stats: { totalPoints, gameLevel }`.
- **Al completar** (misma transacción, con la fila de `user_stats` bloqueada):
  1. Si es la primera sesión completada del día, bono de 30 puntos: se suma a `user_stats` y a `study_sessions.points_earned`, y se guarda en una columna nueva `study_sessions.daily_bonus` (entero, por defecto 0).
  2. Actualiza la racha con `nextStreak`.
  3. Recalcula el nivel.
- El resumen agrega: `dailyBonus`, `levelBefore`, `levelAfter`, `streakBefore`, `streakAfter`, `totalPoints`.
  - `levelAfter` es el nivel tras el bono; `levelBefore` es el nivel con `totalPoints - pointsEarned` (lo que tenía antes de esta sesión).
  - `streakBefore` es `displayedStreak` antes de actualizar; `streakAfter`, el valor nuevo.
  - `pointsEarned` incluye el bono.
- Completar una sesión ya completada devuelve el mismo resumen, guardado en la sesión, sin volver a dar bono ni tocar la racha. Para eso se guarda el resumen completo en una columna `study_sessions.summary` (JSONB) al completar.

### J4. `GET /api/v1/me/stats`

```json
{
  "totalPoints": 420, "gameLevel": 3,
  "pointsForCurrentLevel": 400, "pointsForNextLevel": 900,
  "currentStreak": 4, "longestStreak": 9,
  "studiedToday": false
}
```

`currentStreak` es `displayedStreak`. El panel del corte 5 reutiliza esta forma en `stats`.

### J5. Pruebas e2e (con `FakeClock`)

- Responder suma puntos al total; el nivel sube al cruzar 100.
- Primera sesión del día: bono 30; segunda sesión el mismo día: sin bono.
- Racha: días consecutivos suben; un día saltado la reinicia a 1; `me/stats` muestra 0 tras dos días sin estudiar; `longestStreak` se conserva.
- Sesión abierta un día y completada al siguiente: la racha y el bono usan el día en que se completa.
- Completar dos veces: mismo resumen, sin doble bono.
- Medianoche: con el servidor en UTC y el usuario en `America/Bogota`, una sesión a las 23:30 locales cuenta para ese día.

## Front

Tipos: los generados con `pnpm gen:api`; si el back no está listo, archivo provisional único `src/features/gamification/api-types.ts`, que se elimina antes del commit.

### G1. Estadísticas en la cabecera

- `useStats()` (`GET /me/stats`). En la cabecera: 🔥 racha (atenuada si es 0) y ⭐ puntos con el nivel ("Nv. 3"). En pantallas pequeñas solo los números con sus íconos.
- Se invalida tras cada respuesta y al completar la sesión.

### G2. Barra de nivel

Componente `LevelProgress`: nivel actual, barra de `pointsForCurrentLevel` a `pointsForNextLevel` y "Faltan N ⭐ para el nivel X". Se usa en el resumen de sesión (y en el panel del corte 5).

### G3. Resumen de sesión ampliado

- Puntos de la sesión con el bono diario aparte ("+30 ⭐ primera sesión del día").
- Racha: "🔥 4 días seguidos" con animación cuando sube; mensaje especial al empezar una racha nueva o al superar el récord.
- Subida de nivel: tarjeta destacada "¡Subiste al nivel 3!" con animación (respetando `prefers-reduced-motion`).
- `LevelProgress` con los puntos totales.
- Durante la sesión, la corrección muestra el total actualizado.

### G4. Pruebas

Cabecera con racha 0 y con racha; resumen con y sin bono, con y sin subida de nivel, racha nueva y récord; invalidación de `me/stats` tras responder y completar.

## Verificación final

1. Completar la primera sesión del día suma el bono y deja la racha en 1; la cabecera lo refleja sin recargar.
2. Con el reloj falso del back, simular el día siguiente: la racha sube a 2; saltarse un día la reinicia.
3. Cruzar 100 puntos muestra "¡Subiste al nivel 2!".
4. Lint, build y todas las pruebas en verde en ambos repos.
