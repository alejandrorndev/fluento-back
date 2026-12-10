# Ajuste: seguir aprendiendo después de la meta diaria

Fecha: 2026-12-10

## Problema

Tras completar la sesión del día, el cupo de 10 palabras nuevas queda agotado y la app solo dice "¡Estás al día!". Quien quiere seguir aprendiendo no puede.

## Solución

El cupo diario pasa a ser una **meta**, no un tope. Se agrega una sesión **extra** que trae palabras nuevas aunque la meta ya esté cumplida.

## Back

### S1. Sesión extra

- `POST /api/v1/study-sessions` acepta `mode: 'daily' | 'extra'` (opcional, por defecto `daily`), además de `topicId`.
- `daily`: igual que hoy (repasos pendientes y nuevas hasta completar el cupo diario restante).
- `extra`: repasos pendientes como siempre y hasta `gameConfig.session.extraNewWords` (10) palabras nuevas **sin mirar el cupo diario**, con el mismo orden por nivel y el mismo filtro de tema. El total sigue limitado a `maxExercises` (15).
- `NOTHING_TO_STUDY` en `extra` solo si no hay repasos pendientes ni palabras nunca vistas (del tema, si hay tema).
- Si hay una sesión abierta, se devuelve esa, como hoy.
- El bono diario y la racha no cambian: el bono es solo para la primera sesión completada del día.

### S2. Panel

`dashboard.today` agrega `unseenWords: number`: palabras nunca vistas por el usuario (sin filtro de tema). Permite saber si se puede "aprender más".

### S3. Pruebas

- e2e: tras agotar el cupo diario, `mode: 'daily'` responde `NOTHING_TO_STUDY` y `mode: 'extra'` crea una sesión con 10 nuevas; una segunda sesión `extra` el mismo día trae otras 10; `extra` con tema respeta el tema; `extra` sin palabras nunca vistas y sin repasos responde `NOTHING_TO_STUDY`; `mode` inválido → `400`.
- El bono diario no se da en la sesión extra si ya hubo una sesión completada ese día.
- `unseenWords` en el panel.

## Front

### S4. Botones para seguir

- **Resumen de sesión:** botón principal "Aprender 10 palabras más" (sesión `extra`, mismo tema que la sesión terminada si tenía) y secundario "Volver al inicio". Si `unseenWords` es 0, en su lugar: "🏆 ¡Aprendiste todas las palabras!" con enlace a "Mi vocabulario".
- **Tarjeta "Hoy" del panel, estado al día:** debajo de "¡Estás al día!" y la fecha del próximo repaso, "¿Quieres seguir? Aprende 10 palabras más" con el selector de tema y el botón (sesión `extra`).
- **`/study` y el estado "¡Estás al día!":** el mismo botón.
- Texto aclaratorio: "Ya cumpliste tu meta de hoy. Estas palabras son extra: no dan bono, pero suman puntos."
- Si la sesión extra con tema responde `NOTHING_TO_STUDY`, aviso en línea ("En «Viajes» ya aprendiste todas las palabras") como hoy.

### S5. Pruebas

Botón en el resumen envía `mode: 'extra'` (y el tema), botón en el panel al día, estado "aprendiste todas las palabras", aviso por tema agotado.

## Convenciones

Rama `develop`, un commit por repositorio. Jest y ESLint. El front usa un archivo provisional `src/features/study/extra-api-types.ts` hasta regenerar tipos.

## Verificación final

1. Tras completar la sesión del día, el resumen ofrece "Aprender 10 palabras más" y crea una sesión con 10 palabras nuevas.
2. El panel al día ofrece lo mismo.
3. La sesión extra no da bono diario, pero suma puntos.
4. Lint, build y todas las pruebas en verde en ambos repos.
