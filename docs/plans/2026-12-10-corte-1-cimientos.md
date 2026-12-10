# Plan de implementación, corte 1: cimientos

Fecha: 2026-12-10
Spec: `docs/specs/2026-12-10-fase-0-1-design.md` (secciones 2, 5.3, 5.4, 6, 7 y fila 1 de la sección 8).

## Objetivo del corte

Los dos proyectos existen, levantan en local y se comunican: el front muestra en pantalla el estado que devuelve `GET /api/v1/health`, que a su vez comprueba la base de datos. Quedan instaladas todas las piezas transversales que los cortes siguientes dan por hechas: configuración validada, TypeORM con migraciones, formato único de errores, reloj inyectable, Swagger, cliente de API tipado, tema claro/oscuro y las tres suites de pruebas funcionando.

No se crea ninguna tabla de negocio en este corte; eso empieza en el corte 2.

## Convenciones

- **Rama:** todo el desarrollo va a `develop` en cada repositorio. El paso a `main` se hace con un PR que abre el dueño del proyecto.
- **Commits:** uno por tarea, con prefijo convencional (`chore:`, `feat:`, `test:`, `docs:`).
- **Versiones:** las últimas estables que instalen los generadores oficiales el día de la implementación. Node 24 y pnpm.
- **Pruebas y lint:** siempre **Jest** y **ESLint**, en ambos repositorios, aunque el generador traiga otra herramienta. Si una versión de TypeScript no es compatible con `typescript-eslint`, se usa la versión compatible más reciente.
- **Orden:** primero todo el back (B1–B9), luego el front (F1–F7), porque el front genera sus tipos desde el Swagger del back.
- **Cada tarea termina con su verificación en verde** antes de pasar a la siguiente.

---

## Parte A: `fluento-back`

### B1. Generar el proyecto NestJS

El repositorio ya tiene `README.md` y `docs/`, así que el proyecto se genera en una carpeta temporal y se mueve.

1. Generar con la CLI de Nest en una carpeta temporal fuera del repo, con pnpm y sin inicializar git.
2. Mover el contenido generado a la raíz del repo, conservando el `README.md` y la carpeta `docs/` existentes.
3. En `tsconfig.json`, activar `strict: true`.
4. Borrar `app.controller.ts`, `app.service.ts` y su spec; `AppModule` queda vacío.
5. Agregar `.gitignore` (incluye `.env`, `dist`, `node_modules`, `coverage`) y `.nvmrc` con `24`.
6. Agregar `"engines": { "node": ">=24" }` y `"packageManager"` en `package.json`.

**Verificación:** `pnpm lint`, `pnpm build` y `pnpm test` terminan sin errores.

### B1b. Jest, ESLint y guías para asistentes

La CLI de Nest 12 genera Vitest y oxlint; el proyecto usa **Jest** y **ESLint**.

1. Quitar Vitest, `@vitest/*`, oxlint y sus configuraciones.
2. Configurar Jest para un proyecto ESM (los paquetes de Nest 12 solo publican ESM): pruebas unitarias `src/**/*.spec.ts` y e2e `test/**/*.e2e-spec.ts` con su propia configuración. Scripts `test`, `test:watch`, `test:cov`, `test:e2e`.
3. Configurar ESLint (flat config) con `typescript-eslint` con tipos y `eslint-config-prettier`. Script `lint`.
4. Agregar `CLAUDE.md` con las notas de NestJS del proyecto adaptadas a Jest, ESLint y sin telemetría, y la carpeta `.claude/skills/` con las skills oficiales de NestJS.

**Verificación:** una prueba unitaria trivial pasa con `pnpm test`; `pnpm lint` y `pnpm build` sin errores.

### B2. Base de datos local

La base de desarrollo es `fluento-db`, dentro de un PostgreSQL 16 que ya corre en Docker en el puerto 5440 (contenedor compartido `security-db`). No se crea un contenedor propio ni `docker-compose.yml`.

1. Crear la base de pruebas `fluento-db-test` en ese mismo servidor, si no existe.
2. `.env.example` con: `PORT=3000`, `DATABASE_URL`, `DATABASE_URL_TEST`, `CORS_ORIGIN=http://localhost:5173`, `DEFAULT_USER_ID` (un UUID fijo), con valores de ejemplo sin contraseña real. Copiarlo a `.env` con los datos reales.

