# Fase 7: Nivel del usuario y examen de nivel

Fecha: 2026-12-16

**Estado: aprobado** por el usuario el 2026-12-16, con las cuatro decisiones recomendadas. Plan de implementación: `docs/plans/2026-12-16-fase-7-plan.md`.

Decisiones de partida, tomadas con el usuario el 2026-12-16:
- El nivel por defecto es **A1**. Se puede elegir otro, cambiarlo cuando se quiera, o averiguarlo con un **examen de nivel**.
- El examen es la **opción B**: examen **en dos etapas** (multietapa), como DIALANG. No es un adaptativo completo con IRT, porque sin preguntas calibradas con miles de personas no sería fiable. Las respuestas se guardan para calibrarlo más adelante.
- **Toda la app respeta el nivel**: hoy casi ninguna sección filtra por él (ver "Situación actual").
- El orden de las fases cambia: **7 Nivel y examen → 8 IA**.

Decisiones aprobadas (antes marcadas en el texto):
1. El nivel siguiente al tuyo se ve como **"Reto"** y lo que está más arriba queda **bloqueado**.
2. Las palabras ya empezadas que quedan **por encima** de tu nivel se **pausan**: no se borran y vuelven cuando subes.
3. El examen incluye **comprensión auditiva** con la voz del navegador que ya usa la app.
4. El examen está disponible también para **invitados**, no solo para cuentas registradas.

## Objetivo

Que quien empieza no se encuentre vocabulario ni conceptos de un nivel que todavía no tiene, y que quien ya sabe inglés no tenga que empezar desde A1. El nivel del usuario pasa a ser **el piso y el techo** del contenido de toda la app, y el usuario puede fijarlo de tres maneras: quedarse en A1, elegirlo a mano o hacer el examen.

## Situación actual (2026-12-16)

Revisión de todas las secciones:
- **El nivel por defecto es B1**, no A1 (`src/users/default-user.ts:11`, `src/auth/guests.service.ts:43`). Solo el Inicio y Estudiar piden elegir nivel. El resto de secciones trata a un usuario nuevo como B1.
- **Ninguna sección filtra por el nivel del usuario.** Solo ordenan o marcan "recomendado":

| Sección | Tiene nivel | Usa el nivel del usuario | Cómo |
|---|---|---|---|
| Estudiar (palabras nuevas) | Sí | Parcial | Solo ordena: su nivel, el inferior, el superior y el resto. Para un A1, B1 y B2 empatan y salen al azar |
| Vocabulario `/words` | Sí | No | Filtro manual opcional |
| Repaso | Heredado | No | Por fecha de repaso |
| Diálogos | Sí | Marca | "Recomendado", pero todo se puede jugar |
| Historias | Sí | Marca | "Recomendada", pero todo se puede leer |
| Gramática | Sí | No | Desbloqueo secuencial por orden: un B2 empieza por A1 |
| Escucha | Heredado | Parcial | Nivel exacto solo para palabras nuevas |
| Pronunciación | Heredado | Sí | Su nivel, los inferiores y los superiores al final |
| Supervivencia | Heredado | No | Palabras empezadas al azar |

- **Hay poco contenido básico.** Palabras: 120 A1, 60 A2, 168 B1 y 72 B2. Cada tema tiene 10 A1 y 5 A2, así que quien estudia por tema recibe B1/B2 al segundo día. Diálogos 3/3/4/2, historias 2/2/2/0 y gramática 4/4/4/0.
- **Una palabra difícil se propaga:** cuando entra por Estudiar, Repaso, Supervivencia y Escucha la repiten durante semanas.

## Alcance

**Parte A: nivel del usuario**
- A1 por defecto para usuarios e invitados nuevos, y migración de los existentes que nunca eligieron nivel.
- Bienvenida de nivel: empezar en A1, elegir otro o hacer el examen.
- Cambiar el nivel desde Ajustes, además del Inicio.
- **Regla de nivel** aplicada en el back a todas las secciones.
- Sugerencia de subir de nivel cuando el usuario domina el suyo.

