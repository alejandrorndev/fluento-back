# Fase 3: Diálogos e historias guionados

Fecha: 2026-12-15

## Cambio de orden de las fases

El usuario decidió dejar la IA para el final. Las fases pendientes quedan así:

| Fase | Qué se construye | Usa IA |
|---|---|---|
| **3. Diálogos e historias** | Conversaciones guionadas con ramas e historias con decisiones (este documento) | No |
| **4. Voz** | Listening con la síntesis de voz del navegador y pronunciación con su reconocimiento de voz | No |
| **5. Producto** | Registro, login, varios usuarios, despliegue | No |
| **6. Capa de IA** | Corrección de redacción, ejercicios según errores, prueba de ubicación, **modo libre** en los diálogos y generación de historias | Sí |

En el plan original, el juego de rol dependía de la IA. Aquí se construye **guionado**: todo el contenido está escrito en JSON, igual que la gramática. La fase 6 le agregará el modo libre (conversar sin opciones) sobre las mismas pantallas.

## Reglas generales (como en la fase 2)

- El contenido vive en `content/` como JSON, se valida al cargar y se carga con `pnpm seed` (upsert por `slug`, sin borrar el progreso).
- El back **nunca envía la respuesta correcta antes de que el usuario elija**. Las opciones llevan ids opacos por partida y se barajan con el `RANDOM` inyectado.
- Los puntos van por `GamificationService.addPoints`. La racha y el bono diario siguen siendo solo de la sesión diaria.
- Las acciones que terminan una partida evalúan logros y devuelven `newAchievements`.
- El front se escribe en español y con la paleta de marca; es responsive de 320 a 1920 px, claro/oscuro y accesible.

---

## Corte 10: Diálogos

Conversaciones con un personaje en situaciones reales de trabajo en tecnología y de la vida diaria. El personaje habla, y el usuario **elige su respuesta entre 3 opciones**. El personaje reacciona según la elección.

### Contenido: `content/dialogues/NN-slug.json`

```json
{
  "slug": "job-interview-intro",
  "order": 7,
  "title": "Entrevista: preséntate",
  "cefrLevel": "B1",
  "category": "work",
  "summaryEs": "Una reclutadora te pide que hables de ti y de tu experiencia.",
  "goalEs": "Preséntate y explica tu experiencia con seguridad.",
  "character": { "name": "Sarah", "roleEs": "Reclutadora", "avatar": "👩‍💼" },
  "start": "n1",
  "nodes": {
    "n1": {
      "textEn": "Hi! Thanks for coming in. Could you tell me a bit about yourself?",
      "textEs": "¡Hola! Gracias por venir. ¿Podrías contarme un poco sobre ti?",
      "choices": [
        { "textEn": "Sure! I'm a QA engineer with five years of experience.", "quality": "best", "feedbackEs": "Natural y claro: saludas, dices tu rol y tu experiencia.", "next": "n2" },
        { "textEn": "Yes. I am engineer, five years.", "quality": "ok", "feedbackEs": "Se entiende, pero falta el artículo: I'm an engineer, y suena cortante.", "next": "n2" },
        { "textEn": "No, thank you.", "quality": "wrong", "feedbackEs": "Suena a que rechazas la pregunta. En una entrevista siempre respondes.", "next": "n1b" }
      ]
    },
    "end-good": { "textEn": "Great talking to you! We'll be in touch soon.", "textEs": "¡Un gusto hablar contigo! Te contactaremos pronto.", "end": true }
  }
}
```

- `category` puede ser `work` o `daily`.
- **Cada nodo que no es final** tiene `textEn`, `textEs` y **exactamente 3** `choices`. Hay exactamente una `best`; las otras dos son `ok` o `wrong`, con al menos una `wrong`.
- Cada choice lleva `textEn`, `quality`, `feedbackEs` (1 o 2 frases en español que explican por qué) y `next`.
- **Los nodos finales** tienen `textEn`, `textEs` y `"end": true`, sin `choices`.
- Una respuesta `wrong` puede llevar a un nodo de recuperación, en el que el personaje pide aclarar o reacciona, antes de volver al camino.

