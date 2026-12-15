# Fase 4: Voz

Fecha: 2026-12-15

Diseño aprobado por el usuario el 2026-12-15. Decisiones de partida:
- La pronunciación es una sección aparte, **Pronunciar**, con un 🎤 opcional en los diálogos.
- El acento se elige en los ajustes; por defecto es en-US.
- El dictado entra en el corte 12.

## Objetivo

Practicar el oído y el habla. Fluento lee en voz alta cualquier texto en inglés de la app, tiene una sección **Escuchar** (elegir lo que oíste y escribir un dictado) y una sección **Pronunciar** (repetir palabras y frases y recibir un puntaje palabra por palabra).

| Corte | Qué se construye |
|---|---|
| **12. Escuchar** | La capa de voz común (síntesis, reconocimiento, ajustes), el 🔊 en las pantallas existentes y la sección Escuchar (back y front) |
| **13. Pronunciar** | El puntaje de pronunciación, la sección Pronunciar (back y front) y el 🎤 opcional en los diálogos |

## Alcance

- **Sin IA ni servicios de pago.** Todo usa la Web Speech API del navegador.
- La síntesis (TTS) y el reconocimiento (STT) viven **solo en el front**. El back nunca recibe audio: en Pronunciar recibe el texto que reconoció el navegador.
- El **puntaje** de Pronunciar lo calcula el **back**, que es la fuente de verdad y es fácil de probar. El front tiene una copia del mismo algoritmo solo para el 🎤 de los diálogos, que no da puntos.
- Las preferencias de voz se guardan en `localStorage`, no en el back.

## Fuera de alcance

- Grabar o guardar audio del usuario, o reproducirle su propia grabación.
- Puntaje fonético (por sonidos o sílabas), acento o entonación. El puntaje compara **palabras reconocidas**, no sonidos.
- Voces de servicios externos (Azure, Google Cloud, ElevenLabs) o descargadas.
- Conversación libre por voz con el personaje: queda para la fase 6, con IA.
- Guardar las preferencias de voz en el servidor: puede llegar con las cuentas de la fase 5.
- Puntos o progreso por el 🎤 de los diálogos.

---

## La Web Speech API

### Síntesis: `speechSynthesis`

- Está en todos los navegadores modernos de escritorio y móvil (Chrome, Edge, Safari y Firefox).
- Las voces dependen del sistema operativo y del navegador. Llegan **de forma asíncrona**: `getVoices()` puede devolver una lista vacía al principio, y hay que esperar el evento `voiceschanged`.
- Edge trae voces "Natural" en línea y Chrome trae voces "Google" en línea, que suenan mejor que las locales. Por eso se prefieren las que tienen "Natural" u "Online" en el nombre.
- No pide permisos y funciona sin HTTPS.
- En algunos navegadores la cola se queda "colgada" si se encadenan muchas frases; por eso cada 🔊 cancela lo anterior (`cancel()`) antes de hablar.

### Reconocimiento: `SpeechRecognition`

- **Soporte:** Chrome y Edge (con el prefijo `webkitSpeechRecognition`) y Safari 14.1 o posterior. **Firefox no lo tiene.** En navegadores sin soporte, Pronunciar y el 🎤 de los diálogos muestran un aviso y Escuchar sigue funcionando.
- **Privacidad:** Chrome y Edge envían el audio a sus servidores para reconocerlo. Fluento no lo recibe ni lo guarda. Se muestra un aviso una sola vez (ver "Capa de voz").
- **Permisos:** el navegador pide permiso de micrófono la primera vez. Si el usuario lo niega, llega el error `not-allowed` y no se vuelve a preguntar hasta que lo cambie en la configuración del sitio.
- **Contexto seguro:** el micrófono solo funciona en HTTPS o en `localhost`. En desarrollo se usa `http://localhost:5173`. Si se abre por la IP de la red local (por ejemplo, para probar desde el celular), el reconocimiento falla con `not-allowed` o con `unsupported`.
- **Red:** en Chrome y Edge, sin conexión falla con `network`.
- Devuelve hasta `maxAlternatives` transcripciones de la frase, ordenadas por confianza, y resultados intermedios si `interimResults` es `true`.

