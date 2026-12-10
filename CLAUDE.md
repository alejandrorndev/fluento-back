# CLAUDE.md

## Proyecto

Fluento es una app para aprender vocabulario en inglés con repaso espaciado y mecánicas de juego; este repositorio es la API (NestJS).

- Specs en `docs/specs/`; planes de implementación en `docs/plans/`.
- Todo el desarrollo va a la rama `develop`. El dueño del proyecto abre los PR a `main`.
- Un commit por tarea del plan, con prefijo convencional: `chore:`, `feat:`, `test:`, `docs:`.
- Base de datos local: PostgreSQL 16 en el contenedor Docker compartido `security-db` (puerto 5440), con las bases `fluento-db` (desarrollo) y `fluento-db-test` (pruebas). No crear contenedores ni tocar otras bases de ese servidor. La conexión se configura con `DATABASE_URL` y `DATABASE_URL_TEST` en `.env` (ver `.env.example`).

## NestJS

La versión de NestJS de este proyecto probablemente es más nueva que lo que conoces. https://docs.nestjs.com/llms.txt indexa su documentación, con una página en markdown por capítulo.

Las skills oficiales de NestJS están en `.claude/skills/` (se instalan y actualizan con `npx @nestjs/skills add --agent all`). Se cargan cuando una tarea coincide con ellas.

Nest tiene paquetes propios para lo siguiente; revísalos antes de agregar otra librería o escribir la tuya:

- Bases de datos: `@nestjs/typeorm`, `@nestjs/drizzle`, `@nestjs/mongoose`, `@nestjs/sequelize`.
- OpenAPI: `@nestjs/swagger`. GraphQL: `@nestjs/graphql`. WebSockets: `@nestjs/websockets`. Microservicios: `@nestjs/microservices`.
- Inicio de sesión: `@nestjs/authentication`. Permisos: `@nestjs/authorization`. Límite de peticiones: `@nestjs/throttler`.
- Configuración: `@nestjs/config`. Caché: `@nestjs/cache-manager`. Salud: `@nestjs/terminus`. Eventos internos: `@nestjs/event-emitter`.
- Correo: `@nestjs/mail`. Archivos (incluido S3): `@nestjs/storage`. Traducciones: `@nestjs/i18n`.
- Reintentos, timeouts y circuit breakers: `@nestjs/resilience`.
- Claves de idempotencia: `@nestjs/idempotency`. Outbox transaccional: `@nestjs/outbox`. Webhooks: `@nestjs/webhooks`.
- Colas: `@nestjs/bullmq`. Tareas programadas: `@nestjs/schedule`. Locks: `@nestjs/locks`. Procesos largos: `@nestjs/workflows`.
- Modelos de lenguaje y agentes: `@nestjs/ai`. Servidores MCP: `@nestjs/mcp`.

Validación: `StandardSchemaValidationPipe` (Zod, Valibot, ArkType…) o `class-validator` con `ValidationPipe` (https://docs.nestjs.com/application/validation.md).

## ESM

Los paquetes de Nest solo publican ESM y este proyecto también es ESM:

- Los imports relativos terminan en `.js` (`import { AppModule } from './app.module.js'`).
- `__dirname` no existe: usa `import.meta.dirname`.

## Pruebas y lint

- Las pruebas corren con **Jest** (modo ESM, con `@swc/jest`); el lint con **ESLint** (`eslint.config.mjs`). Nunca Vitest ni oxlint.
- Donde las skills mencionen Vitest, `vi.fn()`, `vi.spyOn()` u oxlint, usa el equivalente de Jest/ESLint: `jest.fn()`, `jest.spyOn()`, `pnpm lint`.
- En modo ESM el objeto `jest` no es global: impórtalo con `import { jest } from '@jest/globals'`. Para mockear módulos usa `jest.unstable_mockModule` + `await import(...)` (no `jest.mock`).
- Unitarias junto al código como `src/**/*.spec.ts` (`pnpm test`, `pnpm test:cov`); e2e en `test/**/*.e2e-spec.ts` (`pnpm test:e2e`).
- Antes de cada commit: `pnpm lint && pnpm build && pnpm test && pnpm test:e2e` (las e2e usan `fluento-db-test`).
- Las e2e levantan la app con `createTestApp()` de `test/setup-e2e.ts`, que usa `DATABASE_URL_TEST`, aplica `setupApp` y corre las migraciones pendientes.
- Si una tarea dice cómo probar, síguela. Si no, cubre el comportamiento que cambias con pruebas enfocadas en lugar de suites e2e amplias.

## Estructura

`src/main.ts` crea la app, le aplica `setupApp` (`src/app.setup.ts`: prefijo `api/v1`, CORS, `ValidationPipe`, filtro de errores y Swagger en `/api/docs` y `/api/docs-json`) y escucha en `PORT` (3000 por defecto); `src/app.module.ts` es el módulo raíz que importa los demás.

- Configuración: solo `src/common/config/app.config.ts` lee `process.env` (validado con Joi en `env.validation.ts`); el resto inyecta `appConfig.KEY`. La excepción es `src/database/data-source.ts`, que usa la CLI de TypeORM fuera de Nest.
- Reloj: ningún servicio llama a `new Date()`; inyecta `@Inject(CLOCK) clock: Clock` (`src/common/clock/`). En pruebas, `FakeClock` (`src/common/clock/testing/`). La fecha "de hoy" de un usuario se calcula con `localDateIn(timezone, instant)`.
- Errores: los errores previstos se lanzan como `AppError(statusCode, code, message)` con un código del catálogo `ErrorCode` y mensaje en español; `AllExceptionsFilter` produce el formato único `{ statusCode, code, message, details? }`. Los DTO de entrada usan `class-validator`; los de respuesta se documentan con `@nestjs/swagger` (las respuestas de error con `ErrorResponseDto`).
- TypeORM con `synchronize: false` y nombres en `snake_case`. Las entidades se registran por clase en `src/database/entities.ts` (una entidad nueva se agrega ahí). Migraciones en `src/migrations/`; la CLI corre sobre el data source compilado (`dist/database/data-source.js`), por eso los scripts compilan antes: `pnpm migration:generate <Nombre>`, `pnpm migration:run`, `pnpm migration:revert`, `pnpm migration:show`. Revisa cada migración generada (un enum compartido entre tablas, como `cefr_level`, sale duplicado). Las migraciones también se registran por clase, en orden, en `src/database/migrations.ts`: cada migración nueva se agrega ahí o no se aplica (ni en la app, ni en la CLI, ni en las e2e). No se cargan por patrón de archivos porque eso usa el `import()` dinámico de TypeORM, que bajo Jest en modo ESM falla en la segunda suite e2e del mismo proceso en cuanto hay más de una migración; registradas por clase, Jest las transforma como cualquier otro módulo.
- TypeORM 1.x rechaza `undefined` en un `where`: arma el filtro solo con los valores presentes.
- Contenido: un `content/seed/<slug>.json` por tema; `pnpm seed` lo valida (`src/content/seed/`) y lo carga con `runSeed` (`src/seed/`). Las e2e usan el contenido pequeño de `test/fixtures/content/`.
- Usuario actual: `@CurrentUser()` (`src/users/`) en el parámetro del controlador; el módulo del controlador importa `UsersModule`.

## Telemetría

El proyecto no usa NestJS Observe ni ninguna telemetría externa.
