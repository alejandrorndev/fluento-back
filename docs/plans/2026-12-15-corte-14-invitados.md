# Plan de implementación, corte 14: Invitados

Fecha: 2026-12-15
Estado: **hecho** (2026-12-15), junto con el corte 15: back `56cb33e`, front `e5ce4aa`.
Spec: `docs/specs/2026-12-15-fase-5-design.md`, "Modelo", "Sesiones y cookie", "Código de recuperación", "Resolución del usuario", "CSRF, Origin, CORS y límites", "API" (corte 14), "UX por pantalla" (todo salvo login, crear cuenta, aviso y la parte de registrado de Cuenta) y "El usuario fijo existente".

## Objetivo

Fluento deja de tener un solo usuario fijo. Quien abre la app escribe su nombre y entra como invitado, con un código de recuperación para volver desde otro navegador. El usuario que ya existe sigue con todo su progreso mediante "Continuar como …". Cada request se resuelve con la sesión de la cookie, y los controladores de los módulos no cambian.

## Convenciones

- Rama `develop`. **Un commit por repositorio para todo el corte**; los docs van en un commit aparte.
- Jest y ESLint, nunca Vitest ni oxlint.
- `CurrentUserProvider` sigue siendo el único punto que resuelve el usuario.
- La migración `1797010000000-Accounts` incluye ya lo que usa el corte 15 (correo, contraseña, `registered_at`). Se registra **solo cuando esté final**.
- Back y front en paralelo (ver "Proceso en paralelo").

---

## Back

### B1. Migración `1797010000000-Accounts`

- Enum `user_kind` (`guest`, `registered`) y en `users`: `kind` (por defecto `guest`), `email`, `password_hash`, `recovery_code_hash`, `registered_at` y `last_seen_at`.
- Índice único `users_email_lower_key` sobre `lower(email)`, índice sobre `recovery_code_hash` y `CHECK` `users_kind_fields_check` con las invariantes de la spec.
- Tabla `sessions` (`id`, `user_id` con `ON DELETE CASCADE`, `token_hash` único, `created_at`, `expires_at`, `last_used_at`, `user_agent`) e índice sobre `user_id`.
- `down` en orden inverso.
- Entidades: columnas nuevas en `src/users/user.entity.ts` y `src/auth/session.entity.ts`; registro en `entities.ts`.
- Se prueba up/down en `fluento-db-test` dentro de una transacción con rollback (con el candado) y **después** se registra en `migrations.ts`.

### B2. Configuración

- `gameConfig.auth` (o `authConfig`) con nombre de la cookie, duraciones, horas de renovación y largos de nombre y contraseña.
- `authConfig.rateLimits` y la variable `AUTH_RATE_LIMIT_ENABLED` (Joi, por defecto `true`; `false` en `.env.test`).
- `DEFAULT_USER_ID` pasa a ser opcional en `env.validation.ts` y en `app.config.ts`.
- `.env.example` documentado.

### B3. Reglas puras (`src/auth/`)

- `recovery-words.ts`: la lista de 256 palabras.
- `recovery-code.ts`: `generateRecoveryCode(random)`, `normalizeRecoveryCode(text)` y `hashRecoveryCode(code)`.
- `session-token.ts`: `generateSessionToken()` y `hashSessionToken(token)`.
- `session.rules.ts`: `sessionDays(kind)`, `expiresAt(now, kind)` y `shouldRenew(lastUsedAt, now)`.
- `rate-limit.ts`: contador en memoria por clave con ventana fija; devuelve `{ allowed, retryAfterSeconds }`.

### B4. Errores

- En `error-code.ts`: `UNAUTHENTICATED`, `INVALID_RECOVERY_CODE`, `FORBIDDEN_ORIGIN`, `DEFAULT_USER_NOT_AVAILABLE`, `ALREADY_REGISTERED` y `TOO_MANY_ATTEMPTS`.
- `src/auth/auth.errors.ts` con los `AppError` (401, 401, 403, 404, 409, 429).
- El filtro de errores agrega `Retry-After` en el 429.

### B5. Sesiones y resolución (`src/auth/`)