**Parte B: examen de nivel**
- Banco de preguntas en `content/placement/`, validado en el seed como la gramática.
- Examen en dos etapas, guardado en el servidor y retomable.
- Resultado con nivel estimado y desglose por habilidad, y aplicación al nivel con confirmación.
- Repetición con otra versión, una vez cada 7 días.
- Registro de respuestas para calibrar después.

## Fuera de alcance

- **Más contenido A1/A2** (palabras, diálogos, historias y gramática). Es necesario, pero va en un spec propio después de esta fase. Esta fase hace que la app respete el nivel con el contenido que hay.
- Contenido C1/C2. La app llega hasta B2: el examen informa "B2 o superior".
- Medir expresión oral o escrita. El resultado se presenta como **"nivel estimado"**, nunca como certificado.
- Examen adaptativo completo con IRT (opción C). Queda como evolución cuando haya datos suficientes.
- Tiempo límite. El examen no se cronometra, para no añadir estrés; se guarda la duración para análisis.

---

# Parte A: nivel del usuario

## Modelo

Sin columnas nuevas en `users`: ya existen `cefr_level` (enum `cefr_level`) y `level_chosen_at` (nulo hasta que el usuario elige).

- `level_chosen_at` nulo significa "todavía no ha decidido". El nivel efectivo es igualmente `cefr_level`, que pasa a ser **A1** por defecto.
- Campo nuevo `level_source` (enum `level_source`: `default`, `manual`, `placement`), para saber de dónde salió el nivel y mostrarlo en Ajustes ("Elegido por ti", "Según tu examen del 16 dic"). Nulo equivale a `default`.

### Migración `…-UserLevelDefaults`

1. Crea el enum `level_source` y la columna `users.level_source` (nula).
2. Cambia el default de `users.cefr_level` a `'A1'`.
3. **Usuarios que nunca eligieron nivel** (`level_chosen_at IS NULL`): pasan a `cefr_level = 'A1'`. Hoy están en B1 sin haberlo decidido.
4. Usuarios que sí eligieron: conservan su nivel, con `level_source = 'manual'`.

El `down` revierte el default a B1 y borra la columna y el enum. No devuelve a B1 a quien pasó a A1: es una corrección de datos, y se documenta así.

`default-user.ts` y `guests.service.ts` crean usuarios con `cefrLevel: 'A1'`.

## Elegir y cambiar el nivel

- `PATCH /api/v1/me { cefrLevel }` ya existe. Ahora también guarda `level_source = 'manual'` y `level_chosen_at = now`.
- `GET /api/v1/me` añade `levelSource`.
- **Bienvenida de nivel** (`LevelWelcome`, que ya existe). Se muestra mientras `levelChosen` sea falso, en el Inicio y **al entrar por primera vez a cualquier sección de aprendizaje**. Tiene tres caminos:
  1. **"Empezar desde cero (A1)"**: confirma A1 (`PATCH /me { cefrLevel: 'A1' }`).
  2. **"Ya sé algo: hacer el examen (≈10 min)"**: lleva a `/examen-nivel`.
  3. **"Elegir mi nivel"**: los cuatro niveles con su descripción de "Puedo…", como hoy.
  
  Cerrar la bienvenida sin elegir deja A1 y vuelve a mostrarse la próxima vez. No bloquea: el usuario puede usar la app en A1 sin decidir.
- **Ajustes → Nivel** (nuevo): muestra el nivel, su origen y dos acciones, "Cambiar nivel" y "Hacer el examen de nivel". Cambiar a un nivel **inferior** pide confirmación y explica que las palabras por encima quedarán en pausa.

## Regla de nivel

Una sola función pura en el back, `levelWindow(userLevel)`, decide qué puede ver y usar el usuario. La usan todos los servicios: ninguno decide por su cuenta.

| Relación con el nivel del usuario | Estado | Qué significa |
|---|---|---|
| Igual o inferior | `available` | Se muestra y entra en la práctica diaria |
| Inmediato superior | `challenge` | Se muestra como "🔥 Reto". Se puede abrir a propósito, pero **nunca** entra solo en la práctica diaria |
| Dos o más por encima | `locked` | Se ve con candado: "Se desbloquea al llegar a B1". El back responde 403 `CONTENT_LEVEL_LOCKED` si se intenta abrir |

Las **palabras propias** del usuario (`words.created_by`) no pasan por la regla: las creó él y siempre están disponibles.