**La validación del seed comprueba:**
- el nombre de archivo `NN-slug.json` y `order` igual a NN;
- que `start` exista;
- que todo `next` apunte a un nodo existente;
- que el grafo **no tenga ciclos**;
- que todo nodo sea alcanzable desde `start` y que todo camino termine en un final;
- que cada camino tenga **entre 4 y 8 turnos del usuario**;
- que los textos no estén vacíos;
- que cada nodo tenga exactamente una opción `best`;
- que los `slug` y los `order` no se repitan.

**Catálogo inicial: 12 diálogos.** Son 3 A1, 3 A2, 4 B1 y 2 B2, unos de trabajo y otros de la vida diaria.

| # | Slug | Título | Nivel | Categoría |
|---|---|---|---|---|
| 1 | `coffee-order` | Pide un café | A1 | daily |
| 2 | `meet-a-coworker` | Conoce a un compañero | A1 | work |
| 3 | `hotel-check-in` | Registro en el hotel | A1 | daily |
| 4 | `restaurant-dinner` | Cena en un restaurante | A2 | daily |
| 5 | `daily-standup` | La reunión diaria (daily stand-up) | A2 | work |
| 6 | `asking-directions` | Pide indicaciones en la calle | A2 | daily |
| 7 | `job-interview-intro` | Entrevista: preséntate | B1 | work |
| 8 | `bug-report-call` | Explica un bug a un desarrollador | B1 | work |
| 9 | `doctor-appointment` | Cita con el médico | B1 | daily |
| 10 | `airport-problem` | Problema en el aeropuerto | B1 | daily |
| 11 | `salary-negotiation` | Negocia tu salario | B2 | work |
| 12 | `client-demo` | Presenta una demo a un cliente | B2 | work |

### Reglas del juego

- **Disponibilidad:** todos los diálogos están disponibles. La lista marca como **recomendados** los del nivel del usuario (`users.level`), y los demás también se pueden jugar.
- **Una partida** (`dialogue_runs`) recorre el grafo en el servidor. En cada turno el usuario envía el id opaco de su opción. El back responde con la calidad, el `feedbackEs` y el siguiente nodo, o el final si la partida terminó.
- **Puntos por turno:**
  - `best`: 5 puntos.
  - `ok`: 2 puntos.
  - `wrong`: 0 puntos.
- **Bono:** la primera vez que se completa un diálogo se suman +10.
- **Estrellas al terminar:** `ratio = puntos de turnos / (5 × turnos)`.
  - ≥ 0.9: ⭐⭐⭐
  - ≥ 0.6: ⭐⭐
  - en otro caso: ⭐
- **Progreso del usuario** (`user_dialogues`): mejores estrellas, veces completado y fecha de la primera vez que lo completó.
- **Partidas abiertas:** se puede tener una sola por diálogo. Empezar de nuevo abandona la abierta; en ese caso no hay puntos ni progreso.
- Los valores van en `gameConfig.dialogues`: `{ pointsBest: 5, pointsOk: 2, firstCompletionBonus: 10, threeStars: 0.9, twoStars: 0.6 }`.

### Datos

- `dialogues`: el contenido cargado por el seed.
  - Columnas: `slug` único, `order` único, `title`, `cefr_level`, `category`, `summary_es`, `goal_es`, `character` jsonb, `start_node`, `nodes` jsonb.
- `dialogue_runs`:
  - Columnas: `id`, `user_id`, `dialogue_id`, `status` (`active`/`completed`/`abandoned`), `current_node`, `turns` jsonb, `options` jsonb, `points`, `stars`, `started_at`, `finished_at`.
  - `turns` guarda el nodo, la opción elegida, la calidad y los puntos de cada turno.
  - `options` guarda los ids opacos de las opciones del nodo actual.
- `user_dialogues`:
  - Columnas: `user_id`, `dialogue_id`, `best_stars`, `completions`, `first_completed_at`.
  - Hay un índice único sobre `user_id` + `dialogue_id`.
- La migración se llama `Dialogues`.

### API (`/api/v1`)

