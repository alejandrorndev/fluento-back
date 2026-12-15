# Plan de implementación, corte 15: Cuentas

Fecha: 2026-12-15
Estado: **hecho** (2026-12-15), junto con el corte 14: back `56cb33e`, front `e5ce4aa`.
Spec: `docs/specs/2026-12-15-fase-5-design.md`, "Borrado en cascada", "API" (corte 15), "Logro `account-created`" y "UX por pantalla" (login, crear cuenta, aviso para invitados y Perfil → Cuenta). Se apoya en el corte 14: `2026-12-15-corte-14-invitados.md` (migración, sesiones, guard y Bienvenida).

## Objetivo

Un invitado puede crear una cuenta con correo y contraseña sin perder su progreso, porque se convierte el mismo usuario. Un registrado entra desde cualquier navegador con su correo, administra su cuenta (nombre, correo, contraseña y sesiones) y puede borrarla con todo su progreso.

## Convenciones

- Rama `develop`. **Un commit por repositorio para todo el corte**; los docs van en un commit aparte.
- Jest y ESLint, nunca Vitest ni oxlint.
- Las columnas ya existen (migración `Accounts` del corte 14). La única migración nueva es `DeleteUserCascade`.
- Contraseñas con argon2id (paquete `argon2`). Nunca se registran contraseñas, hashes ni tokens.
- Back y front en paralelo (ver "Proceso en paralelo").

---

## Back

### B1. Migración `1797020000000-DeleteUserCascade`

- Cambia `words_created_by_fkey` de `ON DELETE SET NULL` a `ON DELETE CASCADE`. El `down` la deja como estaba.
- Antes de escribirla, se vuelven a revisar todas las FK a `users` (`pg_constraint`) por si un corte posterior agregó otra sin cascada.
- Se prueba up/down en `fluento-db-test` dentro de una transacción con rollback y después se registra.

### B2. Contraseñas (`src/auth/password.ts`)

- `hashPassword(plain)` y `verifyPassword(hash, plain)` con argon2id.
- `verifyDummy(plain)`: verificación contra un hash fijo para igualar el tiempo cuando el correo no existe.

### B3. Errores

- En `error-code.ts`: `INVALID_CREDENTIALS` (401), `WRONG_PASSWORD` (403), `NOT_REGISTERED` (409) y `EMAIL_TAKEN` (409).

### B4. Registro y login (`src/auth/`)

- `POST /auth/register`: solo invitados; normaliza el correo (recorte), comprueba que no esté tomado, guarda el hash, fija `registered_at`, anula el código, rota la sesión (30 días), evalúa los logros y responde `{ user, newAchievements }`. Una violación de `users_email_lower_key` por carrera se traduce a `EMAIL_TAKEN`.
- `POST /auth/login` (`@Public()`, límite `login`): busca por `lower(email)` entre los registrados, verifica (o `verifyDummy`), cierra la sesión de la cookie sin borrar al invitado y crea la sesión.
- `POST /auth/logout-all`: borra todas las sesiones del usuario y limpia la cookie.

### B5. `/me` (`src/users/`)

- `PATCH /me`: `name` opcional (recortado, 2 a 30) y `cefrLevel` opcional; al menos uno.
- `PATCH /me/email`: solo registrados; verifica `currentPassword`; `EMAIL_TAKEN`.
- `PATCH /me/password`: solo registrados; verifica `currentPassword`; cierra las demás sesiones.
- `DELETE /me`: `{ password }` para registrados y `{ confirm: 'BORRAR' }` para invitados; borra el usuario y limpia la cookie.

### B6. Logro

- Métrica `registered` en `achievements.rules.ts`.
- `account-created` ("Cuenta creada", 🔐, "Crea tu cuenta para guardar tu progreso") en `achievements.catalog.ts`; el catálogo queda en **33**.
- `newAchievements` solo en `POST /auth/register`.

### B7. Pruebas