---

## Capa de voz común (front, `src/shared/speech/`)

Se construye en el corte 12 y la usan los dos cortes.

### Síntesis

- `speak(text, opts?)` envuelve `speechSynthesis`. Exige `lang` `en-US` o `en-GB`.
- **Elección de voz:**
  1. la voz guardada en las preferencias (`voiceURI`), si existe y es del idioma elegido;
  2. si no, una del idioma elegido que tenga "Natural" u "Online" en el nombre;
  3. si no, cualquiera del idioma elegido;
  4. si no, cualquiera que empiece por `en`.
- Las voces se cargan con `voiceschanged`, con una espera máxima (unos 2 s) por si el evento no llega.
- Velocidad: normal (`1`) o lenta (`0.75`).
- **Preferencias** en `localStorage`, clave `fluento.speech`:

  ```ts
  type SpeechPrefs = {
    accent: 'en-US' | 'en-GB'; // por defecto 'en-US'
    voiceURI: string | null;   // null = automática
    rate: 1 | 0.75;            // por defecto 1
  };
  ```

  Un valor corrupto o desconocido vuelve a los valores por defecto.

### `SpeakButton`

- Un botón 🔊 con `aria-label` "Escuchar: <texto>".
- Tiene estado "sonando" (`aria-pressed` y un icono animado con `motion-safe`). Presionarlo mientras suena lo detiene.
- Al presionarlo se cancela lo que estaba sonando antes, sea de este botón o de otro.
- **Se oculta** si no existe `speechSynthesis` o si, después de esperar a que carguen las voces, no hay ninguna en inglés.

### Ajustes de voz

- Un panel con el acento (en-US o en-GB), la voz concreta (lista de voces del acento, más "Automática"), la velocidad y el botón "Probar".
- La ubicación la decide el front según el shell: por ejemplo, una página `/settings` o la hoja "Más".

### 🔊 en las pantallas existentes

| Pantalla | Qué se lee |
|---|---|
| Estudiar | El término y su ejemplo |
| Mis palabras | El término |
| Gramática | Los ejemplos |
| Diálogos | Las líneas del personaje y las opciones |
| Historias | Cada párrafo (sin los marcadores) y el término del glosario |
| Supervivencia | El término |

En Estudiar y en Supervivencia, el 🔊 del término solo aparece cuando leerlo no revela la respuesta: en un ejercicio que pide escribir el término en inglés, se muestra **después** de responder.

### Reconocimiento

- `createRecognizer()` envuelve `SpeechRecognition || webkitSpeechRecognition` con:
  - `lang` igual al acento elegido;
  - `interimResults: true`;
  - `maxAlternatives: 5`;
  - `continuous: false` (una sola frase).
- Estados: `idle` → `listening` → `processing` → `result`, o `error`.
- Errores, con su mensaje en español:

  | Código | Mensaje |
  |---|---|
  | `not-allowed` | "No tengo permiso para usar el micrófono. Actívalo en la configuración del sitio." |
  | `no-speech` | "No te escuché. Intenta de nuevo, un poco más cerca del micrófono." |
  | `audio-capture` | "No encontré un micrófono." |
  | `network` | "El reconocimiento de voz necesita conexión a internet." |
  | `unsupported` | "Tu navegador no reconoce voz. Usa Chrome o Edge." |

- Tiempo máximo de **8 s**: si no llega un resultado, se detiene y se trata como `no-speech`.
- El resultado es `{ alternatives: string[] }`, con 1 a 5 textos, sin vacíos ni repetidos.

### `MicButton`

- Un 🎤 grande. Mientras escucha muestra "Escuchando…" con una animación (`motion-safe`) y el texto intermedio, y se puede presionar para detener.
- Muestra el mensaje del error debajo, con `role="alert"`.
- **Aviso de privacidad**, una sola vez (se recuerda en `localStorage`) antes del primer uso: "Chrome y Edge envían el audio a sus servidores para reconocerlo. Fluento no lo guarda."
- **Sin soporte:** en lugar del botón muestra "Tu navegador no reconoce voz. Usa Chrome o Edge."