- **`GET /dialogues`**
  - Devuelve `[{ slug, order, title, cefrLevel, category, summaryEs, character, recommended, bestStars: 0-3 | null, completions }]`.
- **`GET /dialogues/:slug`**
  - Devuelve el resumen y además `goalEs`.
  - Errores: 404 `DIALOGUE_NOT_FOUND`.
- **`POST /dialogues/:slug/runs`**
  - Responde 201 con `DialogueRunDto { id, dialogueSlug, status, character, turnCount, node: DialogueNodeDto }`.
  - `DialogueNodeDto { nodeId, textEn, textEs, end, choices: [{ id, textEn }] }`.
  - Las opciones van barajadas, sin calidad ni feedback; en un nodo final van vacías.
- **`GET /dialogue-runs/:id`**
  - Devuelve el estado actual, para retomar la partida al recargar.
- **`POST /dialogue-runs/:id/choices`**
  - Body: `{ choiceId }`.
  - Responde 200 con `DialogueTurnResultDto`:
    - `quality`, `feedbackEs`, `chosenTextEn`, `bestTextEn` (para comparar cuando no eligió la mejor) y `pointsAwarded`.
    - `node`: el siguiente nodo.
    - `finished`.
    - `summary`, solo si terminó: `{ points, bonus, stars, bestStars, turns, bestCount, okCount, wrongCount, firstCompletion }`.
    - `stats: { totalPoints, gameLevel }`.
    - `newAchievements`.
  - Errores: 409 `DIALOGUE_RUN_FINISHED` y 400 si el `choiceId` no es del nodo actual.
- **`POST /dialogue-runs/:id/abandon`**
  - Responde 200 con el run abandonado.
- **Panel:** `dashboard.dialogues: { next: { slug, title, cefrLevel } | null, completed, total }`.
  - `next` es el primer diálogo recomendado que no se ha completado. Si no hay, es el primero no completado.

### Logros nuevos

Se agregan al catálogo de `src/achievements`.

| Código | Nombre | Condición | Icono |
|---|---|---|---|
| `dialogue-first` | Rompehielos | Completar un diálogo | 💬 |
| `dialogue-perfect` | Pico de oro | 3 estrellas en un diálogo | 🎭 |
| `dialogues-all` | Conversador | Completar todos los diálogos (target = total cargados) | 🗣️ |

`newAchievements` va en la respuesta de `choices` cuando la partida termina, y vacío en los demás turnos.

### Front

- **Navegación:** se agrega **"Diálogos"** (`/dialogues`) a `nav-items.ts` con un icono SVG de burbujas de chat. En el celular queda dentro de "Más".
- **`/dialogues`:**
  - Tarjetas agrupadas por nivel con el avatar, el título, la categoría (Trabajo o Vida diaria), la insignia "Recomendado" y las estrellas.
  - Filtro por categoría.
- **`/dialogues/:slug`:** la conversación, en estilo chat.
  - Muestra las burbujas del personaje (avatar y nombre) y las tuyas.
  - Hay un botón **"Traducir"** en cada burbuja del personaje que muestra `textEs`.
  - Las 3 opciones son botones grandes; las teclas 1–3 las eligen.
  - Al elegir aparece el feedback (✅ mejor, 👍 aceptable, ❌ no adecuada) con `feedbackEs`. Si no elegiste la mejor, muestra la mejor respuesta.
  - Un botón "Continuar" pasa al siguiente turno.
  - Una barra muestra el objetivo (`goalEs`) y el progreso de turnos.
- **Resumen:** estrellas animadas (respetando reduced motion), puntos y bono, el conteo de respuestas mejor, aceptable y no adecuada, los logros nuevos y los botones "Repetir" y "Más diálogos".
- **Al recargar** a mitad de partida, la pantalla se retoma con `GET /dialogue-runs/:id`.
- **Panel:** una tarjeta "Diálogos" con el siguiente recomendado y el progreso n/12.

### Pruebas

