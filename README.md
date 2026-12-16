# fluento-back

API de **Fluento**, una app web gamificada para aprender inglés desde el español.

Fluento combina vocabulario, repaso espaciado y mecánicas de juego (puntos, niveles y rachas) para practicar un poco cada día. Las explicaciones van en español; los ejemplos y ejercicios, en inglés. Es un proyecto personal de práctica de desarrollo pensado para crecer hasta ser un producto con varios usuarios.

Este repositorio contiene la API (NestJS), las migraciones, el contenido precargado y **todos los specs y planes** del proyecto (`docs/`). La aplicación web está en [fluento-front](https://github.com/alejandrorndev/fluento-front).

## Contenido

- [Funcionalidades](#funcionalidades)
- [Hoja de ruta](#hoja-de-ruta)
- [Stack](#stack)
- [Requisitos](#requisitos)
- [Puesta en marcha](#puesta-en-marcha)
- [URLs](#urls)
- [API](#api)
- [Scripts](#scripts)
- [Estructura del proyecto](#estructura-del-proyecto)
- [Lecciones de gramática](#lecciones-de-gramática)
- [Pruebas y calidad](#pruebas-y-calidad)
- [Versiones](#versiones)
- [Flujo de trabajo](#flujo-de-trabajo)

## Funcionalidades

- **Vocabulario:** 420 palabras de nivel A1 a B2 en 12 temas (vida cotidiana y trabajo), cada una con significado, frase de ejemplo y traducción.
- **Repaso espaciado:** 5 cajas de Leitner. Un acierto sube la palabra de caja y la aleja en el tiempo (1, 2, 4, 8 o 16 días); un fallo la devuelve a la caja 1.
- **Sesión diaria:** hasta 15 ejercicios que mezclan repasos pendientes y palabras nuevas según la meta diaria, con filtro opcional por tema.
- **Sesiones extra:** cumplida la meta del día, se puede seguir aprendiendo con más palabras nuevas.
- **Dos tipos de ejercicio:** opción múltiple (elegir el significado entre 4 opciones) y escritura (completar la frase con la palabra que falta). Un fallo agrega un reintento al final de la sesión.
- **Juego:** puntos por acierto, bono cada 5 aciertos seguidos, bono diario, nivel de juego, racha diaria y récord de racha.
- **Progreso continuo** (corte 5.1): "lo que ganas es tuyo". En todos los ejercicios cada respuesta se guarda y acredita sus puntos al momento; terminar suma solo el bono de cierre (sesión perfecta, final nuevo, primera aprobación…) y abandonar no quita nada. La **primera respuesta del día**, en cualquier ejercicio y aunque sea incorrecta, mueve la racha y da el bono diario (30). Los logros se evalúan en cada respuesta. Todo lo que se deja a medias se puede retomar ("Continuar").
- **Panel:** resumen del día, progreso del vocabulario, estadísticas de juego, próxima lección de gramática, diálogos, historias, Escuchar, Pronunciar y logros desbloqueados.
- **Elegir nivel:** el usuario elige su nivel de inglés (A1–B2), que ordena las palabras nuevas que se le proponen.
- **Mi vocabulario:** listado de palabras con su progreso y filtros por tema, nivel y caja.
- **Supervivencia:** se desbloquea con 20 palabras empezadas. Partida con 5 vidas y ejercicios al azar, sin repetir, de las palabras ya empezadas; cada error quita una vida. 5 puntos por acierto (se suman al momento) y récord de la mejor partida. No toca el repaso espaciado. Una sola partida abierta a la vez, que se puede abandonar.
- **Palabras propias:** el usuario agrega, edita y borra sus palabras (hasta 500), que van al tema "Mis palabras", solo las ve él y entran al estudio antes que las palabras nuevas del seed. Si no tienen ejemplo, el ejercicio de escritura pide escribir la palabra a partir de su significado.
- **Gramática:** 12 lecciones de A1 a B1 (`content/grammar/`), cada una con explicación en español, tabla opcional, ejemplos y 10 ejercicios de opción múltiple (`choice`) y de ordenar palabras (`order`). Cada ejercicio se comprueba y se guarda al responderlo, y un intento a medias se retoma (uno abierto por lección). Se aprueba con 70 % de aciertos o más, y aprobar una lección desbloquea la siguiente. 5 puntos por acierto en cada intento, sumados al responder, más 20 la primera vez que se aprueba.
- **Diálogos:** 12 conversaciones guionadas de A1 a B2 (`content/dialogues/`), con ramas. En cada turno hay 3 opciones barajadas: la mejor da 5 puntos, la aceptable 2 y la no adecuada 0; la calidad y el feedback llegan tras elegir. Los puntos de cada turno se suman al momento y al terminar se agregan 10 la primera vez que se completa el diálogo, y cada diálogo guarda sus estrellas (1–3). Una sola partida abierta por diálogo, que se puede abandonar.
- **Historias:** 6 relatos de A1 a B1 (`content/stories/`) con 24 finales en total. El glosario se marca en el texto con `{{palabra|traducción|tipo}}` y permite agregar la palabra a "Mis palabras". Una pregunta de comprensión desbloquea cada decisión, y la respuesta correcta no se envía antes de responder. Cada pregunta acertada suma 5 puntos al responderla, y llegar a un final nuevo suma 10. Una sola lectura abierta por historia, que se puede abandonar.
- **Escuchar:** sesiones de 10 ítems a partir de las palabras que el usuario ya estudió (primero las de repaso) y, si faltan, del seed de su nivel: 6 `choose` (elegir entre 4 términos el que se oyó) y 4 `dictation` (escribir el término o la frase de ejemplo, si tiene 8 palabras o menos). El dictado tolera errores de ortografía: con una distancia de Levenshtein de hasta 1 por cada 6 caracteres es `almost` y cuenta como correcto. Cada respuesta suma al momento 5 puntos por `choose` correcto y 8 por dictado correcto; al completar, +10 si la sesión es perfecta. Una sola sesión activa, que se puede retomar; no toca el repaso espaciado.
- **Pronunciar:** sesiones de 8 ítems del nivel del usuario: 5 palabras y 3 frases (ejemplos del vocabulario y líneas de los diálogos). El front envía el texto que reconoció el navegador (nunca audio) y el back lo puntúa palabra por palabra (`src/common/speech/score.ts`): `excellent` (0.9 o más), `good` (0.6 o más) o `retry`. Hasta 3 intentos por ítem (cuenta el mejor) y se puede saltar. Cada intento suma al momento 5 puntos por `excellent` y 2 por `good` (si el ítem mejora, solo la diferencia), con un tope de 100 puntos de pronunciación por día; completar no da bono. Una sola sesión activa, que se puede retomar; no toca el repaso espaciado.
- **Voz en el navegador:** la lectura en voz alta (🔊), los ajustes de voz (acento en-US o en-GB, voz y velocidad) y el 🎤 "Di tu respuesta" de los diálogos viven solo en el front, con la Web Speech API; el 🎤 de los diálogos no llama a la API ni da puntos.
- **Logros:** 33 logros (sesiones, palabras empezadas y dominadas, racha, nivel, Supervivencia, palabras propias, gramática, tema completo, diálogos, historias, Escuchar, Pronunciar y crear la cuenta). Se evalúan cada vez que se acredita progreso (cada respuesta y cada cierre, en todos los ejercicios), al crear una palabra propia y al registrarse; esas respuestas traen `newAchievements`. `GET /achievements` desbloquea también los que el usuario ya merecía (retroactivos). Los logros no dan puntos.

- **Usuarios:** cada persona tiene su propio progreso. Se entra como **invitado** con solo un nombre y se recibe un **código de recuperación** (`palabra-palabra-palabra-NNNN`, se muestra una sola vez) para volver desde otro navegador. El invitado puede **crear una cuenta** con correo y contraseña (argon2id) sobre el mismo usuario, sin perder nada; desde ahí entra con correo y contraseña y el código deja de servir. Una cuenta puede cambiar su nombre, correo y contraseña, cerrar la sesión en todos los dispositivos y borrarse con todo su progreso.
- **Sesiones:** cookie `httpOnly` `fluento_session` (`SameSite=Lax`, `Secure` en producción) con un token aleatorio del que la base solo guarda el SHA-256. Duran 365 días deslizantes para invitados y 30 para registrados, con un tope absoluto de 180 días; se renuevan como mucho una vez al día. Las mutaciones con un `Origin` distinto de `CORS_ORIGIN` se rechazan (403 `FORBIDDEN_ORIGIN`).
- **Límites de intentos** (en memoria, 429 `TOO_MANY_ATTEMPTS` con `Retry-After`): por IP (IPv6 agrupado por /64) en crear invitado, recuperar, iniciar sesión, registrarse y "Continuar como …"; por usuario en registrarse y en lo que pide la contraseña actual; y un tope global de 300 códigos de recuperación fallidos por hora.

**Navegadores y privacidad:** la lectura en voz alta funciona en Chrome, Edge, Safari y Firefox. El reconocimiento de voz (Pronunciar y el 🎤 de los diálogos) solo funciona en Chrome y Edge, que envían el audio a los servidores de Google o de Microsoft para reconocerlo; Fluento no recibe ni guarda audio. El micrófono exige HTTPS o `localhost`.

## Hoja de ruta

| Fase | Qué se construye                                                                                                                        | Estado                                                                                                                 |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 0    | Cimientos: repositorios, base de datos, migraciones, pruebas, usuario fijo                                                              | ✅ Hecha                                                                                                               |
| 1    | Núcleo de aprendizaje: vocabulario, repaso espaciado, puntos, nivel, racha, panel                                                       | ✅ Hecha                                                                                                               |
| 2    | Más asignaturas sin IA: Supervivencia, palabras propias, Gramática, logros                                                              | ✅ Hecha                                                                                                               |
| 3    | Diálogos e historias guionados: conversaciones con personajes e historias con decisiones, sin IA                                        | ✅ Hecha ([spec](docs/specs/2026-12-15-fase-3-design.md))                                                              |
| 4    | Voz: listening y pronunciación                                                                                                          | ✅ Hecha ([spec](docs/specs/2026-12-15-fase-4-design.md))                                                              |
| 5    | Usuarios: registro opcional, invitado con nombre y código de recuperación, cuenta con correo y contraseña. Corte 5.1: progreso continuo | ✅ Hecha ([spec](docs/specs/2026-12-15-fase-5-design.md), [5.1](docs/specs/2026-12-15-corte-5-1-progreso-continuo.md)) |
| 6    | Despliegue gratis y sin tarjeta: Vercel o Netlify, Render Free y Neon Free; restablecer la contraseña por correo, CI                    | Pendiente                                                                                                              |
| 7    | Capa de IA: corrección de redacción, ejercicios según errores, prueba de ubicación, modo libre en diálogos, generación de historias     | Pendiente                                                                                                              |

Detalle en [`docs/specs/2026-12-10-vision-general.md`](docs/specs/2026-12-10-vision-general.md); el diseño de la fase 2, en [`docs/specs/2026-12-10-fase-2-design.md`](docs/specs/2026-12-10-fase-2-design.md), el de la fase 3, en [`docs/specs/2026-12-15-fase-3-design.md`](docs/specs/2026-12-15-fase-3-design.md), el de la fase 4, en [`docs/specs/2026-12-15-fase-4-design.md`](docs/specs/2026-12-15-fase-4-design.md), y el de la fase 5, en [`docs/specs/2026-12-15-fase-5-design.md`](docs/specs/2026-12-15-fase-5-design.md), con su corte 5.1 (Progreso continuo) en [`docs/specs/2026-12-15-corte-5-1-progreso-continuo.md`](docs/specs/2026-12-15-corte-5-1-progreso-continuo.md). La IA quedó para la última fase, y el antiguo "Producto" se dividió en Usuarios (fase 5) y Despliegue (fase 6) (cambios del 2026-12-15). Lo que sigue es la fase 6, Despliegue, que trae también restablecer la contraseña por correo; después, la 7, IA.

**Plan de la fase 6** (hosting gratis y sin tarjeta; detalle en la visión general):

- Back en **Render Free**: se duerme tras 15 minutos sin uso y el arranque en frío tarda alrededor de 1 minuto. Mientras tanto el front muestra "Despertando el servidor…"; un pinger gratis (cron-job.org o UptimeRobot) es opcional.
- Base en **Neon Free**: PostgreSQL sin vencimiento, 1 GB, con SSL. No se usa el Postgres gratis de Render, que vence a los 30 días.
- Front en **Vercel** o **Netlify**, con un proxy de `/api/*` hacia el back para que la cookie `SameSite=Lax` siga siendo del mismo sitio. Detrás del proxy hay que fijar `TRUST_PROXY_HOPS`.
- Correo de restablecer la contraseña con el plan gratis de **Resend** o **Brevo**.

## Stack

| Capa              | Tecnología                                                       |
| ----------------- | ---------------------------------------------------------------- |
| Lenguaje          | TypeScript (ESM) sobre Node 24                                   |
| Framework         | NestJS 12                                                        |
| Base de datos     | PostgreSQL 16 o superior, con TypeORM 1.x (`synchronize: false`) |
| Validación        | `class-validator` (entradas) y Joi (variables de entorno)        |
| Documentación API | `@nestjs/swagger` (OpenAPI)                                      |
| Pruebas           | Jest (modo ESM con `@swc/jest`) y Supertest                      |
| Calidad           | ESLint y Prettier                                                |
| Paquetes          | pnpm                                                             |

| Repositorio                                                      | Contenido                                   |
| ---------------------------------------------------------------- | ------------------------------------------- |
| [fluento-back](https://github.com/alejandrorndev/fluento-back)   | API, migraciones, contenido, specs y planes |
| [fluento-front](https://github.com/alejandrorndev/fluento-front) | Aplicación web (React)                      |

El contrato entre ambos es el documento OpenAPI que publica esta API; el front genera sus tipos a partir de él.

## Requisitos

- Node 24 (ver `.nvmrc`).
- pnpm (la versión está fijada en `packageManager` de `package.json`; con `corepack enable` se usa la correcta).
- PostgreSQL 16 o superior con dos bases:
  - `fluento-db`: desarrollo.
  - `fluento-db-test`: pruebas de integración.

## Puesta en marcha

1. Instalar dependencias:

   ```bash
   pnpm install
   ```

2. Copiar `.env.example` a `.env` y completar los valores reales:

   ```bash
   cp .env.example .env
   ```

   | Variable                  | Ejemplo                                                        | Para qué                                                                                                                                                                                                                                 |
   | ------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `PORT`                    | `3000`                                                         | Puerto de la API (3000 por defecto)                                                                                                                                                                                                      |
   | `DATABASE_URL`            | `postgres://postgres:CHANGE_ME@localhost:5440/fluento-db`      | Conexión a `fluento-db`                                                                                                                                                                                                                  |
   | `DATABASE_URL_TEST`       | `postgres://postgres:CHANGE_ME@localhost:5440/fluento-db-test` | Conexión a `fluento-db-test` (solo pruebas e2e)                                                                                                                                                                                          |
   | `CORS_ORIGIN`             | `http://localhost:5173`                                        | Origen del front permitido por CORS                                                                                                                                                                                                      |
   | `NODE_ENV`                | `development`                                                  | `development` (por defecto), `test` o `production`. En `production` la cookie es `Secure` y se aplican las prohibiciones de abajo                                                                                                        |
   | `DEFAULT_USER_ID`         | un UUID                                                        | Opcional y **solo para desarrollo local**: habilita "Continuar como …" con el usuario fijo que crea `pnpm seed`. Prohibido con `NODE_ENV=production`                                                                                     |
   | `DB_MIGRATIONS_RUN`       | `true`                                                         | `true` aplica las migraciones pendientes al arrancar la app (opcional, `false` por defecto)                                                                                                                                              |
   | `AUTH_RATE_LIMIT_ENABLED` | `true`                                                         | `false` desactiva los límites de intentos (lo usa `.env.test`). Opcional, `true` por defecto; con `NODE_ENV=production` no se puede apagar                                                                                               |
   | `TRUST_PROXY_HOPS`        | `1`                                                            | Opcional: saltos de proxy de confianza para calcular la IP del cliente (`trust proxy` de Express). Solo un entero de 0 a 10; sin él no se confía en `X-Forwarded-For`. En producción (Render detrás de Vercel) es `2`                    |
   | `MAIL_PROVIDER`           | `log`                                                          | Cómo salen los correos (restablecer la contraseña): `log` (por defecto) no envía nada y escribe en el log del back el destinatario y el enlace; `brevo` los envía con Brevo. Con `NODE_ENV=production` es obligatoria y debe ser `brevo` |
   | `BREVO_API_KEY`           | `xkeysib-…`                                                    | API key de Brevo. Obligatoria con `MAIL_PROVIDER=brevo`; secreta (nunca va al log)                                                                                                                                                       |
   | `MAIL_FROM_EMAIL`         | `hola@tu-dominio.com`                                          | Remitente, verificado en Brevo. Obligatoria con `MAIL_PROVIDER=brevo`                                                                                                                                                                    |
   | `MAIL_FROM_NAME`          | `Fluento`                                                      | Opcional: nombre del remitente (`Fluento` por defecto)                                                                                                                                                                                   |

   La app no arranca si falta una variable obligatoria o tiene un formato inválido.

   Las e2e cargan además `.env.test` (antes que `.env`), con `AUTH_RATE_LIMIT_ENABLED=false`.

3. Aplicar las migraciones:

   ```bash
   pnpm migration:run
   ```

   Con `DB_MIGRATIONS_RUN=true` en `.env` no hace falta: la app las aplica al arrancar.

4. Cargar el contenido inicial (12 temas y 420 palabras de `content/seed/`, 12 lecciones de gramática de `content/grammar/`, 12 diálogos de `content/dialogues/` y 6 historias de `content/stories/`) y, si `DEFAULT_USER_ID` está configurado, crear el usuario fijo:

   ```bash
   pnpm seed
   ```

   Valida todos los archivos antes de escribir y, si algo está mal, indica archivo, palabra o ejercicio y campo. Se puede correr las veces que haga falta: no duplica nada.

5. Levantar la API en modo desarrollo:

   ```bash
   pnpm start:dev
   ```

6. Abrir Swagger en http://localhost:3000/api/docs para explorar y probar la API.

## URLs

| Qué                                                 | URL                                 |
| --------------------------------------------------- | ----------------------------------- |
| API (prefijo `/api/v1`)                             | http://localhost:3000/api/v1        |
| Salud de la API y la base                           | http://localhost:3000/api/v1/health |
| Ping (sin tocar la base)                            | http://localhost:3000/api/v1/ping   |
| Swagger                                             | http://localhost:3000/api/docs      |
| OpenAPI en JSON (de aquí genera sus tipos el front) | http://localhost:3000/api/docs-json |

## API

Todas las rutas llevan el prefijo `/api/v1`; Swagger documenta cada cuerpo, respuesta y código de error. Todas exigen una sesión (cookie `fluento_session`) y actúan sobre su usuario, salvo las públicas: `GET /health`, `GET /ping`, `POST /auth/guest`, `POST /auth/recover`, `POST /auth/login`, `GET /auth/default-user`, `POST /auth/default-user/claim`, `POST /auth/logout`, `POST /auth/password-reset/request`, `POST /auth/password-reset/verify` y `POST /auth/password-reset/confirm`. Las demás, sin sesión, responden 401 `UNAUTHENTICATED`.

| Grupo            | Rutas                                                                                                                                      | Para qué                                                                                                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `health`         | `GET /health`, `GET /ping`                                                                                                                 | Estado de la API y de la base, con la versión y el commit desplegados; `/ping` solo dice que la API está despierta                                                                                                                                  |
| `topics`         | `GET /topics`                                                                                                                              | Temas disponibles (incluye "Mis palabras" si el usuario tiene alguna)                                                                                                                                                                               |
| `words`          | `GET /words`                                                                                                                               | Palabras con el progreso del usuario (las del seed y las propias), con filtros por tema, nivel y caja                                                                                                                                               |
| `my-words`       | `GET /my-words`, `POST /my-words`, `PATCH /my-words/:id`, `DELETE /my-words/:id`                                                           | Listar, agregar, editar y borrar palabras propias                                                                                                                                                                                                   |
| `study-sessions` | `POST /study-sessions`, `GET /study-sessions/:id`, `POST /study-sessions/:id/answers`, `POST /study-sessions/:id/complete`                 | Crear (diaria o extra) o retomar una sesión, responder y completarla                                                                                                                                                                                |
| `survival`       | `GET /survival`                                                                                                                            | Estado de Supervivencia: desbloqueo, récord y partida abierta                                                                                                                                                                                       |
| `survival-runs`  | `POST /survival-runs`, `GET /survival-runs/:id`, `POST /survival-runs/:id/answers`, `POST /survival-runs/:id/abandon`                      | Empezar (o retomar la abierta) una partida, responder y abandonarla                                                                                                                                                                                 |
| `grammar`        | `GET /grammar/lessons`, `GET /grammar/lessons/:slug`                                                                                       | Camino de lecciones con su estado (`locked`, `available`, `passed`) y `openAttemptId`, y una lección con su explicación, tabla y ejemplos                                                                                                           |
| `grammar`        | `POST /grammar/lessons/:slug/attempts`, `GET /grammar/attempts/:id`                                                                        | Empezar un intento (201) o retomar el abierto de la lección (200), y verlo con lo ya respondido                                                                                                                                                     |
| `grammar`        | `POST /grammar/attempts/:id/answers`, `POST /grammar/attempts/:id/submit`                                                                  | Responder un ejercicio (se corrige, se guarda y suma al momento) y terminar el intento (puntaje, desbloqueo y bono de primera aprobación)                                                                                                           |
| `dialogues`      | `GET /dialogues`, `GET /dialogues/:slug`, `POST /dialogues/:slug/runs`                                                                     | Diálogos con estrellas, estado y `activeRunId`, un diálogo y empezar (o retomar la abierta) una partida                                                                                                                                             |
| `dialogue-runs`  | `GET /dialogue-runs/:id`, `POST /dialogue-runs/:id/choices`, `POST /dialogue-runs/:id/abandon`                                             | Ver la partida, elegir una opción del turno y abandonarla                                                                                                                                                                                           |
| `stories`        | `GET /stories`, `GET /stories/:slug`, `POST /stories/:slug/runs`                                                                           | Historias con sus finales descubiertos y `activeRunId`, una historia y empezar (o retomar la abierta) una lectura                                                                                                                                   |
| `story-runs`     | `GET /story-runs/:id`, `POST /story-runs/:id/answer`, `POST /story-runs/:id/decide`, `POST /story-runs/:id/abandon`                        | Ver la lectura, responder la pregunta, tomar la decisión y abandonarla                                                                                                                                                                              |
| `listening`      | `POST /listening/sessions`, `GET /listening/sessions/:id`, `POST /listening/sessions/:id/answers`, `POST /listening/sessions/:id/complete` | Crear una sesión de Escuchar (abandona la activa), retomarla, responder un ítem y completarla                                                                                                                                                       |
| `pronunciation`  | `POST /pronunciation/sessions`, `GET /pronunciation/sessions/:id`, `POST /pronunciation/sessions/:id/complete`                             | Crear una sesión de Pronunciar (abandona la activa), retomarla y completarla                                                                                                                                                                        |
| `pronunciation`  | `POST /pronunciation/sessions/:id/attempts`, `POST /pronunciation/sessions/:id/items/:itemId/skip`                                         | Enviar un intento con las alternativas que reconoció el navegador y saltar un ítem                                                                                                                                                                  |
| `achievements`   | `GET /achievements`                                                                                                                        | Catálogo de logros con el estado y el avance del usuario; antes desbloquea los retroactivos                                                                                                                                                         |
| `auth`           | `POST /auth/guest`, `POST /auth/recover`, `GET /auth/default-user`, `POST /auth/default-user/claim`, `POST /auth/logout`                   | Crear un invitado (201, con el código), entrar con el código, "Continuar como …" con el usuario fijo y cerrar la sesión (204, idempotente)                                                                                                          |
| `auth`           | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout-all`                                                                         | Crear la cuenta sobre el invitado (201), iniciar sesión con correo y contraseña y cerrar todas las sesiones (204)                                                                                                                                   |
| `auth`           | `POST /auth/password-reset/request`, `POST /auth/password-reset/verify`, `POST /auth/password-reset/confirm`                               | Pedir el correo para restablecer la contraseña (202 siempre), comprobar el token del enlace sin consumirlo (204) y elegir una contraseña nueva con él (204; cierra todas las sesiones). Ver [Restablecer la contraseña](#restablecer-la-contraseña) |
| `me`             | `GET /me`, `PATCH /me`                                                                                                                     | Usuario de la sesión (tipo, correo, si tiene código) y cambiar el nombre (2–30) o el nivel de inglés                                                                                                                                                |
| `me`             | `POST /me/recovery-code`, `PATCH /me/email`, `PATCH /me/password`, `DELETE /me`                                                            | Generar un código nuevo (invitados; cierra las demás sesiones), cambiar correo o contraseña (registrados, con la contraseña actual) y borrar la cuenta (204)                                                                                        |
| `me/stats`       | `GET /me/stats`                                                                                                                            | Puntos, nivel de juego y racha                                                                                                                                                                                                                      |
| `dashboard`      | `GET /dashboard`                                                                                                                           | Datos del panel: el día, el progreso, el juego, la gramática y los logros                                                                                                                                                                           |

### Progreso en las respuestas

Desde el corte 5.1, todas las respuestas de responder y de terminar traen `progress: ProgressUpdateDto` = `{ pointsAwarded, dailyBonus, totalPoints, gameLevel, currentStreak, streakExtended, newAchievements }`: `POST /study-sessions/:id/answers` y `/complete`, `POST /grammar/attempts/:id/answers` y `/submit`, `POST /dialogue-runs/:id/choices`, `POST /story-runs/:id/answer` y `/decide`, `POST /listening/sessions/:id/answers` y `/complete`, `POST /pronunciation/sessions/:id/attempts` y `/complete`, y `POST /survival-runs/:id/answers` y `/abandon`. `dailyBonus` (30) y `streakExtended: true` llegan solo en la primera actividad del día. Lo calcula un único servicio, `ProgressAwardService` (`src/progress-award/`), dentro de la transacción de cada módulo. Los campos que ya existían (`stats`, `pointsAwarded`, `newAchievements`) se conservan y coinciden con `progress`.

### Logros en las respuestas

Las acciones que pueden desbloquear logros agregan `newAchievements` (los desbloqueados en esa acción, vacío si ninguno): todas las de la lista anterior, `POST /my-words` y `POST /auth/register` (`account-created`). Desde el corte 5.1 un logro puede llegar en cualquier respuesta, no solo al terminar.

### Panel

`GET /dashboard` devuelve los bloques `user`, `stats` (lo mismo que `GET /me/stats`), `today`, `vocabulary`, y además:

- `grammar`: `{ nextLesson, passed, total }`. `nextLesson` (`slug`, `title`, `cefrLevel`, `order`) es la primera lección disponible sin aprobar; `null` si las aprobó todas o no hay lecciones.
- `dialogues`: `{ next, completed, total }`. `next` (`slug`, `title`, `cefrLevel`) es el siguiente diálogo para jugar; `null` si no hay.
- `stories`: `{ endingsFound, endingsTotal, next }`. `next` es `{ slug, title }` de la siguiente historia; `null` si no hay.
- `listening`: `{ sessionsCompleted, bestScore, activeSessionId }`. `bestScore` es el mejor resultado (0–10) de una sesión de Escuchar completada; `null` si no hay ninguna. `activeSessionId` es la sesión activa, para "Continuar"; `null` si no hay.
- `pronunciation`: `{ sessionsCompleted, excellentTotal, activeSessionId }`: sesiones de Pronunciar completadas, ítems `excellent` en ellas y la sesión activa (`null` si no hay).
- `achievements`: `{ unlocked, total }`. Solo lee: no evalúa ni desbloquea logros.

### Formato de error

Todos los errores tienen la misma forma `{ statusCode, code, message, details? }`, con un código estable del catálogo `ErrorCode` (`src/common/errors/error-code.ts`) y un mensaje en español:

```json
{
  "statusCode": 409,
  "code": "NOTHING_TO_STUDY",
  "message": "Ya estás al día: no hay repasos ni palabras nuevas por ahora."
}
```

`details` es opcional; lo usan, por ejemplo, los `VALIDATION_ERROR` para indicar qué campos son inválidos.

### Restablecer la contraseña

Para un registrado que olvidó su contraseña (fase 6). Las tres rutas son públicas y, como toda mutación, pasan por el guard de `Origin`.

1. `POST /auth/password-reset/request` con `{ "email": "ana@example.com" }` responde **siempre 202 sin cuerpo**: no dice si el correo existe. Si hay una cuenta registrada con ese correo (sin distinguir mayúsculas), anula sus enlaces anteriores, crea un token (32 bytes aleatorios en base64url; la tabla `password_reset_tokens` guarda solo su SHA-256) que caduca en **30 minutos** y manda el correo "Restablece tu contraseña de Fluento" con el enlace `${CORS_ORIGIN}/restablecer-contrasena?token=<token>`. A un invitado o a un correo desconocido no le manda nada. El correo sale en segundo plano: si el proveedor falla, queda en el log (sin el token ni la clave) y la respuesta sigue siendo 202.
2. (Opcional) `POST /auth/password-reset/verify` con `{ "token": "<token>" }` responde **204** si el token existe, no se usó y no caducó, y 400 `PASSWORD_RESET_TOKEN_INVALID` (el mismo de abajo) si no. **No consume el token ni cambia nada**: sirve para que el front valide el enlace al abrirlo, antes de pedir la contraseña nueva. Un token ausente, que no es texto o de más de 128 caracteres responde 400 `VALIDATION_ERROR`.
3. `POST /auth/password-reset/confirm` con `{ "token": "<token>", "newPassword": "una-clave-larga" }` responde **204**: guarda la contraseña nueva (argon2id, de 8 a 128 caracteres como en el registro), marca el token usado y **cierra todas las sesiones** de la cuenta. No inicia sesión: el front manda al login. Un token inexistente, usado o caducado responde 400:

   ```json
   {
     "statusCode": 400,
     "code": "PASSWORD_RESET_TOKEN_INVALID",
     "message": "El enlace no es válido o ya caducó. Pide uno nuevo."
   }
   ```

Límites de intentos (429 `TOO_MANY_ATTEMPTS` con `Retry-After`): pedir, 5 cada 15 minutos por IP y 3 por hora por correo (exista o no la cuenta); confirmar y verificar, 10 cada 15 minutos por IP en una sola cubeta compartida (verificar no da intentos extra para adivinar tokens).

**Probar en local.** Con `MAIL_PROVIDER=log` (por defecto) no se envía nada: el back escribe en su log el destinatario y el enlace, listo para abrirlo en el navegador:

```text
[Mail] Correo (MAIL_PROVIDER=log) para ana@example.com: "Restablece tu contraseña de Fluento"
…
http://localhost:5173/restablecer-contrasena?token=…
```

Para probar el envío real en local, poner en `.env` `MAIL_PROVIDER=brevo`, `BREVO_API_KEY` y `MAIL_FROM_EMAIL` (ver [Correo con Brevo](#4-correo-con-brevo)).

## Scripts

| Script                             | Qué hace                                                                                                                                                                                                                                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm start`                       | Arranca la API ya compilada (`dist/main.js`, sin recompilar); es lo que corre Render. Ejecuta antes `pnpm build`                                                                                                                                                                            |
| `pnpm start:dev`                   | Arranca la API y la reinicia al guardar cambios; con `DB_MIGRATIONS_RUN=true` aplica también las migraciones nuevas                                                                                                                                                                         |
| `pnpm start:debug`                 | Como `start:dev`, con el inspector de Node activo                                                                                                                                                                                                                                           |
| `pnpm start:prod`                  | Igual que `pnpm start`                                                                                                                                                                                                                                                                      |
| `pnpm build`                       | Compila a `dist/`                                                                                                                                                                                                                                                                           |
| `pnpm lint`                        | ESLint sobre `src/` y `test/`                                                                                                                                                                                                                                                               |
| `pnpm format`                      | Formatea `src/` y `test/` con Prettier                                                                                                                                                                                                                                                      |
| `pnpm test`                        | Pruebas unitarias (`src/**/*.spec.ts`)                                                                                                                                                                                                                                                      |
| `pnpm test:watch`                  | Pruebas unitarias en modo observación                                                                                                                                                                                                                                                       |
| `pnpm test:cov`                    | Pruebas unitarias con cobertura (en `coverage/`)                                                                                                                                                                                                                                            |
| `pnpm test:debug`                  | Pruebas unitarias en serie con el inspector de Node                                                                                                                                                                                                                                         |
| `pnpm test:e2e`                    | Pruebas de integración (`test/**/*.e2e-spec.ts`) contra `DATABASE_URL_TEST`; aplican las migraciones pendientes al iniciar                                                                                                                                                                  |
| `pnpm migration:generate <Nombre>` | Compila y genera en `src/migrations/` una migración a partir de las entidades                                                                                                                                                                                                               |
| `pnpm migration:run`               | Compila y aplica las migraciones pendientes en `DATABASE_URL`                                                                                                                                                                                                                               |
| `pnpm migration:revert`            | Compila y revierte la última migración aplicada                                                                                                                                                                                                                                             |
| `pnpm migration:show`              | Compila y lista las migraciones indicando cuáles están aplicadas                                                                                                                                                                                                                            |
| `pnpm migration:check`             | Compila y falla si las entidades difieren del esquema de `DATABASE_URL` (que debe tener todas las migraciones aplicadas): detecta un cambio de esquema sin migración. Lo usa el CI                                                                                                          |
| `pnpm seed`                        | Compila y carga en `DATABASE_URL` el vocabulario, la gramática, los diálogos y las historias de `content/` (u otras carpetas: `--dir`, `--grammar-dir`, `--dialogues-dir` o `--stories-dir`) y el usuario fijo con sus estadísticas; es idempotente y exige no tener migraciones pendientes |
| `pnpm deploy:seed [archivo]`       | Compila, aplica las migraciones pendientes y carga el contenido en la base del archivo de entorno indicado (`.env.neon` por defecto, o `SEED_ENV_FILE`), sin leer `.env`. Ver [Despliegue](#despliegue-render--neon)                                                                        |

## Estructura del proyecto

```
content/
  seed/             vocabulario precargado: un JSON por tema
  grammar/          lecciones de gramática: un JSON por lección (NN-slug.json)
  dialogues/        diálogos guionados: un JSON por diálogo (NN-slug.json)
  stories/          historias con decisiones: un JSON por historia (NN-slug.json)
docs/
  specs/            visión general y diseño de cada fase
  plans/            planes de implementación por corte y ajustes
  bitacora/         bitácora de cada sesión de trabajo
scripts/            utilidades de la CLI (generar migraciones)
src/
  main.ts           arranque de la app
  app.setup.ts      prefijo /api/v1, CORS, validación, filtro de errores y Swagger
  app.module.ts     módulo raíz
  common/           configuración, reloj inyectable, errores, constantes del juego y puntaje de pronunciación (speech/)
  database/         conexión de TypeORM y registro de entidades y migraciones
  migrations/       migraciones versionadas
  health/           salud de la API y la base
  auth/             invitados, código de recuperación, sesiones y cookie, SessionGuard, Origin, límites de intentos, registro, login, cuenta y restablecer la contraseña por correo
  mail/             envío de correos: Mailer, BrevoMailer (producción) y LogMailer (local y pruebas)
  users/            usuario actual (@CurrentUser), GET /me y PATCH /me (nombre y nivel)
  content/          temas, palabras, palabras propias, validación del contenido y de los grafos (graph-validation.ts)
  review/           repaso espaciado (cajas de Leitner)
  study/            sesiones de estudio: armado, ejercicios y calificación
  survival/         modo Supervivencia: partidas, vidas y récord
  grammar/          lecciones, intentos y desbloqueo; validación y seed de la gramática
  dialogues/        diálogos: partidas, opciones, estrellas; validación y seed
  stories/          historias: lecturas, preguntas, decisiones y finales; validación y seed
  listening/        Escuchar: sesiones, opciones, dictado y su tolerancia
  pronunciation/    Pronunciar: sesiones, intentos, saltos y tope diario de puntos
  achievements/     catálogo de logros (en código) y su evaluación
  gamification/     puntos, nivel de juego y racha
  progress-award/   ProgressAwardService: puntos, racha, bono diario y logros de cada respuesta (corte 5.1)
  progress/         consultas del panel
  seed/             carga del contenido inicial
test/               pruebas e2e, su configuración y contenido de prueba
```

Las reglas del juego (cajas, puntos, nivel, racha, Supervivencia, gramática, logros) son funciones puras en archivos `*.rules.ts`, probadas sin base de datos; los servicios las aplican y persisten. Los valores del juego viven en `src/common/game.config.ts` y el catálogo de logros en `src/achievements/achievements.catalog.ts`.

## Lecciones de gramática

Cada lección es un JSON en `content/grammar/` llamado `NN-slug.json` (por ejemplo `01-verb-to-be.json`). Para cambiar una lección se edita su archivo y se vuelve a correr `pnpm seed`: inserta o actualiza las lecciones por `slug`, sin borrar lecciones ni tocar el progreso ni los intentos de los usuarios.

```json
{
  "slug": "verb-to-be",
  "order": 1,
  "title": "El verbo to be",
  "cefrLevel": "A1",
  "summaryEs": "Úsalo para decir quién eres, cómo estás y dónde estás.",
  "explanationEs": ["Párrafo corto 1", "Párrafo corto 2"],
  "table": {
    "headers": ["Sujeto", "Afirmativo", "Negativo"],
    "rows": [["I", "am", "am not"]]
  },
  "examples": [
    { "en": "She {{is}} a developer.", "es": "Ella es desarrolladora." }
  ],
  "exercises": [
    {
      "type": "choice",
      "promptEn": "They ___ at the office.",
      "options": ["is", "are", "am", "be"],
      "answer": "are",
      "explanationEs": "Con they se usa are."
    },
    {
      "type": "order",
      "words": ["pass", "if", "you", "will", "study", "you"],
      "answer": "you will pass if you study",
      "alsoAccepted": ["if you study you will pass"],
      "promptEs": "Ordena: Aprobarás si estudias."
    }
  ]
}
```

El seed valida todas las lecciones antes de escribir (`src/grammar/seed/grammar-validation.ts`) y, si algo falla, indica archivo, ejercicio y campo:

- `slug` en minúsculas con guiones, único e igual al del nombre del archivo; `order` de 1 a N sin huecos ni repetidos.
- `title`, `summaryEs` y `cefrLevel` obligatorios; 2–4 párrafos de explicación de 60 palabras como máximo; `table` opcional, con filas del largo de los encabezados.
- 4–6 ejemplos, cada uno con exactamente una parte resaltada `{{…}}`.
- 10 ejercicios: 7–8 `choice` (un solo `___` en `promptEn`, 4 opciones distintas con la respuesta incluida y `explanationEs`) y 2–3 `order` (3–8 palabras sueltas en `words` y `promptEs`; `explanationEs` opcional).
- En `order`, `answer` y cada frase de `alsoAccepted` usan exactamente las palabras de `words` (sin contar mayúsculas ni la puntuación final), y ninguna frase de `alsoAccepted` repite `answer` ni otra aceptada. `alsoAccepted` es opcional y sirve para otros órdenes válidos de la misma frase.

Al corregir, un `order` es correcto si la frase armada (en minúsculas, con espacios simples y sin puntuación final) coincide con `answer` o con alguna de `alsoAccepted`. La prueba `src/grammar/seed/real-grammar-content.spec.ts` comprueba que el contenido real pasa la validación.

## Pruebas y calidad

- **Jest** en modo ESM para pruebas unitarias (`src/**/*.spec.ts`, junto al código) y de integración (`test/**/*.e2e-spec.ts`).
- Las e2e levantan la app completa contra la base `fluento-db-test` (`DATABASE_URL_TEST`) y aplican las migraciones pendientes al iniciar.
- **ESLint** para el lint y **Prettier** para el formato.

Antes de cada commit:

```bash
pnpm lint && pnpm build && pnpm test && pnpm test:e2e
```

Las e2e necesitan la base `fluento-db-test` disponible. En una máquina cargada pueden pasarse del tiempo por defecto; en ese caso, `pnpm test:e2e --testTimeout=60000`.

## Integración continua

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) corre el job `ci` en cada pull request y cada push a `main` y `develop` (una ejecución nueva del mismo ref cancela la anterior). Es el check requerido antes de que Render despliegue `main`. Con un PostgreSQL 16 efímero, comprueba en orden:

1. Instalación con `pnpm install --frozen-lockfile` (Node 24 y la versión de pnpm de `packageManager`).
2. `pnpm lint`, `pnpm build` y las pruebas unitarias (`pnpm test`).
3. **Esquema sin migración pendiente**: aplica todas las migraciones a una base vacía y corre `scripts/migration-check.mjs` (lo mismo que `typeorm migration:generate --check`); falla si una entidad cambió sin su migración en `src/database/migrations.ts`. No ignora ninguna diferencia: los índices parciales se declaran en la entidad con `@Index(..., { where })`, los índices por expresión (que TypeORM no sabe expresar) con `@Index(nombre, { synchronize: false })`, los `CHECK` con `@Check(nombre, expresión)` y los defaults jsonb como objeto (TypeORM los compara por valor).
4. Las e2e, contra su propia base (las variables de `.env.test`, que no está en el repo, se definen en el workflow).
5. **Arranque como en Render**: `pnpm start` con `NODE_ENV=production` y las variables de `render.yaml` contra una base vacía (aplica las migraciones al arrancar); falla si `/api/v1/health` no responde en 60 s y muestra el log del servidor.

En local, el paso 3 es `pnpm migration:check` con `DATABASE_URL` apuntando a una base migrada.

### Despliegue desde GitHub (Deploy Hook)

En un push a `main`, si el job `ci` pasa, el job `deploy` llama al **Deploy Hook** de Render (secret `RENDER_DEPLOY_HOOK` del repo) y Render despliega ese commit. Así el despliegue no depende de la conexión GitHub ↔ Render. Configuración, una sola vez:

1. Render → servicio → **Settings → Deploy Hook**: copiar la URL (es secreta: quien la tenga puede desplegar).
2. GitHub → repo → **Settings → Secrets and variables → Actions → New repository secret**: `RENDER_DEPLOY_HOOK` = esa URL.
3. Render → **Settings → Build & Deploy → Auto-Deploy: Off**, para no desplegar dos veces.

Sin el secret, el job `deploy` avisa y termina sin error. Si la URL se filtra, en Render se regenera (**Regenerate Hook**) y se actualiza el secret.

### Antes de cada push (hook local)

`pnpm install` activa el hook versionado `.githooks/pre-push` (`git config core.hooksPath .githooks`). Antes de cada `git push` corre lint y las pruebas unitarias (en el front también el formato; en el back también el build) y cancela el push si algo falla. Para una emergencia: `git push --no-verify`; el CI lo revisa igual en GitHub.

## Despliegue (Render + Neon)

Producción: la API en **Render** (plan Free, Node 24), la base en **Neon** (PostgreSQL) y el front en **Vercel**. El front reescribe `/api/*` hacia Render (rewrite externo), así que una petición recorre navegador → edge de Vercel → balanceador de Render → app, y para el navegador todo es del mismo origen (la URL de Vercel).

### 1. Base de datos en Neon

1. Crear el proyecto y la base en Neon.
2. Copiar la cadena de conexión **directa** (el host sin `-pooler`) y terminarla en `?sslmode=verify-full`.
3. Guardarla en `.env.neon`, en la raíz del repo (lo ignora git; nunca se sube):

   ```dotenv
   DATABASE_URL=postgres://<usuario>:<contraseña>@<host-directo>.neon.tech/<base>?sslmode=verify-full
   ```

   Sin `DEFAULT_USER_ID`: el usuario fijo es solo de desarrollo local.

4. Aplicar las migraciones y cargar el contenido:

   ```bash
   pnpm deploy:seed              # usa .env.neon
   pnpm deploy:seed otro.env     # u otro archivo (también SEED_ENV_FILE=otro.env)
   ```

   - Compila, aplica las migraciones pendientes (`typeorm migration:run`) y corre el seed (`dist/seed/main.js`).
   - Solo usa las variables del archivo: no carga `.env` y descarta las variables de la app que vengan del shell, para no tocar por error la base local.
   - Antes de empezar muestra el destino sin credenciales (`Destino: <host>/<base> (verify-full)`).
   - Se niega si el archivo no existe, si no define `DATABASE_URL` o si define `DEFAULT_USER_ID`.
   - Es idempotente: se puede repetir tras cada cambio de contenido; si no hay nada nuevo, no cambia nada.

### 2. API en Render

Con el blueprint [`render.yaml`](render.yaml) (New → Blueprint → este repo) se crea el servicio con todo configurado; Render pide al crear los valores de `DATABASE_URL`, `CORS_ORIGIN`, `BREVO_API_KEY` y `MAIL_FROM_EMAIL`. A mano (New → Web Service) los valores son:

| Campo             | Valor                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Runtime / región  | Node, Virginia (cerca de Neon `us-east`), plan Free                                                                      |
| Rama              | `main`                                                                                                                   |
| Build Command     | `corepack enable && COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NODE_ENV=development pnpm install --frozen-lockfile && pnpm build` |
| Start Command     | `node dist/main.js`                                                                                                      |
| Health Check Path | `/api/v1/health`                                                                                                         |

`NODE_ENV=development` en la instalación es a propósito: Render aplica `NODE_ENV=production` también al build y pnpm omitiría las devDependencies, entre ellas `@nestjs/cli` (que compila).

Variables de entorno:

| Variable            | Valor                      | Nota                                                                                     |
| ------------------- | -------------------------- | ---------------------------------------------------------------------------------------- |
| `NODE_VERSION`      | `24`                       | Versión de Node del build y del runtime                                                  |
| `NODE_ENV`          | `production`               | Cookie `Secure`; prohíbe `DEFAULT_USER_ID` y apagar los límites de intentos              |
| `DATABASE_URL`      | la de `.env.neon`          | Secreta                                                                                  |
| `CORS_ORIGIN`       | `https://<app>.vercel.app` | Exacta, sin barra final: el guard de `Origin` compara el header literal                  |
| `TRUST_PROXY_HOPS`  | `2`                        | Vercel reemplaza `X-Forwarded-For` por la IP del cliente y Render le agrega la de Vercel |
| `DB_MIGRATIONS_RUN` | `true`                     | Aplica al arrancar las migraciones que `pnpm deploy:seed` no haya aplicado               |
| `MAIL_PROVIDER`     | `brevo`                    | Obligatorio en producción (`log` está prohibido)                                         |
| `BREVO_API_KEY`     | la API key de Brevo        | Secreta (ver [Correo con Brevo](#4-correo-con-brevo))                                    |
| `MAIL_FROM_EMAIL`   | el remitente verificado    | P. ej. `hola@tu-dominio.com`                                                             |
| `PORT`              | (no se define)             | Lo pone Render                                                                           |

Con `NODE_ENV=production` la app no arranca si la configuración es peligrosa o incompleta, y reporta todos los problemas juntos (el mensaje nunca incluye el valor de `DATABASE_URL`):

- `CORS_ORIGIN` debe ser solo el origen `https://` del front, sin ruta, query ni barra final (`https://fluento-front-app.vercel.app`); se rechazan `*` y `http://`.
- `TRUST_PROXY_HOPS` es obligatoria.
- `MAIL_PROVIDER` debe ser `brevo`, con `BREVO_API_KEY` y `MAIL_FROM_EMAIL` (un correo válido).
- `DATABASE_URL` debe llevar `sslmode=require`, `verify-ca` o `verify-full` en la query, salvo que el host sea `localhost` o `127.0.0.1` (un Postgres local, como en el CI).

### 3. Front en Vercel

`CORS_ORIGIN` debe ser la URL de producción del front. Las mutaciones desde otra URL (por ejemplo, las de los deploys de preview de Vercel) responden 403 `FORBIDDEN_ORIGIN`.

### 4. Correo con Brevo

El correo para restablecer la contraseña sale por la API transaccional de [Brevo](https://www.brevo.com) (`POST https://api.brevo.com/v3/smtp/email`, con timeout de 10 s).

1. Crear la cuenta en Brevo.
2. **Remitente verificado**: en Senders, domains & dedicated IPs → Senders, agregar el correo remitente y verificarlo (o autenticar el dominio, mejor para la entregabilidad). Ese correo es `MAIL_FROM_EMAIL`.
3. **API key**: en SMTP & API → API Keys, crear una clave y guardarla como `BREVO_API_KEY` en Render (secreta; no va al repo ni al log).
4. **IPs autorizadas desactivadas**: en Security → Authorised IPs, desactivar el bloqueo por IP. Render no tiene una IP de salida fija en el plan Free, y con el bloqueo activo Brevo rechaza las peticiones (401 `unauthorized`).
5. Probar: pedir un enlace desde el front y revisar el log de Render. Un fallo aparece como `No se pudo enviar el correo para restablecer la contraseña: Brevo respondió <status> (<código>).`

### Notas

- `GET /api/v1/health` es público y hace un `SELECT 1`; es el health check de Render. También devuelve `version` y `commit` (ver [Versiones](#versiones)).
- `GET /api/v1/ping` es público y responde `200 { "pong": true }` con `Cache-Control: no-store`, sin tocar la base ni la sesión y sin límite de intentos. Sirve para que Render no duerma el servicio: un cron de [cron-job.org](https://cron-job.org) lo llama cada 10 minutos de 06:00 a 02:00 (America/Bogota). No usa `/health` para no despertar a Neon (su `SELECT 1` mantendría la base encendida y gastaría horas de cómputo).
- Swagger (`/api/docs` y `/api/docs-json`) sigue público en producción: solo describe la API, que ya es pública.
- En el plan Free, Render duerme el servicio tras 15 minutos sin tráfico; la primera petición después tarda en responder mientras arranca.
- Los límites de intentos se guardan en memoria: valen mientras haya una sola instancia.

## Versiones

La API sigue [SemVer](https://semver.org/lang/es/) (`MAYOR.MENOR.PARCHE`) y versiona por separado del front. La versión vive en `package.json` (y en `.release-please-manifest.json`) y la sube **release-please** ([`.github/workflows/release-please.yml`](.github/workflows/release-please.yml), configurado en [`release-please-config.json`](release-please-config.json)) a partir de los mensajes de commit convencionales. La primera versión es la **0.6.0**; solo cuentan los commits posteriores a ella. No se edita `CHANGELOG.md` a mano: lo crea y lo actualiza release-please.

Qué sube cada tipo de commit (mientras la versión sea 0.x):

| Commit                                                             | Sube                        | En el CHANGELOG                        |
| ------------------------------------------------------------------ | --------------------------- | -------------------------------------- |
| `feat:`                                                            | la menor (0.6.0 → 0.7.0)    | Funcionalidades                        |
| `fix:`, `perf:`, `revert:`                                         | el parche (0.6.0 → 0.6.1)   | Correcciones, Rendimiento, Reversiones |
| `feat!:`, `fix!:` o `BREAKING CHANGE:` en el cuerpo                | la menor (no salta a 1.0.0) | Su sección                             |
| `docs:`, `test:`, `ci:`, `chore:`, `refactor:`, `style:`, `build:` | nada por sí solos           | No aparecen                            |

Desde la 1.0.0, un cambio incompatible sube la mayor y un `feat:` la menor.

Flujo:

1. El desarrollo se fusiona en `develop` y el dueño abre el PR de `develop` a `main`.
2. Con cada push a `main`, release-please abre (o actualiza) el PR **"chore(main): release X.Y.Z"**, con la nueva versión en `package.json` y el `CHANGELOG.md`.
3. Al fusionar ese PR, release-please crea el tag `vX.Y.Z`, la Release de GitHub con sus notas y el `CHANGELOG.md`.
4. El job `sync-develop` fusiona `main` en `develop` ("chore: sincroniza main en develop tras la release vX.Y.Z") para que `develop` tenga la versión nueva. Si hay conflicto, el job falla y el merge se hace a mano.

Con **squash merge**, el commit que llega a `main` es el título del PR: ese título es el que tiene que seguir el formato convencional (`feat: …`, `fix: …`), porque es lo único que ve release-please.

El workflow usa el secret `RELEASE_PLEASE_TOKEN`, un PAT fine-grained con permiso de lectura y escritura en _Contents_ y _Pull requests_ de este repo: los PR creados con `GITHUB_TOKEN` no disparan el CI, y el ruleset de `main` exige el check `ci`. Sin el secret, el workflow falla con un error en lugar de usar `GITHUB_TOKEN`.

Dónde se ve la versión:

- `GET /api/v1/health` devuelve `version` (la de `package.json`) y `commit` (los 7 primeros caracteres de `RENDER_GIT_COMMIT`, que inyecta Render; `null` en local y en el CI), también con la base caída: `{ "status": "ok", "database": "up", "version": "0.6.0", "commit": "a1b2c3d" }`.
- Swagger (`/api/docs`) muestra la misma versión.
- En el front, en Ajustes → "Acerca de" (versión del front y del servidor).
- En las Releases y los tags `vX.Y.Z` de GitHub, y en `CHANGELOG.md`.

## Flujo de trabajo

- El desarrollo se hace en la rama `develop`; los cambios llegan a `main` mediante pull requests.
- Un commit por tarea, con prefijo convencional: `feat:`, `test:`, `docs:`, `chore:`.
- Cada fase sigue el ciclo spec → plan → implementación, en cortes verticales (migración → back → front).
- Los specs viven en [`docs/specs/`](docs/specs/) y los planes de implementación en [`docs/plans/`](docs/plans/), también los del front.