**Verificación:** con las URL del `.env`, se puede conectar a `fluento-db` y a `fluento-db-test`.

### B3. Configuración validada

1. Instalar `@nestjs/config` y `joi`.
2. `src/common/config/env.validation.ts`: esquema que exige `DATABASE_URL`, `CORS_ORIGIN` y `DEFAULT_USER_ID` (UUID), y da valor por defecto a `PORT`.
3. `src/common/config/app.config.ts`: función tipada que expone la configuración; el resto del código no lee `process.env`.
4. Registrar `ConfigModule.forRoot({ isGlobal: true, validationSchema })` en `AppModule`.

**Pruebas unitarias:** el esquema acepta un entorno válido; rechaza la falta de `DATABASE_URL` y un `DEFAULT_USER_ID` que no es UUID.

**Verificación:** al arrancar sin `DATABASE_URL`, la app termina con un mensaje que nombra la variable.

### B4. TypeORM y migraciones

1. Instalar `@nestjs/typeorm`, `typeorm` y `pg`.
2. `src/database/data-source.options.ts`: función que construye las opciones a partir de una URL. Fija `synchronize: false`, `migrationsRun: false`, `entities` y `migrations` por patrón de archivos, y nombres en `snake_case` mediante una estrategia de nombres.
3. `src/database/data-source.ts`: `DataSource` exportado para la CLI de TypeORM, que lee `DATABASE_URL` del `.env`.
4. `src/database/database.module.ts`: `TypeOrmModule.forRootAsync` con las mismas opciones, importado en `AppModule`.
5. Scripts en `package.json`:
   - `migration:generate` (recibe el nombre),
   - `migration:run`,
   - `migration:revert`,
   - `migration:show`.
6. Carpeta `src/migrations/` con un `.gitkeep`.

**Verificación:** `pnpm migration:run` conecta y responde que no hay migraciones pendientes; `pnpm start:dev` arranca conectado a la base.

### B5. Reloj inyectable

1. `src/common/clock/clock.ts`: interfaz `Clock` con `now(): Date`, y token de inyección `CLOCK`.
2. `SystemClock` (implementación real) y `FakeClock` (con `set(date)` y `advanceDays(n)`), este último en `src/common/clock/testing/`.
3. `src/common/clock/local-date.ts`: función pura `localDateIn(timezone, instant)` que devuelve la fecha `YYYY-MM-DD` en una zona IANA, usando `Intl.DateTimeFormat`. Es la base de "hoy" para la racha y los repasos.
4. `ClockModule` global que provee `CLOCK` con `SystemClock`.

**Pruebas unitarias:**
- `FakeClock` devuelve lo fijado y avanza días.
- `localDateIn('America/Bogota', 2026-12-11T03:30Z)` devuelve `2026-12-10`.
- El mismo instante en `UTC` devuelve `2026-12-11`.
- Una zona inválida lanza un error.

### B6. Formato único de errores y validación

1. `src/common/errors/app-error.ts`: clase `AppError` con `statusCode`, `code` y `message`, más un catálogo `ErrorCode` con `VALIDATION_ERROR` e `INTERNAL_ERROR` (los demás se agregan en sus cortes).
2. `src/common/errors/all-exceptions.filter.ts`: filtro global que convierte:
   - `AppError` → su propio contenido;
   - errores del `ValidationPipe` → `400 VALIDATION_ERROR` con `details` por campo;
   - `HttpException` de Nest (p. ej. ruta inexistente) → su código HTTP con `code` derivado (`NOT_FOUND`, etc.);
   - cualquier otra cosa → `500 INTERNAL_ERROR` con mensaje genérico, registrando el error completo en el log.
3. `ValidationPipe` global con `whitelist`, `forbidNonWhitelisted` y `transform`, cuya `exceptionFactory` produce el `VALIDATION_ERROR`.
4. `src/common/errors/error-response.dto.ts`: DTO documentado para Swagger.

**Pruebas unitarias del filtro:** un caso por cada una de las cuatro conversiones; el caso 500 no filtra el mensaje interno al cliente.

### B7. Endpoint de salud