- **Unitarias:** B2, DTOs (correo, contraseña de 7, 8, 128 y 129 caracteres, `confirm` exacto, `PATCH /me` vacío), métrica `registered`.
- **E2E** (`test/accounts.e2e-spec.ts`, `{ auth: 'real' }`, con el candado de la base):
  - registrar: mismo id de usuario, progreso intacto (estadísticas y palabras), código anulado (`/auth/recover` da 401), sesión rotada (la cookie vieja da 401), logro `account-created` y catálogo en 33;
  - `EMAIL_TAKEN` con otro uso de mayúsculas; `ALREADY_REGISTERED` al registrarse dos veces;
  - login correcto; correo inexistente y contraseña incorrecta con el mismo cuerpo de error; login desde un invitado que no lo borra;
  - cambiar el nombre (invitado y registrado), el correo y la contraseña; la contraseña cierra las otras sesiones pero no la actual; `WRONG_PASSWORD`; `NOT_REGISTERED` para invitados;
  - logout-all;
  - borrar la cuenta de un registrado y de un invitado: no queda ninguna fila del usuario en ninguna tabla con FK a `users` (incluidas sus palabras propias); la cookie se limpia;
  - borrar el usuario fijo deja `GET /auth/default-user` en `available: false`.

---

## Front

### F1. API (`src/features/auth/`)

- `useLogin()`, `useRegister()`, `useLogoutAll()`, `useUpdateName()`, `useChangeEmail()`, `useChangePassword()` y `useDeleteAccount()`.
- Tipos provisionales con casts `Provisional (fase 5)` hasta `gen:api`.

### F2. Login (`LoginForm.tsx`)

- Paso "Ya tengo cuenta" de la Bienvenida y ruta `/login`.
- Con un invitado activo, el aviso "Perderás el progreso de {name} en este navegador…" antes de enviar.
- Errores de 401 y 429; la nota de "¿Olvidaste tu contraseña?" sin enlace.

### F3. Crear cuenta (`RegisterForm.tsx`)

- Correo, contraseña, confirmación, mostrar u ocultar e indicador de fuerza (`password-strength.ts`, función pura con pruebas).
- `EMAIL_TAKEN` con el enlace a iniciar sesión.
- Al terminar: actualiza `['me']`, muestra el toast del logro 🔐 e invalida los logros.

### F4. Aviso para invitados (panel)

- `GuestNudgeCard.tsx` arriba en `DashboardPage.tsx`, solo para invitados.
- "Ahora no" guarda la fecha en `fluento.guestNudgeDismissedAt` y la oculta 7 días.

### F5. Sección Cuenta (`/settings`)

- Nombre editable para todos.
- Invitado: "Crear cuenta" y "Generar nuevo código" (del corte 14).
- Registrado: correo y contraseña, cada uno con su formulario y la contraseña actual.
- "Cerrar sesión", "Cerrar sesión en todos los dispositivos" y "Borrar cuenta" en una zona de peligro con confirmación fuerte (contraseña o `BORRAR`).
- Después de cerrar todas o borrar: `queryClient.clear()` y la Bienvenida.

### F6. Pruebas

- Login con y sin aviso de invitado, errores.
- Crear cuenta: validación, indicador de fuerza, `EMAIL_TAKEN`, toast del logro.
- Aviso del panel: visible para invitados, oculto para registrados, descartado 7 días con fecha falsa.
- Sección Cuenta de invitado y de registrado: nombre, correo, contraseña con `WRONG_PASSWORD`, cerrar todas y borrar cuenta.
- Fixtures MSW de un usuario registrado (`src/test/fixtures/auth.ts`).

### F7. Verificación visual

- Con datos simulados: login (con el aviso), crear cuenta, aviso del panel y la sección Cuenta de invitado y de registrado, con el diálogo de borrar.
- 360, 768, 1280 y 1920 px, claro y oscuro, sin desplazamiento horizontal.

---

## Proceso en paralelo

1. El back y el front arrancan a la vez con el contrato de la spec. Cada agente publica su contrato en el scratchpad apenas lo tenga estable y lo marca "ACTUALIZADO <hora>" si cambia un DTO.
2. El front usa los tipos provisionales con casts `Provisional (fase 5)`.
3. Cuando el back esté listo, el agente principal corre `pnpm gen:api` contra el back levantado en un puerto propio y **se borra el archivo provisional antes del commit**.
4. Las diferencias de contrato se corrigen en el back.

## Hecho cuando

