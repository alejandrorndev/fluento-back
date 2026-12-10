# Plan de implementación, corte 2: contenido (front)

Fecha: 2026-12-10
Spec: `docs/specs/2026-12-10-fase-0-1-design.md` (secciones 2.3, 5.1 `GET /topics` y `GET /words`, 5.4 y fila 2 de la sección 8). Back del corte: `2026-12-10-corte-2-contenido-back.md` (sección C5 define el contrato exacto de este corte).

## Objetivo

Pantalla "Mi vocabulario" en `/vocabulary`: lista paginada de las palabras con filtros por tema y nivel. Sin datos de progreso (las cajas llegan en el corte 5).

## Convenciones

- Repo `fluento-front`, rama `develop`. **Todo el corte va en un solo commit.**
- Jest y ESLint. Antes del commit: `pnpm lint && pnpm format:check && pnpm test && pnpm build`.
- **Tipos de la API:** se usan los generados en `src/shared/api/schema.d.ts`. Mientras el back del corte no esté listo, los tipos de `/topics` y `/words` viven en un único archivo provisional `src/features/vocabulary/api-types.ts`, escrito a partir de la sección C5 del plan del back. Antes del commit se ejecuta `pnpm gen:api` con el back nuevo y se elimina ese archivo.

## Tareas

### V1. Datos

- `useTopics()` (`GET /api/v1/topics`) y `useWords(filters)` (`GET /api/v1/words`) con TanStack Query, usando el cliente y `ApiError` existentes. La clave de consulta incluye los filtros; al cambiar de página se conserva la lista anterior mientras carga la nueva (`placeholderData`).
- Los filtros viven en la URL (`?topic=<slug>&level=B1&page=2`), para que recargar o compartir el enlace conserve la vista. El slug se traduce a `topicId` con la lista de temas.

### V2. Pantalla

- Encabezado "Mi vocabulario" con el total de palabras que cumplen el filtro.
- Filtros:
  - **Tema:** chips agrupados por categoría ("General" y "Trabajo") más "Todos"; cada chip muestra su número de palabras.
  - **Nivel:** chips A2, B1, B2 más "Todos".
- Lista de tarjetas de palabra: término grande, tipo de palabra y nivel como etiquetas de color, significado en español, frase de ejemplo en inglés con la palabra resaltada (el back devuelve la frase sin marcas; el front resalta las apariciones del término sin distinguir mayúsculas), nombre del tema.
- Paginación de 20 en 20 con "Anterior" / "Siguiente" y "Página X de Y".
- Estados: esqueletos al cargar; `ErrorState` con reintento; vacío ("No hay palabras con estos filtros" y botón para limpiar filtros).
- Estilo de juego colorido con los tokens del tema, claro y oscuro, usable desde 360 px (filtros con desplazamiento horizontal en pantallas pequeñas).
- Textos en español; tipos de palabra traducidos (sustantivo, verbo, adjetivo, adverbio, expresión).

### V3. Navegación

- En la cabecera, enlaces "Inicio" (`/`) y "Mi vocabulario" (`/vocabulary`), con el enlace activo destacado. En pantallas pequeñas siguen visibles (sin menú desplegable).

### V4. Pruebas

Con MSW y `renderWithProviders`:

- Carga la lista y muestra término, significado, etiquetas y tema.
- Filtrar por tema y por nivel actualiza la URL y la petición (comprobar los parámetros recibidos por el handler).
- Abrir `/vocabulary?topic=meetings&level=B1` aplica los filtros desde el inicio.
- Paginación: "Siguiente" pide la página 2; "Anterior" deshabilitado en la página 1 y "Siguiente" en la última.
- Estado vacío y botón de limpiar filtros.
- Error con reintento.
- Resaltado del término en la frase (prueba unitaria de la función).
- Navegación de la cabecera: el enlace activo cambia según la ruta.

## Verificación final

1. Con el back del corte 2 corriendo y el seed aplicado, `/vocabulary` muestra 300 palabras en 15 páginas; filtrar por "Reuniones" y B1 deja 14.
2. Recargar con filtros en la URL conserva la vista.
3. Funciona en claro y oscuro y a 360 px.
4. Lint, formato, pruebas y build en verde; `pnpm gen:api` sin cambios pendientes y sin el archivo de tipos provisional.