### Por sección

| Sección | Cambio |
|---|---|
| **Estudiar** | Palabras nuevas **solo `available`**: primero las de su nivel y después las inferiores. Nunca introduce una palabra por encima de su nivel. Si no quedan: aviso "Ya viste todas las palabras hasta A1" con la sugerencia de subir (ver más abajo). El filtro por tema respeta la misma regla. |
| **Repaso** | Las palabras empezadas por encima del nivel quedan **en pausa**: no aparecen en el repaso del día y no se borran. Al subir de nivel vuelven, ya vencidas, y se repasan con normalidad. |
| **Supervivencia y Escucha** | Igual que Repaso: solo palabras empezadas `available`. Escucha solo añade palabras nuevas `available`. El umbral de desbloqueo de Supervivencia (20 palabras empezadas) cuenta solo las `available`. |
| **Pronunciación** | Solo contenido `available`. Se quita el último recurso de usar niveles superiores. |
| **Diálogos e Historias** | Lista agrupada por nivel con su estado (`available`, `challenge` o `locked`). "Recomendado" sigue siendo su nivel exacto. El siguiente sugerido sale de `available`; si no queda ninguno, del `challenge`, marcado como reto. Abrir uno `locked` da 403. |
| **Gramática** | El camino **empieza en el primer tema de su nivel**. Los temas de niveles inferiores quedan como **"Repaso"**: desbloqueados y opcionales, sin bloquear el avance. Dentro de su nivel y del `challenge` se mantiene el desbloqueo secuencial. `locked` por encima. Un B2 ve toda la gramática como repaso, porque no hay temas B2. |
| **Vocabulario** | Es un diccionario: muestra todo, pero el filtro por defecto es "Hasta mi nivel". Cada palabra lleva su etiqueta de nivel, y las de nivel `locked` muestran el candado. |
| **Inicio (dashboard)** | Los contadores (palabras nuevas disponibles y sin ver) cuentan solo `available`. |

### Sugerencia de subir de nivel

Se calcula en `GET /api/v1/progress/dashboard` como `levelUp: { suggested, nextLevel, reason } | null`. Se sugiere subir cuando se cumplen **las dos** condiciones:
- el 80 % de las palabras del seed de su nivel ya están empezadas y en caja ≥ 3 del repaso, o no quedan palabras nuevas `available`;
- la gramática de su nivel está aprobada, o no hay gramática de su nivel.

El Inicio muestra una tarjeta: "¡Dominas A1! ¿Pasar a A2?", con tres opciones: **Subir a A2**, **Hacer el examen** y **Ahora no**. "Ahora no" la oculta 7 días (`users.level_up_dismissed_at`, columna nueva en la misma migración).

---

# Parte B: examen de nivel

## Fundamento

- **Marco:** MCER (Consejo de Europa) y su manual para relacionar exámenes con el MCER, que define el proceso: describir qué se mide, escribir ítems alineados con cada nivel, probarlos y fijar los cortes.
- **Qué preguntar en cada nivel:** English Grammar Profile y English Vocabulary Profile (Cambridge). Cada ítem cita la competencia o el vocabulario del perfil que evalúa.
- **Diseño:** en dos etapas, como DIALANG: una etapa corta ubica al usuario y la segunda precisa dentro de dos niveles.

## Qué mide

Cuatro habilidades receptivas, con ítems de opción múltiple (4 opciones) más el botón **"No lo sé"**:

| Habilidad | Tipo de ítem | Ejemplo |
|---|---|---|
| `grammar` | Completar el hueco de una frase | "She ___ to work every day." |
| `vocabulary` | Elegir el significado o la palabra adecuada al contexto | "A *deadline* is…" |
| `reading` | Texto corto (2–5 frases) y una pregunta de comprensión | Un aviso, un correo, un mensaje |
| `listening` | Frase o mini diálogo leído con la voz del navegador, sin texto visible, y una pregunta | Se puede repetir el audio 2 veces |

Si el navegador no tiene voz en inglés, los ítems de `listening` se sustituyen por ítems de `reading` **del mismo nivel y bloque**, y el resultado indica que no incluye comprensión auditiva.

## Estructura