- `SessionService`: crear (borra la sesión de la cookie y las vencidas del usuario), resolver por token (con renovación y `last_seen_at`), borrar una y borrar todas las de un usuario. Usa `CLOCK`.
- `session-cookie.ts`: poner y limpiar la cookie con los atributos de la spec (`Secure` solo en producción).
- `SessionResolver` (interfaz y token `SESSION_RESOLVER`) con `CookieSessionResolver`.
- `SessionGuard` global (`APP_GUARD`) y el decorador `@Public()`; `GET /health` queda pública.
- `CurrentUserProvider` y `@CurrentUser()` leen `req.user`. Se borran el fallback a `DEFAULT_USER_ID` y `DEFAULT_USER_MISSING_MESSAGE`.
- Se agrega `cookie-parser` en `app.setup.ts`.

### B6. CORS, Origin y límite de intentos

- `app.enableCors({ origin: CORS_ORIGIN, credentials: true })`.
- `OriginCheckMiddleware`: 403 `FORBIDDEN_ORIGIN` en mutaciones con un `Origin` distinto.
- `RateLimitGuard` con un decorador `@RateLimit('guest' | 'login' | 'recover')`; desactivable por configuración.

### B7. Servicio y endpoints (`src/auth/auth.service.ts`, `auth.controller.ts`)

- `POST /auth/guest`: crea el usuario con los valores por defecto (los mismos de `DEFAULT_USER_PROFILE`, nivel sin elegir) y sus estadísticas iniciales, genera el código (reintenta ante colisión), crea la sesión y responde 201 `{ user, recoveryCode }`.
- `POST /auth/recover`, `GET /auth/default-user`, `POST /auth/default-user/claim` y `POST /auth/logout`, como en la spec.
- `AuthModule` registrado en `app.module.ts`. Swagger completo con los DTOs en `src/auth/dto/` y la cookie documentada (`ApiCookieAuth`).

### B8. `/me`

- `GET /me` nuevo en `MeController`, que responde `MeDto`.
- `MeDto` agrega `kind`, `email` y `hasRecoveryCode`; `toMeDto` actualizado (también la respuesta de `PATCH /me`).
- `POST /me/recovery-code`: solo invitados; 409 `ALREADY_REGISTERED` para un registrado.

### B9. Pruebas e2e: `createTestApp`

- `createTestApp(configure?, { auth: 'fixed' | 'real' } = { auth: 'fixed' })`. Con `fixed` sobrescribe `SESSION_RESOLVER` con uno que devuelve el usuario de `DEFAULT_USER_ID`.
- Las ~281 e2e existentes no cambian.

### B10. Pruebas

- **Unitarias:** B3 completo (lista sin tildes ni repetidas, normalización, renovación en el límite de 24 h, ventana del límite), `OriginCheckMiddleware`, DTOs (nombre recortado de 2 a 30), `toMeDto`.
- **E2E** (`test/auth.e2e-spec.ts`, `{ auth: 'real' }`, con el candado de la base):
  - crear invitado: 201, cookie `httpOnly` y `SameSite=Lax`, el token no aparece en el body, nivel sin elegir;
  - `GET /me` con y sin cookie; varias rutas existentes dan 401 sin cookie;
  - recuperar con el código exacto, con mayúsculas y espacios, y con un código inválido;
  - regenerar el código: el viejo da 401 y el nuevo funciona;
  - "Continuar como": disponible, no disponible sin `DEFAULT_USER_ID` y 404 al reclamarlo;
  - logout: la cookie se limpia y la sesión deja de servir;
  - sesión vencida y renovación con el `CLOCK` falso;
  - `FORBIDDEN_ORIGIN` con un `Origin` ajeno; sin `Origin` pasa;
  - 429 con `Retry-After` activando el límite con valores bajos.
- **E2E** (`test/isolation.e2e-spec.ts`): dos invitados no ven el progreso, las palabras propias ni las sesiones del otro.

---

## Front

### F1. Cliente y caché

- `src/shared/api/client.ts` con `credentials: 'include'`.
- 401 global en el `QueryCache` y el `MutationCache` de `src/app/query-client.ts`: limpia la caché y marca la sesión como perdida (salvo en `/auth/recover`).