- **Validación:** casos inválidos (ciclo, nodo inalcanzable, camino corto o largo, dos `best`) y las 12 lecciones reales válidas.
- **Reglas puras:** cálculo de puntos y de estrellas en los umbrales.
- **E2E:**
  - una partida completa por el mejor camino y por un camino con errores;
  - que no se filtren la calidad ni el feedback antes de elegir;
  - 409 al jugar una partida terminada y 400 con un `choiceId` ajeno;
  - el bono solo la primera vez;
  - que no se toquen la racha ni `user_words`;
  - los logros y el panel.
- **Front:** lista, chat (elegir con teclado, traducir, feedback), resumen, retomar y tarjeta del panel.

---

## Corte 11: Historias con decisiones

Relatos cortos en inglés con vocabulario explicado, preguntas de comprensión y **decisiones que cambian el final**.

### Contenido: `content/stories/NN-slug.json`

```json
{
  "slug": "the-lost-laptop",
  "order": 3,
  "title": "El portátil perdido",
  "cefrLevel": "A2",
  "summaryEs": "Ana deja su portátil en el tren el día de una presentación importante.",
  "cover": "💻",
  "start": "s1",
  "nodes": {
    "s1": {
      "paragraphsEn": ["Ana gets on the {{train|tren|noun}} at 8 a.m. She has a big {{presentation|presentación|noun}} today."],
      "question": {
        "promptEn": "Why is today important for Ana?",
        "options": ["She has a presentation", "It is her birthday", "She is on vacation", "She starts a new job"],
        "answer": "She has a presentation",
        "explanationEs": "El texto dice: She has a big presentation today."
      },
      "decision": {
        "promptEn": "Ana sees she forgot her laptop. What should she do?",
        "options": [
          { "textEn": "Call the train company", "next": "s2a" },
          { "textEn": "Go back to the station", "next": "s2b" }
        ]
      }
    },
    "end-happy": {
      "paragraphsEn": ["Ana gets her laptop back and the presentation is a success."],
      "ending": { "id": "happy", "titleEs": "Final feliz", "type": "good" }
    }
  }
}
```

- **Los párrafos** marcan el vocabulario con `{{palabra|traducción|tipo}}`. `tipo` es uno de `noun`, `verb`, `adjective`, `adverb` o `phrase` (los de `PARTS_OF_SPEECH`); `phrase` se usa para expresiones de varias palabras. El tipo hace falta para "Agregar a mis palabras", que crea una palabra propia.
- **Cada nodo que no es final** tiene `paragraphsEn` (1 a 3 párrafos), una `question` opcional (4 opciones, `answer` entre ellas y `explanationEs`) y una `decision` (2 o 3 opciones con `textEn` y `next`).
- **Los nodos finales** tienen `paragraphsEn` y un `ending` con `id` (único en la historia), `titleEs` y `type`. `type` puede ser `good`, `neutral` o `bad`.

**La validación del seed comprueba:**
- todo lo que valida el seed de diálogos;
- que cada historia tenga **entre 2 y 4 finales**;
- que cada camino tenga **entre 3 y 6 decisiones** y **al menos 2 preguntas**;
- que los marcadores `{{a|b|tipo}}` estén bien formados y que `tipo` sea válido.

**Catálogo inicial: 6 historias.** Son 2 A1, 2 A2 y 2 B1, con temas de trabajo en tecnología y de la vida diaria.

### Reglas del juego

- **Todas las historias están disponibles**, y se recomiendan las del nivel del usuario.
- **Una lectura** (`story_runs`) avanza por nodos. La pregunta de cada nodo se responde antes de decidir.
  - El back responde si la respuesta es correcta, la respuesta correcta y la explicación.
  - Las opciones de la pregunta se barajan con ids opacos.
- **Puntos:**
  - 5 por pregunta correcta.
  - +10 por cada **final nuevo** descubierto.
  - Releer y llegar a un final ya visto no da bono.
- **Progreso** (`user_story_endings`): un registro por usuario, historia y final, con la fecha. Así se ve "Finales descubiertos 1/3".
- **Glosario:** al tocar una palabra marcada se ve su traducción. Desde ahí, el botón **"Agregar a mis palabras"** usa el `POST /my-words` existente, con `term`, `meaningEs` y `partOfSpeech` tomados del marcador. Si responde `WORD_ALREADY_EXISTS`, muestra "Ya está en tu vocabulario".
- Los valores van en `gameConfig.stories`: `{ pointsPerCorrect: 5, newEndingBonus: 10 }`.