```
Etapa 1 (enrutamiento): 12 ítems, 3 de cada nivel (A1, A2, B1, B2), habilidades mezcladas.
        │
        ├─ 0–4 aciertos  → bloque BAJO  (A1 + A2)
        ├─ 5–8 aciertos  → bloque MEDIO (A2 + B1)
        └─ 9–12 aciertos → bloque ALTO  (B1 + B2)
        │
Etapa 2 (precisión): 12 ítems, 6 de cada uno de los dos niveles del bloque.
```

- Total: **24 ítems, unos 10 minutos**.
- Dentro de cada etapa, los ítems van **de más fácil a más difícil**, y las habilidades se reparten: en cada nivel de cada etapa hay al menos un ítem de `grammar` y uno de `vocabulary`, y el resto se reparte entre `reading` y `listening`.
- Las opciones se barajan en cada intento.
- **No se dice si se acertó** durante el examen. Solo al final.

## Puntuación

Para cada nivel N se cuentan los ítems de N respondidos en las dos etapas: `acierto(N) = correctas(N) / preguntadas(N)`. "No lo sé" cuenta como incorrecta.

**Nivel estimado** = el nivel más alto N que cumple:
1. `acierto(N) ≥ 0,65`;
2. todos los niveles inferiores preguntados tienen `acierto ≥ 0,5` (no hay "huecos").

El resultado **no puede superar el nivel más alto del bloque** de la etapa 2: con la ruta baja, como mucho A2, porque B1 y B2 solo tuvieron 3 ítems cada uno y no bastan para afirmarlos. Los niveles por debajo del bloque solo se preguntaron en la etapa 1. Si un nivel no cumple, el resultado es el nivel inferior: **ante la duda, el más bajo**. Si ninguno cumple, el resultado es **A1** (con la nota "Empieza desde lo básico"). Si el resultado es B2, se muestra **"B2 o superior"**.

Los umbrales (`0,65`, `0,5` y los cortes de enrutamiento) viven en `src/placement/placement.config.ts`, para ajustarlos con datos reales sin tocar la lógica.

## Banco de ítems

- Archivos en `content/placement/*.json`, cargados por el seed (`upsert` por `id`) y validados como la gramática.
- Formato de un ítem:

```json
{
  "id": "pl-b1-gr-014",
  "level": "B1",
  "skill": "grammar",
  "stage": 2,
  "block": "medium",
  "form": "A",
  "prompt": "If I ___ more time, I would learn Japanese.",
  "passage": null,
  "audioText": null,
  "options": ["had", "have", "will have", "would have"],
  "answer": "had",
  "profileRef": "EGP B1 · conditionals: second conditional with if + past simple"
}
```

- **Dos versiones** (formas `A` y `B`) de cada bloque, para repetir el examen con otras preguntas:
  - etapa 1: 2 formas × 12 = 24 ítems;
  - etapa 2: 3 bloques × 2 formas × 12 = 72 ítems;
  - **96 ítems en total**. Un ítem de etapa 2 pertenece a un solo bloque.
- **Validación del seed:** exactamente 4 opciones distintas con la respuesta entre ellas; `passage` obligatorio en `reading`; `audioText` obligatorio en `listening`; `profileRef` obligatorio; la distribución por nivel, habilidad, etapa, bloque y forma se cumple exactamente; `id` únicos.
- **Redacción:** los ítems los generan agentes según el English Grammar Profile y el English Vocabulary Profile, con distractores creíbles (errores típicos de hispanohablantes). **El usuario los revisa antes de publicarlos.** Contexto cercano al usuario: Colombia, trabajo en software y vida diaria.

## Modelo

### Tabla `placement_items`
`id` (texto, PK, el `id` del JSON), `level`, `skill`, `stage`, `block` (nulo en la etapa 1), `form`, `prompt`, `passage`, `audio_text`, `options` (jsonb), `answer`, `profile_ref`, `active` (bool, para retirar un ítem sin borrarlo), `created_at`, `updated_at`.