### F2. API de auth (`src/features/auth/`)

- `api.ts` y `queries.ts`: `useMe()` (query `['me']`), `useCreateGuest()`, `useRecover()`, `useDefaultUser()`, `useClaimDefaultUser()`, `useLogout()` y `useRegenerateRecoveryCode()`.
- Tipos provisionales en `src/features/auth/api-types.ts`, con casts marcados `Provisional (fase 5)`, hasta que corra `gen:api`.

### F3. `AuthGate`

- En `App.tsx`, alrededor del shell: cargando, 401 → Bienvenida, error → "No pudimos conectar con Fluento." con "Reintentar", 200 → shell.
- `LevelWelcome` sigue igual después de entrar.

### F4. Bienvenida (`WelcomePage.tsx`)

- Logo D3, "¿Cómo te llamas?", "Empezar", "Continuar como {name}" si está disponible y "Tengo un código".
- Validación del nombre en línea y mensaje del 429.

### F5. Código de recuperación (`RecoveryCodeScreen.tsx`)

- Código grande, "Copiar" con `aria-live`, aviso y "Listo, guardé mi código". Se reutiliza al regenerarlo.

### F6. "Tengo un código" (`RecoverForm.tsx`)

- Campo, "Entrar", el error del 401 y "Volver".

### F7. Cerrar sesión

- `LogoutButton` con el diálogo para invitados; `queryClient.clear()` al terminar.
- En la sección Cuenta de `/settings` (nueva, primera), en la hoja "Más" y en el pie del menú lateral.
- En la sección Cuenta, para invitados: "Generar nuevo código" con su aviso.

### F8. Pruebas

- `renderWithProviders` y los fixtures MSW con un handler de `GET /me` logueado por defecto (`src/test/fixtures/auth.ts`). Las ~487 pruebas existentes no cambian.
- `AuthGate`, Bienvenida, código con "Copiar", "Continuar como", "Tengo un código", 401 global y cerrar sesión con el aviso.

### F9. Verificación visual

- Con datos simulados: Bienvenida (con y sin "Continuar como"), código, "Tengo un código", el diálogo de cerrar sesión y la sección Cuenta de invitado.
- 360, 768, 1280 y 1920 px, claro y oscuro, sin desplazamiento horizontal.

---

## Proceso en paralelo

1. El back y el front arrancan a la vez con el contrato de la spec. Cada agente publica su contrato en el scratchpad apenas lo tenga estable y lo marca "ACTUALIZADO <hora>" si cambia un DTO.
2. El front usa `src/features/auth/api-types.ts` con casts `Provisional (fase 5)`.
3. Cuando el back esté listo, el agente principal corre `pnpm gen:api` contra el back levantado en un puerto propio y **se borra el archivo provisional antes del commit**.
4. Las diferencias de contrato se corrigen en el back.

## Hecho cuando

1. Sin cookie, la app muestra la Bienvenida; con un nombre, entra como invitado, ve su código una vez y sigue al flujo de elegir nivel.
2. Con el código, otro navegador entra al mismo invitado; un código inválido da un mensaje claro.
3. "Continuar como Estudiante" entra al usuario fijo con todo su progreso.
4. Cerrar sesión limpia la caché y vuelve a la Bienvenida; el invitado ve el aviso antes.
5. Cualquier ruta sin `@Public()` da 401 sin sesión; un `Origin` ajeno da 403; el límite da 429 con `Retry-After`.
6. Dos invitados no ven nada del otro.
7. Las e2e y las pruebas del front existentes pasan sin cambios.
8. Capturas sin desplazamiento horizontal de 320 a 1920 px, en claro y oscuro.
9. Back: `pnpm lint && pnpm test && pnpm test:e2e && pnpm build` en verde. Front: `pnpm lint && pnpm format:check && pnpm test && pnpm build` en verde, sin el archivo de tipos provisional.

## Desviaciones al implementar

Implementado en back `src/auth` (más `src/users` y `src/common/config`) y front `src/features/auth`, `src/app` y `src/shared/api`, en el mismo commit que el corte 15. Cambios respecto al spec y a este plan:

- **Código de recuperación `palabra-palabra-palabra-NNNN`** (3 palabras y 4 dígitos, unos 37 bits), no `palabra-palabra-NN` (unos 22 bits). Viene de la revisión de seguridad: la recuperación no apunta a un usuario, así que basta acertar el código de cualquier invitado. Se genera con un token propio, `RECOVERY_RANDOM` (`crypto.randomInt`), no con el `RANDOM` del estudio. El índice sobre `recovery_code_hash` es único y parcial.
- **Migración:** `1797010000000-Accounts` incluye también el cambio de `words_created_by_fkey` a `ON DELETE CASCADE` (ver el plan del corte 15). El `CHECK` se llama `users_registered_credentials_check`. Se registró en `migrations.ts` solo con la versión final.
- **Límites de intentos** (`authConfig.rateLimits` en `src/auth/auth.config.ts`, `RateLimiter` y `RateLimitGuard`):
  - por IP, con IPv6 agrupado por /64: `guest` 10 por hora, `recover` y `login` 5 cada 15 minutos, `defaultUserClaim` 10 por hora;
  - tope global de 300 `POST /auth/recover` fallidos por hora, de todas las IP juntas;
  - si el limitador llega a su máximo de claves, rechaza las nuevas con 429 en lugar de expulsar contadores vivos.
- **Configuración:** `NODE_ENV` validado (`development`, `test` o `production`); `TRUST_PROXY_HOPS` (entero de 0 a 10, opcional) para `trust proxy`; con `NODE_ENV=production` están prohibidos `DEFAULT_USER_ID` y `AUTH_RATE_LIMIT_ENABLED=false`. `.env.test` lleva `AUTH_RATE_LIMIT_ENABLED=false`.
- **`Origin`:** guard global `OriginGuard` (antes del `SessionGuard`) en lugar de `OriginCheckMiddleware`.
- **`POST /auth/logout` es pública e idempotente:** sin sesión también responde 204.
- **Regenerar el código** (`POST /me/recovery-code`, 201) cierra las demás sesiones del usuario; la actual sigue.
- **`@UserAgent()`:** decorador de parámetro propio para leer el `User-Agent`. Con `@Headers('user-agent')` Swagger marcaba el header como obligatorio, y `gen:api` lo dejaba como requerido en los tipos del front.
- **Archivos del back:** `token.ts` (token y SHA-256), `recovery-code.ts`, `recovery-words.ts`, `sessions.service.ts` (duraciones y renovación incluidas), `guests.service.ts`, `session-resolver.ts`, `session-cookie.ts`, `session.guard.ts`, `origin.guard.ts`, `rate-limiter.ts`, `rate-limit.guard.ts`, `client-ip.ts`, `auth.controller.ts` y `me-recovery-code.controller.ts`. No hay `auth.service.ts`, `session.rules.ts` ni `auth.errors.ts`.
- **Archivos del front:** `AuthGate.tsx`, `AuthScreen.tsx`, `WelcomeScreen.tsx`, `RecoveryCodeScreen.tsx` y `RecoveryCode.tsx`, `RecoverScreen.tsx`, `LogoutButton.tsx` y `session.ts`. Los tipos de `api-types.ts` salen del Swagger generado; no quedó ningún tipo provisional.
- **Cerrar sesión en el front:** `endSession` borra todas las consultas salvo `['me']` y la deja en `null`, en lugar de `queryClient.clear()`. El botón está en la hoja "Más", en el pie del menú lateral expandido (≥1024 px) y en Ajustes; en la barra de íconos (640 a 1023 px) solo en Ajustes.
- **Textos:** "Tu código de recuperación" (en lugar de "Guarda tu código") y "Ese código no es válido" para un código inválido.
- **Pruebas:** e2e nuevas `test/auth.e2e-spec.ts`, `test/auth-security.e2e-spec.ts` (endurecimiento) y `test/isolation.e2e-spec.ts`. Una segunda llamada a `createTestApp` en el mismo archivo falla (la primera deja `DATABASE_URL` apuntando a la base de pruebas), así que la de aislamiento usa `anotherTestApp()`. Totales al cerrar la fase en el plan del corte 15.