---

## Algoritmo de puntaje de pronunciación

Vive en el back (`src/common/speech/`), y el front tiene una copia idéntica en `src/shared/speech/score.ts` para los diálogos. Ambas copias comparten los mismos casos de prueba.

### 1. Normalizar

Se aplica igual al objetivo y a cada alternativa:
1. Pasar a minúsculas.
2. Unificar los apóstrofos (`’` → `'`).
3. Expandir contracciones:
   - `can't` → `can not`, `cannot` → `can not`, `won't` → `will not`, `n't` → ` not`;
   - `'m` → ` am`, `'re` → ` are`, `'ve` → ` have`, `'ll` → ` will`, `'d` → ` would`;
   - `'s` → ` is` solo tras `he`, `she`, `it`, `that`, `what`, `there`, `here`, `who`, `where` y `how`.
4. Quitar los demás apóstrofos (`john's` → `johns`) y la puntuación; los guiones pasan a espacio.
5. Escribir como palabra los números del 0 al 20 (`3` → `three`, `12` → `twelve`). Los demás números quedan en cifras.
6. Separar en tokens por espacios.

### 2. Alinear

- Se calcula la subsecuencia común más larga (LCS) entre los tokens del objetivo y los de la alternativa.
- Un token del objetivo está **emparejado** si forma parte de la LCS.
- `score = tokens emparejados / tokens del objetivo`, entre 0 y 1, redondeado a 2 decimales.
- Se evalúan todas las alternativas y **gana la de mayor puntaje**; en un empate, la primera (la de mayor confianza).

### 3. Calidad

| Calidad | Puntaje |
|---|---|
| `excellent` | 0.9 o más |
| `good` | 0.6 o más |
| `retry` | menos de 0.6 |

### 4. Palabras para colorear

- `words: [{ word, matched }]` sigue las palabras **del texto original del objetivo**, con su ortografía, para que el front las muestre tal cual.
- Cada palabra original se corresponde con uno o más tokens (`I'm` → `i`, `am`). Está `matched` si **todos** sus tokens están emparejados.
- La puntuación pegada a la palabra se conserva en `word` (`"you?"`).

### Ejemplos

| Objetivo | Mejor alternativa | Emparejados | Puntaje | Calidad |
|---|---|---|---|---|
| `I'm a QA engineer.` | `i am a qa engineer` | 5/5 | 1.00 | excellent |
| `Could you tell me about yourself?` | `could you tell me about your self` | 5/6 | 0.83 | good |
| `I have 3 meetings today.` | `i have three meeting today` | 4/5 | 0.80 | good |
| `keyboard` | `key board` | 0/1 | 0.00 | retry |
| `Where is the train station?` | `where is the station` | 4/5 | 0.80 | good |
| `Nice to meet you.` | `nice to meet you` / `nice to meet` | 4/4 (gana la primera) | 1.00 | excellent |
| `The deadline is tomorrow.` | `the line is tomorrow` | 3/4 | 0.75 | good |

En el último caso, `words` es `[The ✔, deadline ✘, is ✔, tomorrow. ✔]`.

---

## Corte 12: Escuchar

### Reglas

- **Una sesión** tiene 10 ítems: **6 `choose` y 4 `dictation`**, en orden mezclado con el `RANDOM` inyectado.
- **Origen de los ítems:**
  1. palabras que el usuario ya estudió (`user_words`), primero las que tocan repaso (`next_review_on` ≤ hoy) y luego las demás, al azar;
  2. si faltan, palabras del seed del nivel CEFR del usuario (`users.level`) que aún no estudió.
  - Sin repetir palabras en la misma sesión.
  - Si no hay 10 palabras en total, responde 409 `LISTENING_NOT_ENOUGH_WORDS`.