### Tabla `placement_attempts`
`id` (uuid), `user_id` (FK a `users`, `ON DELETE CASCADE`), `form` (`A`/`B`), `route` (`low`/`medium`/`high`, nulo hasta terminar la etapa 1), `status` (`stage1`, `stage2`, `finished`, `abandoned`), `items` (jsonb: los ítems del intento con sus opciones barajadas y la respuesta, nunca expuestos tal cual), `result` (jsonb, nulo hasta terminar), `applied` (`accepted`/`declined`, nulo), `started_at`, `finished_at`, `created_at`, `updated_at`.

- Un solo intento abierto por usuario (índice único parcial sobre `user_id` donde `status IN ('stage1','stage2')`).
- Un intento abierto más de 24 h se marca `abandoned` al consultarlo.

### Tabla `placement_responses`
Una fila por respuesta, para calibrar después: `attempt_id`, `item_id`, `option_given` (nulo si "No lo sé"), `correct`, `ms_to_answer`, `created_at`. Es la base para calcular, más adelante, la dificultad real de cada ítem (proporción de aciertos), su discriminación y una calibración Rasch.

### Migración `…-Placement`
Crea los enums, las tres tablas y sus índices. Sin cambios en tablas existentes, salvo los de la Parte A, que van en su propia migración.

## API (`/api/v1/placement`)

| Método y ruta | Qué hace |
|---|---|
| `GET /status` | `{ openAttemptId, lastResult, canStartAt }`. `canStartAt` es nulo si puede empezar ya; si no, la fecha a partir de la cual puede repetir (7 días después del último terminado). |
| `POST /attempts` | Empieza un intento, o devuelve el abierto. Elige la forma (la contraria a la del último intento) y devuelve los 12 ítems de la etapa 1 **sin respuestas**. 409 `PLACEMENT_COOLDOWN` si aún no puede repetir. |
| `GET /attempts/:id` | Estado para retomar: etapa, ítems de la etapa en curso y cuáles ya respondió (sin decir si acertó). |
| `POST /attempts/:id/answers` | `{ itemId, optionId \| null }` (null = "No lo sé"). 204. Responder el último ítem de la etapa 1 calcula la ruta, y la respuesta pasa a ser 200 con los 12 ítems de la etapa 2. No se puede cambiar una respuesta ya dada (409). |
| `POST /attempts/:id/finish` | Exige las 24 respuestas. Calcula el resultado: `{ level, label, perLevel: [{ level, correct, asked }], perSkill: [{ skill, correct, asked }], listeningIncluded, currentLevel, suggestion: 'raise' \| 'lower' \| 'same' }`. |
| `POST /attempts/:id/apply` | `{ accept: boolean }`. Con `true`: `cefr_level = level`, `level_source = 'placement'`, `level_chosen_at = now`. Solo una vez por intento. |

Errores nuevos: `PLACEMENT_COOLDOWN` (409), `PLACEMENT_ATTEMPT_NOT_FOUND` (404), `PLACEMENT_ITEM_NOT_IN_STAGE` (400), `PLACEMENT_ALREADY_ANSWERED` (409), `PLACEMENT_INCOMPLETE` (409), `PLACEMENT_ALREADY_APPLIED` (409), `CONTENT_LEVEL_LOCKED` (403, Parte A).

El examen está disponible para **invitados y cuentas**. No da puntos ni logros, para no premiar repetirlo.

## UX (front)

Ruta `/examen-nivel`:
1. **Introducción:** qué mide, unos 10 minutos, "no hay tiempo límite", "si no sabes, pulsa *No lo sé*: adivinar te pondría en un nivel que te costaría". Comprueba si hay voz en inglés: si no, avisa de que no habrá comprensión auditiva.
2. **Preguntas:** una por pantalla, barra de progreso ("Pregunta 7 de 24") y botón **"No lo sé"**. En `listening`, el botón "▶ Escuchar" (máximo 2 veces). Sin feedback de acierto.
3. **Entre etapas:** transición breve ("¡Vas bien! Unas preguntas más para afinar"), sin revelar la ruta.
4. **Resultado:**
   - "Tu nivel estimado: **A2**", con la descripción "Puedo…" del nivel;
   - desglose por habilidad (barras simples) y por nivel;
   - la nota "Es una estimación: no mide hablar ni escribir".
