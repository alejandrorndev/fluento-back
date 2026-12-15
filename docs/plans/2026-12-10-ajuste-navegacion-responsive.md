# Ajuste: navegación de app web y diseño responsive

Fecha: 2026-12-10

## Problema

- El menú superior no cabe: en computador y tablet "Supervivencia" queda oculto tras un desplazamiento horizontal; en celular la cabecera ocupa tres filas.
- El contenido vive en una columna de 768 px aun en pantallas grandes: se siente como una página, no como una app web.
- Los grupos de filtros y temas se desplazan en horizontal en celular.
- Vienen Gramática y Logros: el menú debe admitir 6 secciones.

## Solución

### Navegación (`AppShell`)

Secciones, en orden: Inicio (`/`), Estudiar (`/study`), Mi vocabulario (`/vocabulary`), Supervivencia (`/survival`). Preparada para agregar Gramática (`/grammar`) y Logros (`/achievements`) con una sola entrada en la lista de navegación. Cada sección tiene icono SVG propio (no emoji), nombre largo y nombre corto.

| Ancho | Navegación |
|---|---|
| **≥ 1024 px** (app web) | Menú lateral fijo a la izquierda (~248 px): logo y "Fluento" arriba; secciones con icono y nombre; abajo racha, puntos/nivel y cambio de tema. El contenido ocupa el resto, centrado con máximo ~1120 px. |
| **640–1023 px** | Barra lateral delgada (~80 px) solo con iconos; el nombre aparece como etiqueta flotante al pasar el mouse o con el foco del teclado (y siempre como nombre accesible). Racha, puntos y tema en una barra superior delgada. |
| **< 640 px** | Barra superior de una fila (logo, racha, puntos). Barra de pestañas fija abajo con 5 botones (icono + nombre corto): Inicio, Estudiar, Palabras, Jugar y **Más**. "Más" abre una hoja inferior (diálogo accesible) con las secciones que no caben (Gramática y Logros cuando existan), el cambio de tema y "Estado del sistema". Respeta `env(safe-area-inset-bottom)` y el contenido deja espacio para la barra. |

- Nunca hay desplazamiento horizontal en ningún ancho (de 320 a 1920 px).
- La sección activa se marca con `aria-current="page"` y estilo visible; foco visible en todo.
- "Estado del sistema" pasa al pie del menú lateral y a "Más".
- Las pantallas de sesión de estudio y partida de Supervivencia mantienen la navegación (no se oculta).

### Páginas

- **Panel:** en ≥ 1024 px, dos columnas: "Hoy" (ancha) a la izquierda; racha/puntos/nivel, Supervivencia y progreso del vocabulario a la derecha. En tablet, una o dos columnas según quepa; en celular, una.
- **Mi vocabulario:** filtros en un panel que en ≥ 1024 px puede ir a la izquierda o arriba en filas; tarjetas en 1/2/3 columnas (celular/tablet/computador) con altura igual por fila.
- **Estudiar y Supervivencia:** el ejercicio centrado con ancho de lectura cómodo (máx. ~720 px) aun en pantallas grandes; resúmenes en cuadrícula.
- Todos los grupos de chips (temas, filtros) **envuelven** en varias filas; nada se desplaza en horizontal.
- Tipografía y espaciados escalan suavemente entre tamaños.

## Verificación

Capturas en 360, 390, 768, 1024, 1280, 1440 y 1920 px, modo claro y oscuro, de `/`, `/study`, `/vocabulary`, `/survival` y `/status`; ningún desplazamiento horizontal (`document.documentElement.scrollWidth <= innerWidth`). Pruebas de la navegación (enlaces, `aria-current`, hoja "Más" con foco atrapado y Escape). `pnpm lint && pnpm format:check && pnpm test && pnpm build`.