- **Ítem `choose`:**
  - `audioText` es el término en inglés. El front lo necesita para el TTS. Se acepta que viaje al cliente, pero **no se muestra** en pantalla.
  - 4 opciones: el término correcto y 3 distractores (otras palabras del mismo nivel, de preferencia del mismo tema, con texto normalizado distinto). Llevan ids opacos y van barajadas.
- **Ítem `dictation`:**
  - `audioText` es la frase de ejemplo (`example_en`) si tiene **8 palabras o menos**; si no, el término.
  - El usuario escribe lo que oyó. Se compara con la normalización del puntaje.
  - Si es igual, es correcto.
  - Si la distancia de Levenshtein entre los dos textos normalizados es ≤ `floor(largo del esperado / 6)` y mayor que 0, es **`almost`**: cuenta como correcto y lleva la nota "Casi: revisa la ortografía.".
  - Ejemplos: `keyboard` (8 caracteres) acepta 1 error, `keybord` es `almost`; `cat` (3) no acepta errores; `I need a new laptop` (normalizado `i need a new laptop`, 19) acepta 3.
  - Un texto vacío ("No lo entendí") es incorrecto.
- **Responder** un ítem dos veces da 409 `LISTENING_ITEM_ALREADY_ANSWERED`.
- **Puntos**, que se suman **al completar** con `GamificationService.addPoints`:
  - 5 por cada `choose` correcto;
  - 8 por cada `dictation` correcto (`almost` incluido);
  - +10 si la sesión es perfecta (10/10).
  - Máximo por sesión: 6 × 5 + 4 × 8 + 10 = 72.
- **Completar** se puede en cualquier momento; los ítems sin responder cuentan como incorrectos.
- **Una sola sesión activa** por usuario: crear una nueva abandona la anterior, sin puntos.
- **No toca la racha** ni el bono diario, ni `user_words` (igual que diálogos e historias).
- `gameConfig.listening`:

  ```ts
  listening: {
    items: 10,
    chooseItems: 6,
    dictationItems: 4,
    pointsChoose: 5,
    pointsDictation: 8,
    perfectBonus: 10,
    /** Palabras máximas del ejemplo para usarlo como dictado. */
    dictationMaxWords: 8,
    /** Un error de Levenshtein permitido por cada N caracteres. */
    typoCharsPerEdit: 6,
  }
  ```

### Datos

Migración `1796990000000-Listening`.

- `listening_sessions`:
  - `id` uuid, `user_id` (FK a `users`, `ON DELETE CASCADE`), `status` (`active`/`completed`/`abandoned`), `items` jsonb, `correct_count`, `dictation_correct`, `points`, `perfect` boolean, `started_at`, `finished_at`.
  - `items` guarda por ítem: `itemId`, `type`, `wordId`, `audioText`, las opciones con sus ids opacos y cuál es la correcta, `expected`, y la respuesta (`optionId` o `text`, `correct`, `almost`) cuando existe.
  - Índice sobre `user_id` + `status`.
- Los conteos de los logros salen de las sesiones `completed`: no hace falta otra tabla.

### API (`/api/v1`)

- **`POST /listening/sessions`**
  - Responde 201 con `ListeningSessionDto`:

    ```ts
    ListeningSessionDto {
      id: string;
      status: 'active' | 'completed' | 'abandoned';
      items: ListeningItemDto[];
      answeredCount: number;
    }
    ListeningItemDto {
      itemId: string;
      type: 'choose' | 'dictation';
      audioText: string;
      options: { id: string; text: string }[]; // 4 en choose, [] en dictation
      answer: ListeningAnswerResultDto | null;  // para retomar
    }
    ```

  - Errores: 409 `LISTENING_NOT_ENOUGH_WORDS`.