5. **Aplicar:**
   - Si el resultado es **mayor** que el nivel actual: "¿Quieres pasar a **B1**?" → **Sí, pasar a B1** / **Seguir en A2**.
   - Si es **menor**: "Tu resultado es **A2**. ¿Quieres bajar a A2 para afianzar la base?" → **Bajar a A2** / **Seguir en B1**. Por defecto, quedarse.
   - Si es **igual**: "Tu nivel actual es el adecuado" y se confirma.
   - En la **bienvenida** (todavía no había elegido nivel), el resultado se aplica con un único botón: "Empezar en A2".
6. **Retomar:** si sale a la mitad, Inicio y Ajustes muestran "Continuar el examen".

Accesibilidad: foco en el enunciado de cada pregunta, opciones como grupo de radio, `lang="en"` en el contenido en inglés, el resultado se anuncia en una región `aria-live`, y todo se usa con teclado.

---

## Pruebas

- **Unitarias (back):**
  - `levelWindow`, con cada combinación de nivel;
  - selección de palabras nuevas y pausa de palabras por encima;
  - camino de gramática con repaso;
  - sugerencia de subir de nivel;
  - enrutamiento, puntuación (casos frontera: 0,65, huecos, ninguno aprobado, "B2 o superior") y elección de forma;
  - validación del banco de ítems.
- **E2E (back):**
  - un A1 nunca recibe palabras ni diálogos por encima de A2, y un `locked` da 403;
  - bajar de nivel pausa palabras y subir las devuelve;
  - examen completo por las tres rutas;
  - retomar, cooldown de 7 días, aplicar y rechazar;
  - las respuestas nunca se exponen antes de terminar;
  - aislamiento entre usuarios.
- **Front:**
  - bienvenida con los tres caminos y Ajustes → Nivel;
  - estados `challenge` y `locked` en diálogos, historias y gramática;
  - examen completo con MSW, "No lo sé", sin voz y retomar;
  - resultado mayor, menor e igual.
- **Contenido real:** una prueba recorre `content/placement` y comprueba la distribución exacta.

## Plan de entrega

1. **Corte 7.1, regla de nivel (Parte A):** migración `UserLevelDefaults`, `levelWindow`, cambios por sección, Ajustes → Nivel y bienvenida. **Resuelve ya la queja de vocabulario avanzado.**
2. **Corte 7.2, banco de ítems:** los 96 ítems generados con agentes y **revisados por el usuario**, y validación del seed.
3. **Corte 7.3, examen:** tablas, API, pantallas y aplicación del resultado.
4. **Después de la fase:** spec de más contenido A1/A2, y análisis de las respuestas para ajustar cortes y retirar ítems malos.

Cada corte se prueba en local antes de subirlo.

## Riesgos

- **Cortes sin calibrar:** los umbrales salen del diseño, no de datos. Mitigación: ante la duda, el nivel más bajo; el usuario siempre puede cambiar su nivel a mano; y se guardan las respuestas para ajustar.
- **Poco contenido A1/A2:** con la regla de nivel, un A1 se queda sin palabras nuevas en unos 12 días. Mitigación: la sugerencia de subir de nivel y el spec de contenido justo después.
- **Ítems de mala calidad:** un distractor ambiguo daña el resultado. Mitigación: revisión del usuario y, con datos, retirar los ítems que acierta todo el mundo o que aciertan más los niveles bajos que los altos.
- **Voz del navegador:** la calidad cambia entre dispositivos. Mitigación: sustitución por `reading` y aviso en el resultado.

## Fuentes

- Consejo de Europa, *Relating Language Examinations to the CEFR* (manual): https://coe.int/en/web/common-european-framework-reference-languages/relating-examinations-to-the-cefr
- English Profile Programme (Cambridge): https://www.cambridge.org/core/services/aop-cambridge-core/content/view/B38E07193AFBADA096CA556CE35503D5/S2041536210000061a.pdf/english_profile_programme_the_first_three_years.pdf
- DIALANG: https://en.wikipedia.org/wiki/DIALANG
- Oxford Placement Test: https://en.wikipedia.org/wiki/Oxford_Placement_Test
- EF SET, preguntas frecuentes: https://efset.org/faq
- Settles et al., exámenes adaptativos e IRT (Duolingo): https://research.duolingo.com/papers/settles.tacl20.pdf