1. `src/health/health.module.ts`, `health.controller.ts` y `health.service.ts`.
2. `GET /health` ejecuta `SELECT 1` con el `DataSource`:
   - si responde: `200 { "status": "ok", "database": "up" }`;
   - si falla: `503 { "status": "error", "database": "down" }`.
3. DTO de respuesta documentado para Swagger.

**Prueba unitaria:** el servicio devuelve `up` o `down` según el `DataSource` simulado.

### B8. Arranque: prefijo, CORS y Swagger

1. Extraer la configuración de la app a `src/app.setup.ts` (función `setupApp(app)`), para que `main.ts` y las pruebas de integración usen exactamente la misma.
2. `setupApp` aplica: prefijo global `api/v1`, CORS con `CORS_ORIGIN`, el `ValidationPipe` y el filtro global.
3. Instalar `@nestjs/swagger`. Publicar la interfaz en `/api/docs` y el JSON en `/api/docs-json`, con título "Fluento API" y versión tomada de `package.json`.
4. `main.ts` escucha en `PORT`.

**Verificación:** `http://localhost:3000/api/docs` muestra el endpoint de salud; `http://localhost:3000/api/v1/health` responde `ok`.

### B9. Pruebas de integración, README y cierre

1. `test/setup-e2e.ts`: levanta la app con `DATABASE_URL_TEST`, aplica `setupApp` y corre las migraciones pendientes al inicio.
2. `test/health.e2e-spec.ts`:
   - `GET /api/v1/health` → 200 con `database: "up"`;
   - `GET /api/v1/no-existe` → 404 con el formato único de error;
   - `GET /api/docs-json` → 200 y contiene la ruta `/api/v1/health`.
3. Script `test:e2e` y configuración de Jest para esa carpeta.
4. Ampliar `README.md` con requisitos, los comandos de la sección 7 del spec y la lista de scripts.
5. Commit, push de la rama.

**Verificación de la parte A:** con la base de datos arriba, `pnpm lint && pnpm build && pnpm test && pnpm test:e2e` pasa completo.

---

## Parte B: `fluento-front`

### F1. Generar el proyecto

1. Generar con `create vite` y la plantilla `react-ts` en la raíz del repo (está vacío).
2. Activar `strict` en TypeScript y el alias `@/` → `src/`.
3. Agregar ESLint y Prettier con scripts `lint` y `format`; `.nvmrc`, `engines` y `packageManager` como en el back.
4. `.env.example` con `VITE_API_URL=http://localhost:3000`; copiarlo a `.env`.
5. Borrar el contenido de ejemplo de Vite.

**Verificación:** `pnpm lint` y `pnpm build` sin errores; `pnpm dev` abre una página en blanco con el título "Fluento".

### F1b. ESLint en lugar de oxlint

create-vite genera TypeScript 7 y oxlint, y `typescript-eslint` aún no admite TypeScript 7.

1. Bajar TypeScript a la versión más reciente que admita `typescript-eslint` (6.0.x).
2. Quitar oxlint y configurar ESLint (flat config) con `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh` y `eslint-config-prettier`.

**Verificación:** `pnpm lint`, `pnpm format:check` y `pnpm build` sin errores.

### F2. Tailwind y tema

1. Instalar Tailwind CSS con su plugin de Vite.
2. Definir en `src/styles/theme.css` los tokens de diseño como variables CSS, con valores para claro y oscuro: fondo, superficie, texto, texto secundario, borde, primario, éxito, error y acento de racha. La paleta es viva, acorde al estilo de juego.
3. Modo oscuro por clase en `<html>`:
   - por defecto sigue `prefers-color-scheme`;
   - la elección manual se guarda en `localStorage` y tiene prioridad;
   - un script en línea en `index.html` aplica la clase antes del primer pintado, para evitar el parpadeo.
4. `src/features/theme/useTheme.ts` y `ThemeToggle.tsx` (botón con etiqueta accesible).

**Pruebas:** el interruptor alterna la clase `dark` y persiste la elección; sin elección guardada respeta la preferencia del sistema.

### F3. Estructura, rutas y layout

1. Instalar React Router.
2. Estructura de carpetas:
   - `src/app/` (proveedores, rutas, layout),
   - `src/features/<nombre>/` (una carpeta por funcionalidad),
   - `src/shared/ui/` (componentes reutilizables),
   - `src/shared/api/` (cliente y tipos).