- **`GET /listening/sessions/:id`**: el mismo DTO, para retomar al recargar. 404 `LISTENING_SESSION_NOT_FOUND` si no existe o es de otro usuario.
- **`POST /listening/sessions/:id/answers`**
  - Body: `{ itemId: string; optionId?: string; text?: string }`. Exactamente uno de `optionId` (en `choose`) o `text` (en `dictation`, máximo 200 caracteres, puede ser vacío).
  - Responde 200 con `ListeningAnswerResultDto { correct, almost, expected, pointsAwarded, feedbackEs? }`.
    - `expected` es el término o la frase esperada.
    - `pointsAwarded` es lo que vale el ítem; se suma al completar.
    - `feedbackEs` lleva "Casi: revisa la ortografía." en `almost`.
  - Errores: 404 `LISTENING_SESSION_NOT_FOUND`, 409 `LISTENING_SESSION_FINISHED`, 409 `LISTENING_ITEM_ALREADY_ANSWERED` y 400 `VALIDATION_ERROR` si el `itemId` o el `optionId` no son de la sesión o si el campo no corresponde al tipo.
- **`POST /listening/sessions/:id/complete`**
  - Responde 200 con `{ summary: { correct, total, chooseCorrect, dictationCorrect, points, perfectBonus, perfect }, stats: { totalPoints, gameLevel }, newAchievements }`.
  - Errores: 404 y 409 `LISTENING_SESSION_FINISHED`.

### Logros

| Código | Nombre | Condición | Icono |
|---|---|---|---|
| `listening-first` | Buen oído | Completar una sesión de Escuchar | 👂 |
| `listening-perfect` | Oído fino | Una sesión de 10/10 | 🎧 |
| `dictation-50` | Taquígrafo | 50 dictados correctos en total (`target` 50) | ✍️ |

El catálogo pasa de 26 a **29**. Se evalúan al completar.

### Panel

- `dashboard.listening: { sessionsCompleted: number; bestScore: number | null }`. `bestScore` es el mejor `correct_count` (0–10) de las sesiones completadas, o `null` si no hay.

### Front (`src/features/listening/`)

- **Navegación:** "Escuchar" (`/listening`) con un icono SVG de auriculares u oído. Su posición la decide el shell; en el celular puede quedar en "Más".
- **Inicio:** explica la sesión y tiene el botón "Empezar". Si hay una sesión activa, ofrece "Continuar".
- **Ítem `choose`:**
  - reproduce el audio al aparecer el ítem; 🔊 lo repite y 🐢 lo repite a 0.75;
  - 4 opciones grandes, con las teclas 1–4;
  - feedback ✅ o ❌ con la respuesta correcta, y "Continuar".
- **Ítem `dictation`:**
  - el mismo 🔊 y 🐢;
  - un campo de texto (`autocomplete="off"`, `spellcheck="false"`, `lang="en"`); Enter envía;
  - un botón "No lo entendí" que envía el texto vacío;
  - el feedback muestra lo esperado y, en `almost`, la nota.
- **Barra de progreso** n/10.
- **Resumen:** aciertos, puntos, bono de sesión perfecta, logros nuevos y los botones "Otra sesión" y "Volver al panel". Se invalidan las estadísticas, el panel y los logros.
- **Sin síntesis de voz** (no hay `speechSynthesis` o ninguna voz en inglés): la página muestra "Tu navegador no puede leer en voz alta, así que Escuchar no está disponible." y no crea sesiones.
- **Tarjeta del panel** "Escuchar": sesiones completadas, mejor resultado n/10 y un botón para empezar.

---

## Corte 13: Pronunciar

### Reglas

- **Una sesión** tiene 8 ítems: **5 palabras y 3 frases cortas** del nivel del usuario, sin repetir.
  - Palabras: términos del vocabulario (`words`, origen seed) del nivel CEFR del usuario.
  - Frases (de 3 a 8 palabras): ejemplos (`example_en`) del vocabulario de su nivel y líneas `best` de los diálogos de su nivel.
  - Si no hay suficiente contenido, se completa con el nivel inmediatamente inferior.
- **Intentos:**
  - el front envía las alternativas que oyó el navegador; el back calcula el puntaje con el algoritmo de arriba;
  - máximo **3 intentos por ítem**; cuenta el mejor;
  - un cuarto intento da 409 `PRONUNCIATION_NO_ATTEMPTS_LEFT`.
