# Ajuste: elegir el nivel de estudio

Fecha: 2026-12-10

## Problema

El nivel MCER del usuario viene fijo en B1 desde el seed y no se puede cambiar. Además el contenido empieza en A2, así que alguien que está empezando no tiene palabras de su nivel.

## Solución

1. El usuario elige su nivel la primera vez y puede cambiarlo cuando quiera.
2. Se agregan 10 palabras A1 por tema (120 en total; 420 palabras en la app).
3. La selección de palabras nuevas ya ordena por nivel (el del usuario, luego el inferior, luego el superior, luego el resto), así que con el nivel elegido la progresión es natural: un usuario A1 ve primero A1, después A2 y luego B1. No cambia esa regla.

Niveles que se pueden elegir: **A1, A2, B1, B2** (los que tienen contenido).

## Back

### N1. Nivel elegido

- Migración `UserLevelChoice`: columna `users.level_chosen_at` (`timestamptz`, nula). Los usuarios existentes quedan en nulo, para que la app les pregunte.
- `PATCH /api/v1/me` con cuerpo `{ cefrLevel: 'A1' | 'A2' | 'B1' | 'B2' }` → `200` con `{ name, cefrLevel, levelChosen: true }`. Guarda el nivel y `level_chosen_at = now()` (con el reloj inyectado). Otro valor → `400 VALIDATION_ERROR`.
- `GET /api/v1/dashboard`: `user` agrega `levelChosen: boolean` (`level_chosen_at` no nulo).
- Cambiar de nivel no afecta una sesión abierta; aplica a la siguiente.

### N2. Contenido A1

- Cada archivo de `content/seed/` pasa a 35 palabras: **10 A1**, 5 A2, 14 B1, 6 B2. Las palabras A1 van primero.
- La prueba del contenido real y cualquier validación que exija 25 palabras o la distribución anterior se actualizan a la nueva.
- `pnpm seed` sobre `fluento-db` agrega las 120 palabras sin tocar el progreso del usuario.

### N3. Pruebas

- `PATCH /me`: éxito, valor inválido, `levelChosen` en el panel antes y después.
- Una sesión nueva de un usuario A1 empieza con palabras A1; si se agotan las A1, siguen las A2.

## Front

### N4. Elegir nivel

- Componente `LevelPicker`: cuatro tarjetas grandes con nivel y descripción en español:
  - **A1 · Principiante:** "Estoy empezando: conozco pocas palabras."
  - **A2 · Básico:** "Entiendo frases sencillas del día a día."
  - **B1 · Intermedio:** "Me defiendo en situaciones cotidianas y en el trabajo."
  - **B2 · Intermedio alto:** "Converso con fluidez y quiero pulir vocabulario."
- **Primera vez:** si `dashboard.user.levelChosen` es falso, el panel muestra arriba una tarjeta de bienvenida "¿Cuál es tu nivel de inglés?" con el `LevelPicker`, y la tarjeta "Hoy" no deja estudiar hasta elegir.
- **Cambiar después:** la insignia "Tu nivel de inglés B1" del saludo tiene un botón "Cambiar" que abre el `LevelPicker` en un diálogo accesible (foco atrapado, Escape cierra). Al guardar se invalidan `dashboard`, `topics` y `words`.
- Texto de ayuda: "Te mostraremos primero palabras de tu nivel. Cuando las domines, pasarás al siguiente."

### N5. Mi vocabulario

El filtro de nivel agrega el chip A1 (A1, A2, B1, B2).

### N6. Pruebas

Bienvenida con nivel sin elegir (no deja estudiar hasta elegir), elegir nivel envía el `PATCH` y oculta la bienvenida, cambiar desde el diálogo (abre, Escape cierra, guarda), chip A1 en el filtro.

## Convenciones

Rama `develop`, un commit por repositorio para todo el ajuste. Jest y ESLint. El front trabaja con un archivo provisional `src/features/profile/api-types.ts` hasta regenerar los tipos.

## Verificación final

1. Al abrir la app sin nivel elegido aparece la bienvenida; al elegir A1 desaparece y se puede estudiar.
2. Una sesión con nivel A1 tiene palabras A1.
3. Cambiar a B1 desde el panel hace que la siguiente sesión traiga B1.
4. "Mi vocabulario" muestra 420 palabras y filtra por A1.
5. Lint, build y todas las pruebas en verde en ambos repos.