### API (`/api/v1`)

- **`GET /stories`**
  - Devuelve `[{ slug, order, title, cefrLevel, summaryEs, cover, recommended, endingsFound, endingsTotal }]`.
- **`GET /stories/:slug`**
  - Devuelve el resumen y además los finales descubiertos: `[{ id, titleEs, type }]`.
  - Los finales no descubiertos solo se cuentan.
- **`POST /stories/:slug/runs`**
  - Responde 201 con `StoryRunDto { id, storySlug, status, node: StoryNodeDto }`.
  - `StoryNodeDto`:
    - `nodeId` y `paragraphsEn`, que van crudos con `{{a|b|tipo}}` para que el front los resalte.
    - `question`: `{ promptEn, options: [{id, text}] } | null`.
    - `decision`: `{ promptEn, options: [{ id, textEn }] } | null`.
    - `ending`: `{ id, titleEs, type } | null`.
- **`GET /story-runs/:id`**
  - Devuelve el estado actual, para retomar al recargar.
- **`POST /story-runs/:id/answer`**
  - Body: `{ optionId }`.
  - Responde con `{ correct, correctAnswer, explanationEs, pointsAwarded, stats }`.
  - Errores: 409 si la pregunta ya se respondió.
- **`POST /story-runs/:id/decide`**
  - Body: `{ optionId }`.
  - Si el nodo tiene una pregunta, hay que responderla antes; si no, responde 400 `STORY_QUESTION_PENDING`.
  - Responde con `{ node, finished, summary?: { endingId, endingTitleEs, endingType, newEnding, bonus, correctAnswers, questions, endingsFound, endingsTotal }, stats, newAchievements }`.
- **Panel:** `dashboard.stories: { endingsFound, endingsTotal, next: { slug, title } | null }`.

### Logros nuevos

| Código | Nombre | Condición | Icono |
|---|---|---|---|
| `story-first` | Lector | Llegar a un final | 📜 |
| `story-all-endings` | Explorador | Descubrir todos los finales de una historia | 🗝️ |
| `stories-all` | Cuentacuentos | Llegar al menos a un final en todas las historias | 📚 |

Con estos y los de diálogos, el catálogo pasa de 20 a 26 logros. El front no tiene el número escrito a mano: usa el `total` que entrega el back.

### Front

- **Navegación:** se agrega **"Historias"** (`/stories`) con un icono SVG de libro abierto. En el celular queda dentro de "Más".
- **`/stories`:** tarjetas con la portada (emoji), el nivel, la insignia "Recomendada" y "Finales 1/3".
- **`/stories/:slug`:** la lectura.
  - Usa tipografía cómoda con un máximo de unos 680 px.
  - Las palabras marcadas aparecen subrayadas y se pueden tocar. Al tocarlas aparece una ventanita con la traducción y "Agregar a mis palabras".
  - Después viene la pregunta (opciones grandes con teclas 1–4 y feedback) y luego la decisión (2 o 3 botones).
  - Hay transición entre nodos, respetando reduced motion.
- **Final:** muestra su tipo (🌟 bueno, 🙂 neutral, 🌧️ malo), si es un **final nuevo**, los puntos, las preguntas acertadas, "Finales descubiertos n/m" con los descubiertos y "???" en los demás, y los botones "Leer otra vez para descubrir otro final" y "Más historias".
- **Panel:** una tarjeta "Historias" con los finales descubiertos.

### Pruebas

Son análogas a las del corte 10. Además:
- que la decisión quede bloqueada mientras la pregunta no se responda;
- el bono por final nuevo, una sola vez por final;
- en el front, el glosario y "Agregar a mis palabras".

---

## Fuera de alcance de la fase 3

- **Respuesta escrita libre y conversación libre con el personaje:** quedan para la fase 6, con IA.
- **Audio de los diálogos:** queda para la fase 4, con voz.
- **Generación automática de diálogos o historias:** queda para la fase 6.