1. Un invitado crea su cuenta y conserva todo su progreso; recibe el logro 🔐 y el catálogo muestra 33.
2. Con la cuenta creada, el código de recuperación deja de servir y se entra con correo y contraseña desde otro navegador.
3. El login con datos incorrectos da el mismo mensaje sin importar qué falló; el límite da 429.
4. Iniciar sesión en un navegador con un invitado avisa antes y no borra al invitado.
5. Cambiar la contraseña cierra las demás sesiones; "Cerrar sesión en todos los dispositivos" cierra todas.
6. Borrar la cuenta elimina todo el progreso del usuario, incluidas sus palabras propias.
7. El aviso del panel aparece solo a invitados y se puede descartar 7 días.
8. Capturas sin desplazamiento horizontal de 320 a 1920 px, en claro y oscuro.
9. Back: `pnpm lint && pnpm test && pnpm test:e2e && pnpm build` en verde. Front: `pnpm lint && pnpm format:check && pnpm test && pnpm build` en verde, sin el archivo de tipos provisional.

## Desviaciones al implementar

Implementado en back `src/auth` (`account.controller.ts`, `account.service.ts`, `password-hasher.ts`, `account-achievements.ts`) y `src/users`, y en front `src/features/account` y `src/features/dashboard`, en el mismo commit que el corte 14. Cambios respecto al spec y a este plan:

- **Sin migración `DeleteUserCascade`:** el cambio de `words_created_by_fkey` a `ON DELETE CASCADE` quedó dentro de `1797010000000-Accounts`, que todavía no estaba registrada. La e2e de `DELETE /me` comprueba que no queda ninguna fila del usuario.
- **Contraseñas** en `src/auth/password-hasher.ts` (argon2id), no `password.ts`.
- **Códigos de estado y respuestas:**
  - `POST /auth/register` responde **201** `{ user, newAchievements }` (no 200);
  - `POST /auth/login` responde 200 con `AuthUserDto` (`{ user }`); no hay un `LoginResponseDto` aparte;
  - `PATCH /me/password` y `DELETE /me` responden 204; `POST /auth/logout-all` también.
- **`PATCH /me`:** `name` de 2 a 30 caracteres (recortado) y `cefrLevel`, los dos opcionales, con al menos uno.
- **Endurecimiento** (revisión de seguridad):
  - `passwordCheck`, 5 cada 15 minutos **por usuario**, en `PATCH /me/email`, `PATCH /me/password` y `DELETE /me`;
  - `register`, 5 por hora por usuario y también por IP;
  - el registro comprueba que el correo esté libre **antes** de calcular el hash (no gasta argon2 en un correo tomado);
  - el registro destruye **todas** las sesiones del usuario, no solo la de la cookie, y crea una nueva de registrado;
  - las sesiones de registrado tienen un **tope absoluto de 180 días** desde que se crearon, aunque se renueven.
- **Crear cuenta es una página**, `/account/create` (`CreateAccountPage` y `CreateAccountForm`), no un diálogo. El login es la página `/login` (`LoginPage`), fuera del `AuthGate`.
- **Aviso para invitados:** `GuestBanner.tsx` (no `GuestNudgeCard.tsx`). "Ahora no" guarda la fecha hasta la que queda oculto en `fluento.guestBanner.dismissedUntil` (no `fluento.guestNudgeDismissedAt`).
- **Sección Cuenta:** `AccountSection.tsx`, con `NameEditor`, `ChangeEmailDialog`, `ChangePasswordDialog`, `RegenerateCodeDialog`, `LogoutAllDialog` y `DeleteAccountDialog`.
- **Después de cerrar todas o borrar la cuenta:** `endSession` (borra todo salvo `['me']`, que queda en `null`) en lugar de `queryClient.clear()`.
- **Pruebas:**
  - back: 757 unitarias y 418 e2e en 19 suites, con las nuevas `auth`, `auth-security`, `accounts` e `isolation`;
  - front: 579 pruebas en 64 suites.
- **Pendientes:**
  - `test/setup-e2e.ts`: una segunda llamada a `createTestApp` en el mismo archivo falla porque la primera deja `DATABASE_URL` apuntando a la base de pruebas (`isolation` lo esquiva con `anotherTestApp()`);
  - el menú lateral no tiene desplazamiento: con 800 px de alto no se ve completo.