3. `AppLayout`: cabecera con el nombre "Fluento" y el interruptor de tema, y un contenedor central adaptable desde 360 px.
4. Rutas: `/` muestra por ahora la pantalla de estado del sistema; cualquier otra ruta muestra una página "No encontrado" con enlace al inicio.
5. Componentes base en `shared/ui`: `Button`, `Card`, `Skeleton` y `ErrorState` (mensaje más botón "Reintentar").

### F4. Cliente de API tipado

1. Instalar `openapi-typescript` (desarrollo), `openapi-fetch` y `@tanstack/react-query`.
2. Script `gen:api`: genera `src/shared/api/schema.d.ts` desde `${VITE_API_URL}/api/docs-json`. El archivo generado **se versiona**, para que el front compile sin el back encendido.
3. `src/shared/api/client.ts`: cliente de `openapi-fetch` con `baseUrl` de `VITE_API_URL`.
4. `src/shared/api/api-error.ts`: clase `ApiError` con `statusCode`, `code` y `message`, y una función que convierte cualquier fallo en `ApiError`:
   - respuesta con el formato del back → sus valores;
   - fallo de red → `code: "NETWORK_ERROR"` con mensaje en español.
5. `QueryClientProvider` en `src/app/providers.tsx`, con un reintento automático solo para errores de red.

**Pruebas unitarias:** la conversión de errores para respuesta con formato, respuesta sin formato y fallo de red.

### F5. Pantalla de estado del sistema

1. `src/features/health/useHealth.ts`: consulta `GET /api/v1/health` con TanStack Query.
2. `HealthPage.tsx` con tres estados:
   - cargando: esqueleto;
   - correcto: tarjeta "Todo listo" con el estado de la API y de la base de datos;
   - error: `ErrorState` con el mensaje del `ApiError` y botón que relanza la consulta.

Esta pantalla es provisional: el corte 5 la reemplaza por el panel. Su función es demostrar que la cadena front → API → base de datos funciona.

### F6. Pruebas

1. Instalar Jest (entorno `jsdom`), Testing Library (`react`, `user-event`, `jest-dom`) y MSW. Jest debe resolver el alias `@/` y no depender de `import.meta.env` (la URL de la API se lee en un único módulo de configuración que las pruebas pueden sustituir).
2. `src/test/setup.ts` con `jest-dom` y el servidor de MSW; `src/test/render.tsx` con un `render` que envuelve en los proveedores (router y query client sin reintentos).
3. Pruebas de `HealthPage`:
   - muestra el esqueleto mientras carga;
   - muestra "Todo listo" cuando la API responde `ok`;
   - muestra el error y, al pulsar "Reintentar" con la API ya recuperada, pasa a "Todo listo".
4. Script `test` (y `test:watch`).

### F7. README y cierre

1. `README.md` con requisitos, variables, comandos y la explicación de `gen:api`.
2. Commit y push de la rama.

**Verificación de la parte B:** `pnpm lint && pnpm test && pnpm build` pasa completo.

---

## Verificación final del corte

Con ambos repos en su rama `develop`:

1. Desde cero en `fluento-back`, con la base `fluento-db` disponible: `pnpm install`, `pnpm migration:run`, `pnpm start:dev`.
2. Desde cero en `fluento-front`: `pnpm install`, `pnpm gen:api` (no debe producir cambios respecto al archivo versionado), `pnpm dev`.
3. `http://localhost:5173` muestra "Todo listo" con la API y la base de datos arriba.
4. Al detener la API y pulsar "Reintentar", la pantalla muestra el estado de error; al volver a iniciarla y reintentar, vuelve a "Todo listo". (No se detiene el contenedor de la base, porque lo comparten otros proyectos; el caso "base caída" lo cubren las pruebas de B7.)
5. El interruptor de tema funciona y se conserva al recargar.
6. La pantalla se ve bien a 360 px de ancho.
7. Todas las suites, `lint` y `build` pasan en ambos repos.

Cumplido esto, se abren los PRs de `develop` a `main` y se escribe el plan del corte 2 (contenido).

## Fuera de este corte

Entidades y tablas de negocio, seed, usuario actual (`@CurrentUser`), configuración del juego, animaciones y las cuatro pantallas definitivas. `DEFAULT_USER_ID` se valida desde ya, pero se usa a partir del corte 2.
