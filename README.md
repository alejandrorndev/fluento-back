# fluento-back

API de Fluento, una app web gamificada para aprender inglés.

- Visión general: [`docs/specs/2026-12-10-vision-general.md`](docs/specs/2026-12-10-vision-general.md)
- Spec de las fases 0 y 1: [`docs/specs/2026-12-10-fase-0-1-design.md`](docs/specs/2026-12-10-fase-0-1-design.md)
- Frontend: https://github.com/alejandrorndev/fluento-front

## Requisitos

- Node 24 (ver `.nvmrc`).
- pnpm (la versión está fijada en `packageManager` de `package.json`; con `corepack enable` se usa la correcta).
- PostgreSQL 16 o superior con dos bases:
  - `fluento-db`: desarrollo.
  - `fluento-db-test`: pruebas de integración.

## Arranque local

1. Instalar dependencias:

   ```
   pnpm install
   ```

2. Copiar `.env.example` a `.env` y completar los valores reales:

   | Variable | Para qué |
   |---|---|
   | `PORT` | Puerto de la API (3000 por defecto) |
   | `DATABASE_URL` | Conexión a `fluento-db` |
   | `DATABASE_URL_TEST` | Conexión a `fluento-db-test` (solo pruebas e2e) |
   | `CORS_ORIGIN` | Origen del front permitido por CORS (`http://localhost:5173`) |
   | `DEFAULT_USER_ID` | UUID del usuario que se usa mientras no hay inicio de sesión |
   | `DB_MIGRATIONS_RUN` | `true` aplica las migraciones pendientes al arrancar la app (opcional, `false` por defecto) |

   La app no arranca si falta una variable obligatoria o tiene un formato inválido.

3. Aplicar las migraciones:

   ```
   pnpm migration:run
   ```

   Con `DB_MIGRATIONS_RUN=true` en `.env` no hace falta: la app las aplica al arrancar.

4. Cargar el contenido inicial (12 temas, 420 palabras de `content/seed/`) y crear el usuario de `DEFAULT_USER_ID`:

   ```
   pnpm seed
   ```

   Valida todos los archivos antes de escribir y, si algo está mal, indica archivo, palabra y campo. Se puede correr las veces que haga falta: no duplica nada.

5. Levantar la API en modo desarrollo:

   ```
   pnpm start:dev
   ```

## URLs

| Qué | URL |
|---|---|
| API (prefijo `/api/v1`) | http://localhost:3000/api/v1 |
| Salud de la API y la base | http://localhost:3000/api/v1/health |
| Swagger | http://localhost:3000/api/docs |
| OpenAPI en JSON (de aquí genera sus tipos el front) | http://localhost:3000/api/docs-json |

## Scripts

| Script | Qué hace |
|---|---|
| `pnpm start` | Compila y arranca la API |
| `pnpm start:dev` | Arranca la API y la reinicia al guardar cambios; con `DB_MIGRATIONS_RUN=true` aplica también las migraciones nuevas |
| `pnpm start:debug` | Como `start:dev`, con el inspector de Node activo |
| `pnpm start:prod` | Arranca la API ya compilada (`dist/main.js`) |
| `pnpm build` | Compila a `dist/` |
| `pnpm lint` | ESLint sobre `src/` y `test/` |
| `pnpm format` | Formatea `src/` y `test/` con Prettier |
| `pnpm test` | Pruebas unitarias (`src/**/*.spec.ts`) |
| `pnpm test:watch` | Pruebas unitarias en modo observación |
| `pnpm test:cov` | Pruebas unitarias con cobertura (en `coverage/`) |
| `pnpm test:debug` | Pruebas unitarias en serie con el inspector de Node |
| `pnpm test:e2e` | Pruebas de integración (`test/**/*.e2e-spec.ts`) contra `DATABASE_URL_TEST`; aplican las migraciones pendientes al iniciar |
| `pnpm migration:generate <Nombre>` | Compila y genera en `src/migrations/` una migración a partir de las entidades |
| `pnpm migration:run` | Compila y aplica las migraciones pendientes en `DATABASE_URL` |
| `pnpm migration:revert` | Compila y revierte la última migración aplicada |
| `pnpm migration:show` | Compila y lista las migraciones indicando cuáles están aplicadas |
| `pnpm seed` | Compila y carga en `DATABASE_URL` el contenido de `content/seed/` (o de otra carpeta con `pnpm seed --dir <carpeta>`) y el usuario fijo; es idempotente |
| `pnpm deploy` | `nest deploy`, incluido por el generador de Nest (sin uso en el entorno local) |

Antes de cada commit: `pnpm lint && pnpm build && pnpm test && pnpm test:e2e` (las e2e necesitan la base `fluento-db-test` disponible).