- **Saltar** ("No puedo hablar ahora") marca el ítem como terminado. Conserva el mejor intento si lo hubo; después ya no admite intentos (409 `PRONUNCIATION_NO_ATTEMPTS_LEFT`).
- **Puntos**, que se suman **al completar**, por ítem según su mejor calidad:
  - `excellent`: 5;
  - `good`: 2;
  - `retry`, sin intentos o saltado: 0.
  - Máximo por sesión: 8 × 5 = 40.
- **Tope diario:** 100 puntos de Pronunciar por día local (`gameConfig.pronunciation.dailyPointsCap`), con la fecha del `CLOCK` inyectado.
  - Al completar se otorga `min(puntos ganados, tope − puntos ya otorgados hoy)`.
  - El resumen indica si se alcanzó el tope.
  - El tope solo limita los puntos; las sesiones y los logros cuentan igual.
- **Completar** se puede en cualquier momento; los ítems sin intentos dan 0.
- **Una sola sesión activa** por usuario, como en Escuchar.
- **No toca la racha** ni `user_words`.
- `gameConfig.pronunciation`:

  ```ts
  pronunciation: {
    words: 5,
    phrases: 3,
    phraseMinWords: 3,
    phraseMaxWords: 8,
    maxAttempts: 3,
    excellentThreshold: 0.9,
    goodThreshold: 0.6,
    pointsExcellent: 5,
    pointsGood: 2,
    dailyPointsCap: 100,
    maxAlternatives: 5,
    maxAlternativeLength: 200,
  }
  ```

### Datos

Migración `1797000000000-Pronunciation`.

- `pronunciation_sessions`:
  - `id` uuid, `user_id` (FK a `users`, `ON DELETE CASCADE`), `status` (`active`/`completed`/`abandoned`), `items` jsonb, `excellent_count`, `points_earned`, `points_awarded`, `cap_reached` boolean, `started_at`, `finished_at` y `completed_on` date (día local de `CLOCK`, para el tope diario).
  - `items` guarda por ítem: `itemId`, `kind` (`word`/`phrase`), `textEn`, `textEs`, la fuente (`word` o `dialogue` con su id), los intentos (`score`, `quality`, `transcript`), `bestScore`, `bestQuality` y `skipped`.
  - Índices sobre `user_id` + `status` y `user_id` + `completed_on`.

### API (`/api/v1`)

- **`POST /pronunciation/sessions`**
  - Responde 201 con `PronunciationSessionDto`:

    ```ts
    PronunciationSessionDto {
      id: string;
      status: 'active' | 'completed' | 'abandoned';
      items: PronunciationItemDto[];
    }
    PronunciationItemDto {
      itemId: string;
      kind: 'word' | 'phrase';
      textEn: string;
      textEs: string | null; // significado o traducción, si se conoce
      attemptsLeft: number;
      bestScore: number | null;
      bestQuality: 'excellent' | 'good' | 'retry' | null;
      skipped: boolean;
    }
    ```

- **`GET /pronunciation/sessions/:id`**: el mismo DTO, para retomar. 404 `PRONUNCIATION_SESSION_NOT_FOUND`.
- **`POST /pronunciation/sessions/:id/attempts`**
  - Body: `{ itemId: string; alternatives: string[] }`, con 1 a 5 alternativas de 1 a 200 caracteres. Si no, 400 `VALIDATION_ERROR`.
  - Responde 200 con `PronunciationAttemptResultDto { score, quality, words: [{ word, matched }], transcript, attemptsLeft, bestQuality }`. `transcript` es la alternativa ganadora tal como llegó.
  - Errores: 404, 409 `PRONUNCIATION_SESSION_FINISHED`, 409 `PRONUNCIATION_NO_ATTEMPTS_LEFT` y 400 si el `itemId` no es de la sesión.
- **`POST /pronunciation/sessions/:id/items/:itemId/skip`**
  - Responde 200 con el `PronunciationItemDto` actualizado.
  - Errores: 404, 409 `PRONUNCIATION_SESSION_FINISHED` y 400 si el ítem no es de la sesión.
