# Plan de implementación, corte 2: contenido (back)

Fecha: 2026-12-10
Spec: `docs/specs/2026-12-10-fase-0-1-design.md` (secciones 2.2, 3.1, 3.2 `users`, 3.3, 3.4, 5.1 `GET /topics` y `GET /words`, 5.3 y fila 2 de la sección 8).

## Objetivo

La base tiene usuarios, temas y palabras; un seed idempotente carga 300 palabras desde archivos JSON; la API expone `GET /topics` y `GET /words` sin datos de progreso. La pantalla "Mi vocabulario" del front se hace aparte.

## Convenciones

- Rama `develop`. **Todo el corte va en un solo commit** (pedido del dueño del proyecto), más este plan en un commit de documentación.
- Jest y ESLint. Antes del commit: `pnpm lint && pnpm build && pnpm test && pnpm test:e2e`.

## Tareas

### C1. Entidades y migración

- Entidades `User`, `Topic` y `Word` según el spec 3.1 y 3.2 (solo `users` de la parte de progreso). Enums de PostgreSQL para `category`, `part_of_speech`, `cefr_level` y `source`. `id` UUID generado por la base; `created_at` y `updated_at`.
- Índice único (`term`, `topic_id`) en `words` y único `slug` en `topics`.
- Primera migración generada con `pnpm migration:generate InitialContent`, revisada a mano.
- Comprobar que las pruebas e2e cargan y aplican la migración `.ts` desde Jest.

### C2. Usuario actual

- Módulo `users` con `CurrentUserProvider`, que devuelve el usuario cuyo id es `DEFAULT_USER_ID`, y decorador `@CurrentUser()`.
- Si el usuario no existe, error 500 con un mensaje que indica correr el seed. Ningún endpoint de este corte lo usa todavía; queda probado con pruebas unitarias.

### C3. Formato del contenido y seed

- Un archivo por tema en `content/seed/<slug>.json`:

```json
{
  "slug": "meetings",
  "name": "Reuniones",
  "category": "work",
  "words": [
    {
      "term": "postpone",
      "meaningEs": "posponer",
      "exampleEn": "We had to {{postpone}} the meeting until Friday.",
      "exampleEs": "Tuvimos que posponer la reunión hasta el viernes.",
      "partOfSpeech": "verb",
      "cefrLevel": "B1"
    }
  ]
}
```

- `pnpm seed`: valida todos los archivos antes de escribir y falla con un mensaje que nombra archivo, palabra y campo. Reglas: campos obligatorios y no vacíos, enums válidos, exactamente un `{{…}}` en `exampleEn`, sin `term` repetido dentro del archivo ni entre archivos (sin distinguir mayúsculas).
- Escribe en una transacción: inserta o actualiza temas por `slug` y palabras por (`term`, tema), con `source = seed`; crea el usuario `DEFAULT_USER_ID` (nombre "Estudiante", zona `America/Bogota`, nivel `B1`, 10 palabras nuevas por día) si no existe. Correrlo dos veces no duplica nada.
- La lógica de validación y de upsert vive en el módulo `content` y se prueba; el script solo la invoca.

### C4. Contenido inicial

Doce archivos de 25 palabras (spec 3.4). Por tema: 5 A2, 14 B1, 6 B2.

| `slug` | Nombre | Categoría |
|---|---|---|
| `daily-routine` | Rutina diaria | general |
| `travel` | Viajes | general |
| `food` | Comida y restaurantes | general |
| `health` | Salud | general |
| `opinions-emotions` | Opiniones y emociones | general |
| `home-city` | Casa y ciudad | general |
| `meetings` | Reuniones | work |
| `email-communication` | Correos y comunicación | work |
| `software-development` | Desarrollo de software | work |
| `project-management` | Gestión de proyectos | work |
| `job-interviews` | Entrevistas de trabajo | work |
| `office-talk` | Conversación de oficina | work |

Criterios de calidad: palabras útiles y frecuentes para el nivel, significado en español natural (de Colombia/Latinoamérica), frases de ejemplo naturales y cortas (máximo ~15 palabras) donde la palabra aparece en su forma base siempre que sea posible, variedad de tipos de palabra (no solo sustantivos) y expresiones de varias palabras marcadas como `phrase`.

### C5. Endpoints

- `GET /api/v1/topics` → lista ordenada por categoría y nombre: `{ id, slug, name, category, totalWords }`. (`startedWords` se agrega en el corte 5.)
- `GET /api/v1/words` con filtros opcionales `topicId` (UUID), `cefrLevel`, `page` (desde 1), `pageSize` (1–100, por defecto 20) → `{ items, total, page, pageSize }`, ordenado por `term`. Cada elemento: `{ id, term, meaningEs, exampleEn, partOfSpeech, cefrLevel, topic: { id, slug, name } }`. `exampleEn` se devuelve sin las llaves. (Los campos de progreso se agregan en el corte 5.)
- `topicId` inexistente → `404 TOPIC_NOT_FOUND`; parámetros inválidos → `400 VALIDATION_ERROR`.
- DTOs documentados en Swagger.

### C6. Pruebas

- Unitarias: validación del contenido (cada regla), conversión de `exampleEn`, usuario actual.
- e2e: el seed contra `fluento-db-test` con un contenido de prueba pequeño (y que correrlo dos veces no duplica); `GET /topics`; `GET /words` con cada filtro, paginación, `TOPIC_NOT_FOUND` y `VALIDATION_ERROR`.
- Una prueba unitaria que valida los 12 archivos reales de `content/seed/`.

## Verificación final

1. `pnpm migration:run` y `pnpm seed` sobre `fluento-db`: 12 temas y 300 palabras; un segundo `pnpm seed` no cambia los conteos.
2. Swagger muestra los dos endpoints nuevos con sus DTOs.
3. `GET /api/v1/words?topicId=<meetings>&cefrLevel=B1` devuelve 14 palabras.
4. Lint, build, pruebas unitarias y e2e en verde.
