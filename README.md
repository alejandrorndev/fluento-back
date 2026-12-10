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
- [Pruebas y calidad](#pruebas-y-calidad)
- [Flujo de trabajo](#flujo-de-trabajo)

## Funcionalidades

- **Vocabulario:** 420 palabras de nivel A1 a B2 en 12 temas (vida cotidiana y trabajo), cada una con significado, frase de ejemplo y traducción.
- **Repaso espaciado:** 5 cajas de Leitner. Un acierto sube la palabra de caja y la aleja en el tiempo (1, 2, 4, 8 o 16 días); un fallo la devuelve a la caja 1.
- **Sesión diaria:** hasta 15 ejercicios que mezclan repasos pendientes y palabras nuevas según la meta diaria, con filtro opcional por tema.
- **Sesiones extra:** cumplida la meta del día, se puede seguir aprendiendo con más palabras nuevas.
- **Dos tipos de ejercicio:** opción múltiple (elegir el significado entre 4 opciones) y escritura (completar la frase con la palabra que falta). Un fallo agrega un reintento al final de la sesión.
- **Juego:** puntos por acierto, bono cada 5 aciertos seguidos, bono por la primera sesión del día, nivel de juego, racha diaria y récord de racha.
- **Panel:** resumen del día, progreso del vocabulario y estadísticas de juego.
- **Elegir nivel:** el usuario elige su nivel de inglés (A1–B2), que ordena las palabras nuevas que se le proponen.
- **Mi vocabulario:** listado de palabras con su progreso y filtros por tema, nivel y caja.

## Hoja de ruta

| Fase | Qué se construye                                                                   | Estado      |
| ---- | ---------------------------------------------------------------------------------- | ----------- |
| 0    | Cimientos: repositorios, base de datos, migraciones, pruebas, usuario fijo         | ✅ Hecha    |
| 1    | Núcleo de aprendizaje: vocabulario, repaso espaciado, puntos, nivel, racha, panel  | ✅ Hecha    |
| 2    | Más asignaturas sin IA: Supervivencia, palabras propias, Gramática, logros         | 🚧 En curso |
| 3    | Capa de IA: corrección de redacción, ejercicios según errores, prueba de ubicación | Pendiente   |
| 4    | Diálogos e historias: juego de rol con personajes, historias con decisiones        | Pendiente   |
| 5    | Voz: listening y pronunciación                                                     | Pendiente   |
| 6    | Producto: registro, login, varios usuarios, despliegue                             | Pendiente   |

Detalle en [`docs/specs/2026-12-10-vision-general.md`](docs/specs/2026-12-10-vision-general.md).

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

   | Variable            | Ejemplo                                                        | Para qué                                                                                    |
   | ------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
   | `PORT`              | `3000`                                                         | Puerto de la API (3000 por defecto)                                                         |
   | `DATABASE_URL`      | `postgres://postgres:CHANGE_ME@localhost:5440/fluento-db`      | Conexión a `fluento-db`                                                                     |
   | `DATABASE_URL_TEST` | `postgres://postgres:CHANGE_ME@localhost:5440/fluento-db-test` | Conexión a `fluento-db-test` (solo pruebas e2e)                                             |
   | `CORS_ORIGIN`       | `http://localhost:5173`                                        | Origen del front permitido por CORS                                                         |
   | `DEFAULT_USER_ID`   | un UUID                                                        | UUID del usuario que se usa mientras no hay inicio de sesión                                |
   | `DB_MIGRATIONS_RUN` | `true`                                                         | `true` aplica las migraciones pendientes al arrancar la app (opcional, `false` por defecto) |

   La app no arranca si falta una variable obligatoria o tiene un formato inválido.

3. Aplicar las migraciones:

   ```bash
   pnpm migration:run
   ```

   Con `DB_MIGRATIONS_RUN=true` en `.env` no hace falta: la app las aplica al arrancar.

4. Cargar el contenido inicial (12 temas, 420 palabras de `content/seed/`) y crear el usuario de `DEFAULT_USER_ID`:

   ```bash
   pnpm seed
   ```

   Valida todos los archivos antes de escribir y, si algo está mal, indica archivo, palabra y campo. Se puede correr las veces que haga falta: no duplica nada.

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
| Swagger                                             | http://localhost:3000/api/docs      |
| OpenAPI en JSON (de aquí genera sus tipos el front) | http://localhost:3000/api/docs-json |

## API

Todas las rutas llevan el prefijo `/api/v1`; Swagger documenta cada cuerpo, respuesta y código de error. Mientras no hay inicio de sesión, todas actúan sobre el usuario de `DEFAULT_USER_ID`.

| Grupo            | Rutas                                                                                                                      | Para qué                                                                 |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `health`         | `GET /health`                                                                                                              | Estado de la API y de la base de datos                                   |
| `topics`         | `GET /topics`                                                                                                              | Temas disponibles                                                        |
| `words`          | `GET /words`                                                                                                               | Palabras con el progreso del usuario, con filtros por tema, nivel y caja |
| `study-sessions` | `POST /study-sessions`, `GET /study-sessions/:id`, `POST /study-sessions/:id/answers`, `POST /study-sessions/:id/complete` | Crear (diaria o extra) o retomar una sesión, responder y completarla     |
| `me`             | `PATCH /me`                                                                                                                | Elegir el nivel de inglés del usuario                                    |
| `me/stats`       | `GET /me/stats`                                                                                                            | Puntos, nivel de juego y racha                                           |
| `dashboard`      | `GET /dashboard`                                                                                                           | Datos del panel: el día, el progreso y el juego                          |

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

## Scripts

| Script                             | Qué hace                                                                                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm start`                       | Compila y arranca la API                                                                                                                                |
| `pnpm start:dev`                   | Arranca la API y la reinicia al guardar cambios; con `DB_MIGRATIONS_RUN=true` aplica también las migraciones nuevas                                     |
| `pnpm start:debug`                 | Como `start:dev`, con el inspector de Node activo                                                                                                       |
| `pnpm start:prod`                  | Arranca la API ya compilada (`dist/main.js`)                                                                                                            |
| `pnpm build`                       | Compila a `dist/`                                                                                                                                       |
| `pnpm lint`                        | ESLint sobre `src/` y `test/`                                                                                                                           |
| `pnpm format`                      | Formatea `src/` y `test/` con Prettier                                                                                                                  |
| `pnpm test`                        | Pruebas unitarias (`src/**/*.spec.ts`)                                                                                                                  |
| `pnpm test:watch`                  | Pruebas unitarias en modo observación                                                                                                                   |
| `pnpm test:cov`                    | Pruebas unitarias con cobertura (en `coverage/`)                                                                                                        |
| `pnpm test:debug`                  | Pruebas unitarias en serie con el inspector de Node                                                                                                     |
| `pnpm test:e2e`                    | Pruebas de integración (`test/**/*.e2e-spec.ts`) contra `DATABASE_URL_TEST`; aplican las migraciones pendientes al iniciar                              |
| `pnpm migration:generate <Nombre>` | Compila y genera en `src/migrations/` una migración a partir de las entidades                                                                           |
| `pnpm migration:run`               | Compila y aplica las migraciones pendientes en `DATABASE_URL`                                                                                           |
| `pnpm migration:revert`            | Compila y revierte la última migración aplicada                                                                                                         |
| `pnpm migration:show`              | Compila y lista las migraciones indicando cuáles están aplicadas                                                                                        |
| `pnpm seed`                        | Compila y carga en `DATABASE_URL` el contenido de `content/seed/` (o de otra carpeta con `pnpm seed --dir <carpeta>`) y el usuario fijo; es idempotente |
| `pnpm deploy`                      | `nest deploy`, incluido por el generador de Nest (sin uso en el entorno local)                                                                          |

## Estructura del proyecto

```
content/seed/       contenido precargado: un JSON por tema
docs/
  specs/            visión general y diseño de cada fase
  plans/            planes de implementación por corte y ajustes
scripts/            utilidades de la CLI (generar migraciones)
src/
  main.ts           arranque de la app
  app.setup.ts      prefijo /api/v1, CORS, validación, filtro de errores y Swagger
  app.module.ts     módulo raíz
  common/           configuración, reloj inyectable, errores y constantes del juego
  database/         conexión de TypeORM y registro de entidades y migraciones
  migrations/       migraciones versionadas
  health/           salud de la API y la base
  users/            usuario actual (@CurrentUser) y elección de nivel
  content/          temas, palabras y validación del contenido
  review/           repaso espaciado (cajas de Leitner)
  study/            sesiones de estudio: armado, ejercicios y calificación
  gamification/     puntos, nivel de juego y racha
  progress/         consultas del panel
  seed/             carga del contenido inicial
test/               pruebas e2e, su configuración y contenido de prueba
```

Las reglas del juego (cajas, puntos, nivel, racha) son funciones puras en archivos `*.rules.ts`, probadas sin base de datos; los servicios las aplican y persisten. Los valores del juego viven en `src/common/game.config.ts`.

## Pruebas y calidad

- **Jest** en modo ESM para pruebas unitarias (`src/**/*.spec.ts`, junto al código) y de integración (`test/**/*.e2e-spec.ts`).
- Las e2e levantan la app completa contra la base `fluento-db-test` (`DATABASE_URL_TEST`) y aplican las migraciones pendientes al iniciar.
- **ESLint** para el lint y **Prettier** para el formato.

Antes de cada commit:

```bash
pnpm lint && pnpm build && pnpm test && pnpm test:e2e
```

Las e2e necesitan la base `fluento-db-test` disponible.

## Flujo de trabajo

- El desarrollo se hace en la rama `develop`; los cambios llegan a `main` mediante pull requests.
- Un commit por tarea, con prefijo convencional: `feat:`, `test:`, `docs:`, `chore:`.
- Cada fase sigue el ciclo spec → plan → implementación, en cortes verticales (migración → back → front).
- Los specs viven en [`docs/specs/`](docs/specs/) y los planes de implementación en [`docs/plans/`](docs/plans/), también los del front.