- **`POST /pronunciation/sessions/:id/complete`**
  - Responde 200 con `{ summary: { excellent, good, retry, skipped, pointsEarned, pointsAwarded, capReached, dailyPointsCap }, stats: { totalPoints, gameLevel }, newAchievements }`.
  - Errores: 404 y 409 `PRONUNCIATION_SESSION_FINISHED`.

### Logros

| Código | Nombre | Condición | Icono |
|---|---|---|---|
| `pronunciation-first` | Primera palabra | Completar una sesión con al menos un ítem `good` o `excellent` | 🗣️ |
| `pronunciation-excellent-50` | Buena dicción | 50 ítems `excellent` en total (`target` 50) | 🎙️ |
| `pronunciation-sessions-10` | Constante | Completar 10 sesiones (`target` 10) | 🔁 |

El catálogo pasa de 29 a **32**. Se evalúan al completar. El front sigue sin tener el número escrito a mano.

### Panel

- `dashboard.pronunciation: { sessionsCompleted: number; excellentTotal: number }`.

### Front (`src/features/pronunciation/`)

- **Navegación:** "Pronunciar" (`/pronunciation`) con un icono SVG de micrófono.
- **Sin reconocimiento de voz:** muestra "Tu navegador no reconoce voz. Usa Chrome o Edge." y un enlace a Escuchar; no crea sesiones.
- **Flujo por ítem:**
  1. Se ve el texto en grande (y `textEs` debajo, si existe). 🔊 reproduce el modelo, y 🐢 lo reproduce lento.
  2. 🎤 "Dilo": el `MicButton` escucha y envía las alternativas a `attempts`.
  3. El resultado muestra las palabras coloreadas (verde si se emparejó y rojo si no; además, tachado o un icono, para no depender solo del color), la calidad ("¡Excelente!", "Bien", "Intenta de nuevo") y "Lo que entendí: …".
  4. "Intentar de nuevo (quedan N)" y "Siguiente". Sin intentos, solo "Siguiente".
  - "No puedo hablar ahora" salta el ítem.
- **Resumen:** conteo por calidad, puntos y, si se alcanzó el tope, "Llegaste al tope diario de 100 puntos de pronunciación. Puedes seguir practicando, pero hoy no suma más puntos." Logros nuevos y los botones "Otra sesión" y "Volver al panel".
- **Tarjeta del panel** "Pronunciar": sesiones completadas e ítems excelentes.

### 🎤 en los diálogos (solo front)

- En cada turno, junto a las 3 opciones, un 🎤 opcional "Di tu respuesta". Solo aparece si hay reconocimiento.
- Se puntúa **en el cliente** cada alternativa contra las 3 opciones con `src/shared/speech/score.ts`.
- Si la mejor opción llega a **0.6 o más**, se resalta y el usuario **confirma con un clic** (se envía el `choiceId` como siempre). No se envía sola.
- Si ninguna llega, muestra "No reconocí ninguna opción" y se puede reintentar o elegir con clic o teclado.
- No da puntos extra ni cambia el contrato de los diálogos.

---

## Accesibilidad

- `SpeakButton` y `MicButton` son botones reales, con `aria-label` en español y foco visible.
- El estado "Escuchando…", los resultados y los errores se anuncian con `aria-live="polite"` (los errores con `role="alert"`).
- Las animaciones (ondas del micrófono, icono "sonando") usan `motion-safe:` y se apagan con `prefers-reduced-motion`.
- El resultado de pronunciación no depende solo del color: lleva iconos o estilo de texto y un texto con el conteo ("4 de 5 palabras").
- Teclado: 1–4 en las opciones de Escuchar, Enter en el dictado, y los botones con Tab. No hay atajo global para el micrófono.
- Escuchar con la voz del navegador desactivada no es posible; la página lo explica en lugar de fallar en silencio.
- Responsive de 320 a 1920 px, con tema claro y oscuro.

---

## Pruebas

### Back

- **Unitarias:**
  - normalización: contracciones, apóstrofos, puntuación, números 0–20, guiones;
  - LCS y puntaje: los ejemplos de esta spec, empates entre alternativas, umbrales 0.6 y 0.9 exactos;
  - `words` con contracciones y puntuación pegada;
  - Levenshtein y `almost` en los límites (`floor(largo / 6)`);
  - selección de ítems de Escuchar (prioridad de repaso, relleno por nivel, distractores distintos);
  - selección de ítems de Pronunciar (5 + 3, largo de las frases, relleno con el nivel inferior);
  - puntos, bono perfecto y tope diario (incluido el cambio de día con `CLOCK`).
- **E2E** (`test/listening.e2e-spec.ts` y `test/pronunciation.e2e-spec.ts`):
  - sesión completa, con todo correcto y con errores;
  - 409 al responder dos veces y al usar una sesión terminada; 400 con ids ajenos;
  - `LISTENING_NOT_ENOUGH_WORDS` sin contenido;
  - crear una sesión nueva abandona la anterior;
  - 3 intentos como máximo y cuenta el mejor; saltar;
  - alternativas inválidas (0, 6, vacías, de más de 200 caracteres) dan 400;
  - tope diario: dos sesiones el mismo día y otra al día siguiente;
  - que no cambien la racha ni `user_words`;
  - los logros (catálogo en 29 y luego 32) y el panel.

### Front

- **Mocks de voz** en `src/test/speech-mocks.ts`: un `speechSynthesis` falso (voces configurables, `voiceschanged`, `speak` que dispara `start` y `end`) y un `SpeechRecognition` falso que la prueba controla (emitir resultados intermedios, finales o un error). Se instalan por prueba y permiten simular "sin soporte".
- `SpeakButton`: oculto sin voces, cancela lo anterior, estado "sonando".
- Elección de voz y preferencias (incluido un valor corrupto en `localStorage`).
- `MicButton`: cada estado y cada error, el tiempo máximo con temporizadores falsos y el aviso de privacidad una sola vez.
- `score.ts`: los mismos casos que el back.
- Escuchar: `choose` con teclado, dictado con Enter y "No lo entendí", `almost`, resumen, retomar y tarjeta del panel.
- Pronunciar: intento con palabras coloreadas, reintentos hasta agotar, saltar, resumen con tope, sin soporte.
- Diálogos: 🎤 que resalta la opción y exige confirmar; "No reconocí ninguna opción".
- Verificación visual con datos simulados: 320/360, 768, 1280 y 1920 px, claro y oscuro, sin desplazamiento horizontal.

---

## Riesgos

| Riesgo | Mitigación |
|---|---|
| Las voces y su calidad varían por navegador y sistema; puede no haber voz en en-GB | Respaldo a cualquier voz `en-*`; elección manual en los ajustes; 🔊 oculto si no hay ninguna |
| `voiceschanged` no llega en algunos navegadores | Espera máxima y nueva lectura de `getVoices()` |
| Firefox no reconoce voz | Aviso claro; Escuchar sigue funcionando; el 🎤 de los diálogos no aparece |
| El audio sale del equipo hacia Google o Microsoft | Aviso de privacidad antes del primer uso; Fluento no recibe audio |
| El micrófono no funciona fuera de HTTPS o `localhost` (por ejemplo, desde el celular por la IP local) | Documentado; el error se muestra como `not-allowed`/`unsupported` |
| El reconocedor "corrige" la pronunciación hacia palabras reales, así que el puntaje es generoso | Se acepta: el objetivo es motivar, y lo dice la ayuda ("mide si se te entiende, no tu acento") |
| `audioText` de `choose` viaja al cliente y revela la respuesta a quien mire la red | Aceptado: es una app de estudio personal sin competencia |
| Puntos fáciles repitiendo Pronunciar | Tope diario de 100 puntos |
| Pruebas frágiles por la API real | Todo pasa por los envoltorios de `src/shared/speech/` y se prueba con los mocks |
| Las dos copias del algoritmo se desalinean | Mismos casos de prueba en back y front; el back es la fuente de verdad |
