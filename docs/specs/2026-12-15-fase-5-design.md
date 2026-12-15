# Fase 5: Usuarios

Fecha: 2026-12-15

**Estado: hecha** (2026-12-15). Back `56cb33e`, front `e5ce4aa`. Lo que cambió al implementar está en "Desviaciones al implementar", al final.

Diseño aprobado por el usuario el 2026-12-15. Decisiones de partida:
- El registro es **opcional**. Se entra como **invitado con nombre**, y un **código de recuperación** permite volver a esa cuenta en otro navegador.
- Las sesiones van en una **cookie `httpOnly`**, no en un token que maneje el front.
- El orden de las fases cambia: **5 Usuarios → 6 Despliegue → 7 IA** (ver la visión general).

## Objetivo

Que varias personas puedan usar Fluento, cada una con su propio progreso, sin que registrarse sea un obstáculo para empezar. Quien llega escribe su nombre y empieza a estudiar como invitado. Si quiere asegurar su progreso, crea una cuenta con correo y contraseña sobre el mismo usuario, sin perder nada.

| Corte | Qué se construye |
|---|---|
| **14. Invitados** | La migración de cuentas y sesiones, el `SessionGuard`, la Bienvenida, el invitado con nombre y código de recuperación, "Continuar como …" para el usuario fijo y cerrar sesión (back y front) |
| **15. Cuentas** | Registro sobre el invitado, login, el perfil con la sección Cuenta (nombre, correo, contraseña, sesiones, borrar cuenta), el aviso para invitados y el logro `account-created` (back y front) |

## Alcance

- Cuentas de dos tipos sobre la misma tabla `users`: **invitado** (`guest`) y **registrado** (`registered`). Registrarse convierte al mismo usuario; no hay copia ni fusión de progreso.
- Sesiones guardadas en la base, identificadas por un token aleatorio que solo viaja en una cookie.
- Protección básica: contraseñas con argon2id, `SameSite=Lax`, comprobación de `Origin` en las mutaciones, CORS con credenciales y límite de intentos en memoria.
- `CurrentUserProvider` sigue siendo **el único punto** que resuelve el usuario. Los controladores de los módulos no cambian.

## Fuera de alcance

- **Restablecer la contraseña por correo** ("Olvidé mi contraseña"): necesita un servicio de correo y va en la **fase 6**, junto con el despliegue.
- **Despliegue** (Vercel, Render y Neon) y CI: fase 6.
- Verificar el correo, login con Google u otros proveedores, 2FA.
- Fusionar el progreso de un invitado con una cuenta existente: al iniciar sesión, el invitado del navegador se descarta (con aviso).
- Roles o administración de usuarios.
- Guardar en el servidor las preferencias que hoy viven en `localStorage` (voz, tema).
- Límite de intentos compartido entre varias instancias del back (Redis o similar): en memoria basta mientras haya una sola instancia.

---

## Modelo

### Columnas nuevas en `users`

| Columna | Tipo | Detalle |
|---|---|---|
| `kind` | enum `user_kind` (`guest`, `registered`) | Por defecto `guest`. El usuario fijo que ya existe queda como `guest` |
| `email` | text, nullable | Índice único `users_email_lower_key` sobre `lower(email)`. Se guarda recortado y tal como lo escribió el usuario; se compara en minúsculas |
| `password_hash` | text, nullable | argon2id con el paquete `argon2` (parámetros por defecto de la librería) |
| `recovery_code_hash` | text, nullable | SHA-256 en hex del código normalizado. El código es aleatorio, así que no hace falta argon2 |
| `registered_at` | timestamptz, nullable | Cuándo se registró |
| `last_seen_at` | timestamptz, nullable | Se actualiza con la misma frecuencia que la renovación de la sesión (como mucho una vez al día) |

Invariantes:
- `guest`: `email`, `password_hash` y `registered_at` son nulos.
- `registered`: `email`, `password_hash` y `registered_at` no son nulos, y `recovery_code_hash` es nulo.

Se comprueban en el servicio y con un `CHECK` en la migración (`users_kind_fields_check`).

### Tabla `sessions`

| Columna | Detalle |
|---|---|
| `id` | uuid |
| `user_id` | FK a `users`, `ON DELETE CASCADE` |
| `token_hash` | text, único (`sessions_token_hash_key`). SHA-256 en hex del token |
| `created_at` | timestamptz |
| `expires_at` | timestamptz |
| `last_used_at` | timestamptz |
| `user_agent` | text, nullable, recortado a 200 caracteres |

- Índice sobre `user_id` (para cerrar todas las sesiones de un usuario).
- La base **nunca guarda el token**, solo su hash: si se filtra la tabla, las sesiones no se pueden usar.

### Migración `1797010000000-Accounts`

Crea todo lo del modelo de una vez, incluido lo que usa el corte 15: el enum `user_kind`, las columnas de `users`, el índice único de correo, un índice sobre `recovery_code_hash` (para recuperar), el `CHECK` y la tabla `sessions`. El `down` lo deshace en orden inverso. Se prueba up/down en `fluento-db-test` dentro de una transacción con rollback **antes** de registrarla en `migrations.ts`: el back del usuario corre en modo watch y la aplica al instante.

### Borrado en cascada

`DELETE /me` borra la fila de `users` y confía en las FK para borrar el progreso. Revisión de las FK a `users` hecha al escribir esta spec:
- Todas tienen `ON DELETE CASCADE` **menos `words_created_by_fkey`** (`ON DELETE SET NULL`), de la migración `InitialContent`. Con `SET NULL`, las palabras propias de un usuario borrado quedarían huérfanas: no las ve nadie (la visibilidad exige `source = 'user'` y el dueño), pero ocupan espacio y bloquean el término.
- El corte 15 la cambia a `ON DELETE CASCADE` en su propia migración, `1797020000000-DeleteUserCascade`. Las palabras del seed tienen `created_by` nulo, así que el cambio no las toca.
- La e2e de `DELETE /me` comprueba que no queda ninguna fila del usuario en ninguna tabla con FK a `users`.

---

## Sesiones y cookie

- **Token:** 32 bytes aleatorios en base64url (`crypto.randomBytes`). Solo viaja en la cookie; **nunca** en el body, en los logs ni en la URL.
- **Cookie `fluento_session`:**
  - `httpOnly`, `SameSite=Lax`, `Path=/`;
  - `Secure` solo si `NODE_ENV=production`;
  - `Max-Age` igual a la duración de la sesión.
- **Duración**, deslizante:
  - invitado: **365 días**;
  - registrado: **30 días**.
- **Renovación:** cuando se usa una sesión cuyo `last_used_at` tiene más de 24 horas, se actualizan `last_used_at`, `expires_at` y `users.last_seen_at`, y se vuelve a enviar la cookie con el nuevo `Max-Age`. Así no se escribe en la base en cada request.
- **Sesión vencida:** si `expires_at` ya pasó, el guard la borra y responde 401 `UNAUTHENTICATED`.
- **Crear una sesión** cuando la cookie ya trae otra (crear invitado, recuperar, "Continuar como", login): la anterior se borra primero. Nunca quedan dos sesiones vivas apuntando a la misma cookie.
- **Rotación al registrarse:** se borra la sesión de invitado y se crea una de registrado con 30 días (evita la fijación de sesión).
- **Limpieza:** las sesiones vencidas se borran cuando el guard las encuentra y, además, al crear una sesión se borran las vencidas del mismo usuario. No hace falta un job.
- La hora sale del `CLOCK` inyectado, para poder probar vencimientos y renovaciones.

`gameConfig.auth` (o `authConfig`, si se prefiere separarlo del juego):

```ts
auth: {
  cookieName: 'fluento_session',
  guestSessionDays: 365,
  registeredSessionDays: 30,
  renewAfterHours: 24,
  nameMinLength: 2,
  nameMaxLength: 30,
  passwordMinLength: 8,
  passwordMaxLength: 128,
}
```

---

## Código de recuperación

- **Formato:** `palabra-palabra-NN`, por ejemplo `luna-tigre-47`.
- Las palabras salen de una lista fija de **256 palabras en español**, cortas (3 a 7 letras), comunes y sin tildes, sin ñ y sin palabras ofensivas, en `src/auth/recovery-words.ts`. `NN` son dos dígitos (`00`–`99`). Todo se elige con el `RANDOM` inyectado.
- Hay 256 × 256 × 100 ≈ 6,5 millones de códigos. Con el límite de 5 intentos cada 15 minutos por IP, adivinar uno concreto no es práctico; aun así, es una protección pensada para un producto personal, no para datos sensibles (ver "Riesgos").
- **Normalización** antes de comparar o guardar: recortar, minúsculas, cualquier grupo de espacios, guiones bajos o guiones pasa a un solo guion. `Luna Tigre 47` y ` luna-tigre-47 ` son el mismo código.
- Se guarda `recovery_code_hash = sha256(normalizado)`. Para recuperar se busca por ese hash entre los usuarios `guest`.
- **Colisión:** si el hash ya existe (muy improbable), se genera otro, hasta 5 veces; después, 500 `INTERNAL_ERROR`.
- **Se muestra una sola vez**, al crear el invitado o al regenerarlo. El back no lo puede volver a mostrar.
- Regenerarlo invalida el anterior.
- Al registrarse, el código se anula (`recovery_code_hash = null`): desde ahí se entra con correo y contraseña.
- El usuario fijo existente **no tiene código** (`hasRecoveryCode: false`) hasta que lo genere desde el perfil.

---

## Resolución del usuario

### `SessionGuard`

- Guard **global** (`APP_GUARD`) en el módulo `auth`.
- Lee la cookie `fluento_session`, calcula el hash, busca la sesión vigente con su usuario, aplica la renovación y deja el usuario en `req.user`.
- Sin cookie, con un token desconocido o con la sesión vencida: 401 `UNAUTHENTICATED` ("Inicia sesión para continuar.").
- Las rutas públicas se marcan con `@Public()`:
  - `GET /health`;
  - Swagger (`/api/docs` y `/api/docs-json`, que no pasan por el guard);
  - `POST /auth/guest`, `POST /auth/recover`, `POST /auth/login`;
  - `GET /auth/default-user` y `POST /auth/default-user/claim`.
- `POST /auth/logout` **no** es pública: sin sesión responde 401, y el front lo trata igual que un cierre exitoso.

### Un solo punto: `CurrentUserProvider`

- `CurrentUserProvider` y el decorador `@CurrentUser()` siguen siendo **el único punto** que resuelve el usuario. Ahora lo leen de `req.user` en lugar de buscar `DEFAULT_USER_ID`.
- La lectura de la sesión vive detrás de una interfaz, `SessionResolver` (`resolve(req): Promise<User | null>`), con el token `SESSION_RESOLVER`. La implementación real (`CookieSessionResolver`) es la que usa el guard; las pruebas la sustituyen.
- **Los controladores de los módulos no cambian**: siguen recibiendo `@CurrentUser() user: User`.
- `DEFAULT_USER_ID` pasa a ser **opcional** (Joi) y solo habilita "Continuar como …". **No hay ningún fallback** a ese usuario: sin sesión, 401.
- Se borra `DEFAULT_USER_MISSING_MESSAGE` y el 500 asociado: un usuario borrado con una sesión viva no puede existir, porque la sesión se borra en cascada.

### Estrategia de las pruebas e2e

- `createTestApp(configure?, options?)` sigue entrando **como el usuario fijo por defecto**: sobrescribe `SESSION_RESOLVER` con uno que siempre devuelve el usuario de `DEFAULT_USER_ID`. Así las ~281 pruebas e2e existentes no cambian.
- Con `{ auth: 'real' }` usa el resolvedor real con cookies. Las pruebas de auth (`test/auth.e2e-spec.ts`, `test/accounts.e2e-spec.ts`) y la de aislamiento entre usuarios (`test/isolation.e2e-spec.ts`) usan `real` y un `request.agent` de Supertest para conservar la cookie.
- En las e2e el límite de intentos está **desactivado** (o con valores muy altos), salvo en la prueba que lo comprueba, que lo activa con valores bajos.
- El `CLOCK` falso permite probar el vencimiento y la renovación de las sesiones.

---

## CSRF, Origin, CORS y límites

### CORS

- `app.enableCors({ origin: CORS_ORIGIN, credentials: true })`, con el **origen exacto** (sin comodín, que el navegador no admite con credenciales).

### Comprobación de `Origin`

- Un middleware rechaza las **mutaciones** (`POST`, `PUT`, `PATCH`, `DELETE`) con 403 `FORBIDDEN_ORIGIN` si el header `Origin` existe y no es igual a `CORS_ORIGIN`.
- Si no hay `Origin` (curl, Supertest, Swagger del mismo origen), se deja pasar: la cookie `SameSite=Lax` ya impide que otro sitio la envíe en un `POST`.
- Es una protección CSRF básica que se suma a `SameSite`; no hay token CSRF.

### Límite de intentos

- En memoria, por **IP y ruta**, con ventana fija:

  | Ruta | Límite |
  |---|---|
  | `POST /auth/guest` | 10 por hora |
  | `POST /auth/login` | 5 cada 15 minutos |
  | `POST /auth/recover` | 5 cada 15 minutos |

- Al superarlo responde 429 `TOO_MANY_ATTEMPTS` ("Demasiados intentos. Espera unos minutos.") con el header `Retry-After` en segundos.
- Cuenta todos los intentos, no solo los fallidos (más simple y suficiente).
- La IP sale de `req.ip`. Detrás de un proxy (fase 6) habrá que configurar `trust proxy`; se anota en "Riesgos".
- Los límites viven en la configuración (`authConfig.rateLimits`) y se pueden desactivar con `AUTH_RATE_LIMIT_ENABLED=false`, que es lo que usa `.env.test`.

---

## Errores nuevos

| Código | HTTP | Cuándo |
|---|---|---|
| `UNAUTHENTICATED` | 401 | No hay sesión válida |
| `INVALID_RECOVERY_CODE` | 401 | `POST /auth/recover` con un código que no existe |
| `INVALID_CREDENTIALS` | 401 | `POST /auth/login` con correo o contraseña incorrectos (mismo mensaje en los dos casos) |
| `WRONG_PASSWORD` | 403 | La contraseña actual no coincide en `PATCH /me/email`, `PATCH /me/password` o `DELETE /me` |
| `FORBIDDEN_ORIGIN` | 403 | Mutación con un `Origin` distinto de `CORS_ORIGIN` |
| `DEFAULT_USER_NOT_AVAILABLE` | 404 | `POST /auth/default-user/claim` sin usuario fijo disponible |
| `ALREADY_REGISTERED` | 409 | Un registrado intenta registrarse o regenerar el código |
| `NOT_REGISTERED` | 409 | Un invitado intenta cambiar correo o contraseña |
| `EMAIL_TAKEN` | 409 | El correo ya lo usa otra cuenta |
| `TOO_MANY_ATTEMPTS` | 429 | Se superó el límite de intentos |

`WRONG_PASSWORD` es 403 y no 401 a propósito: el front trata cualquier 401 como "sesión perdida" y volvería a la Bienvenida.

---

## API (`/api/v1`)

### Tipos comunes

```ts
MeDto {
  name: string;
  cefrLevel: 'A1' | 'A2' | 'B1' | 'B2';
  levelChosen: boolean;
  kind: 'guest' | 'registered';
  email: string | null;       // null en invitados
  hasRecoveryCode: boolean;   // false en registrados
}

AuthUserResponseDto { user: MeDto }
```

`MeDto` nunca incluye el id, los hashes ni las fechas internas.

### Corte 14

- **`POST /auth/guest`** (pública)
  - Body: `{ name: string }`. Se recorta; debe quedar entre 2 y 30 caracteres. Si no, 400 `VALIDATION_ERROR`.
  - Crea un usuario `guest` con los valores por defecto de hoy (`timezone` `America/Bogota`, `cefrLevel` `B1`, `newWordsPerDay` 10, nivel **sin elegir**) y sus estadísticas iniciales, como el seed del usuario fijo.
  - Genera el código de recuperación, cierra la sesión que traiga la cookie, crea la sesión y pone la cookie.
  - Responde **201** `{ user: MeDto, recoveryCode: string }`.
  - Errores: 400, 403 `FORBIDDEN_ORIGIN`, 429.
- **`POST /auth/recover`** (pública)
  - Body: `{ code: string }` (1 a 60 caracteres).
  - Si el código normalizado coincide con un invitado: cierra la sesión anterior, crea una nueva, pone la cookie y responde 200 `{ user }`. El código **sigue siendo válido** (no es de un solo uso), para poder entrar desde varios dispositivos.
  - Errores: 401 `INVALID_RECOVERY_CODE`, 400, 429.
- **`GET /auth/default-user`** (pública)
  - Responde 200 `{ available: boolean, name: string | null }`.
  - `available` es true solo si `DEFAULT_USER_ID` está configurado, el usuario existe y es `guest`. Si no, `{ available: false, name: null }`.
- **`POST /auth/default-user/claim`** (pública)
  - Cierra la sesión anterior, crea una sesión de invitado para el usuario fijo y pone la cookie. Responde 200 `{ user }`.
  - Errores: 404 `DEFAULT_USER_NOT_AVAILABLE`.
- **`POST /auth/logout`**
  - Borra la sesión actual y limpia la cookie (`Max-Age=0`). Responde **204**.
  - Errores: 401 sin sesión.
- **`GET /me`** (nuevo: hoy solo existen `PATCH /me` y `GET /me/stats`)
  - Responde 200 `MeDto`. Errores: 401.
- **`PATCH /me`**: el mismo body de hoy (`cefrLevel`); la respuesta pasa a ser el `MeDto` ampliado.
- **`POST /me/recovery-code`**
  - Solo invitados. Genera un código nuevo, invalida el anterior y responde 200 `{ recoveryCode }`.
  - Errores: 409 `ALREADY_REGISTERED`.

### Corte 15

- **`POST /auth/register`**
  - Body: `{ email: string; password: string }`. Correo válido (`IsEmail`, máximo 254 caracteres); contraseña de 8 a 128 caracteres. Si no, 400 `VALIDATION_ERROR`.
  - Solo un invitado con sesión. Convierte **al mismo usuario** en `registered`: guarda el correo y el hash, fija `registered_at` y anula `recovery_code_hash`.
  - Rota la sesión: borra la del invitado y crea una de registrado (30 días).
  - Evalúa los logros y responde 200 `{ user: MeDto, newAchievements: AchievementDto[] }` (incluye `account-created`).
  - Errores: 401, 409 `ALREADY_REGISTERED`, 409 `EMAIL_TAKEN` (también si la violación del índice único llega por una carrera), 400.
- **`POST /auth/login`** (pública)
  - Body: `{ email: string; password: string }` (sin reglas de largo, más allá de un máximo de 254 y 128, para no revelar la política).
  - Busca por `lower(email)` entre los registrados y verifica con argon2. Si el correo no existe, igual se ejecuta una verificación contra un hash ficticio, para que el tiempo de respuesta no revele si existe.
  - Si la cookie tenía otra sesión, la cierra. Si era de un invitado, **el invitado no se borra** (sigue accesible con su código); simplemente deja de estar en este navegador. El front ya avisó.
  - Crea la sesión (30 días), pone la cookie y responde 200 `{ user }`.
  - Errores: 401 `INVALID_CREDENTIALS` ("Correo o contraseña incorrectos."), 400, 429.
- **`PATCH /me`**: agrega `name` opcional (recortado, 2 a 30). El body sigue exigiendo al menos un campo; `cefrLevel` pasa a ser opcional. Sirve para invitados y registrados.
- **`PATCH /me/email`**
  - Body: `{ email: string; currentPassword: string }`. Solo registrados.
  - Responde 200 `MeDto`.
  - Errores: 409 `NOT_REGISTERED`, 403 `WRONG_PASSWORD`, 409 `EMAIL_TAKEN`, 400.
- **`PATCH /me/password`**
  - Body: `{ currentPassword: string; newPassword: string }`. Solo registrados.
  - Cambia el hash y **cierra las demás sesiones** del usuario (la actual sigue). Responde 204.
  - Errores: 409 `NOT_REGISTERED`, 403 `WRONG_PASSWORD`, 400.
- **`POST /auth/logout-all`**
  - Borra **todas** las sesiones del usuario, incluida la actual, y limpia la cookie. Responde 204.
  - Un invitado también puede usarlo; necesitará su código para volver.
- **`DELETE /me`**
  - Body de un registrado: `{ password: string }`. Body de un invitado: `{ confirm: 'BORRAR' }` (exacto, en mayúsculas).
  - Borra el usuario; su progreso y sus sesiones se van en cascada. Limpia la cookie y responde 204.
  - Errores: 403 `WRONG_PASSWORD`, 400 si falta el campo que corresponde a su tipo o `confirm` no es `BORRAR`.
  - Si el usuario borrado es el de `DEFAULT_USER_ID`, "Continuar como …" deja de aparecer (`available: false`). `pnpm seed` lo vuelve a crear.

### Panel

Nada nuevo: el aviso para invitados se decide con `GET /me` (`kind`).

---

## Logro `account-created`

| Código | Nombre | Condición | Icono |
|---|---|---|---|
| `account-created` | Cuenta creada | Crear una cuenta (`users.kind = 'registered'`) | 🔐 |

- Descripción: "Crea tu cuenta para guardar tu progreso".
- El catálogo pasa de 32 a **33**. El front sigue sin tener el número escrito a mano.
- Nueva métrica en `achievements.rules.ts`: `registered: boolean`.
- Se evalúa en `POST /auth/register`, que devuelve `newAchievements`. Un usuario que se registra lo obtiene una sola vez, como los demás logros.

---

## UX por pantalla (front)

### `AuthGate`

- Envuelve el shell en `App.tsx`. Llama `GET /me` (query `['me']`).
- Mientras carga: el mismo esqueleto que hoy muestra el shell al arrancar, sin parpadeo de la Bienvenida.
- **401:** muestra la **Bienvenida**, sin shell (sin menú ni barra).
- **Error de red u otro error:** un mensaje "No pudimos conectar con Fluento." y "Reintentar"; nunca la Bienvenida, para no invitar a crear un invitado nuevo por un fallo pasajero.
- **200:** el shell de siempre. El flujo de elegir nivel (`LevelWelcome`) sigue igual: aparece si `levelChosen` es false.

### Bienvenida

- No es una ruta: `AuthGate` la muestra en cualquier URL cuando no hay sesión.
- Logo D3 grande, "Fluento" y una línea "Aprende inglés jugando, a tu ritmo."
- "¿Cómo te llamas?": un campo con `autocomplete="given-name"` y el botón **"Empezar"** (Enter envía). Validación en línea de 2 a 30 caracteres.
- Si `GET /auth/default-user` dice `available`: un botón secundario **"Continuar como {name}"**.
- Enlaces: **"Tengo un código"** y **"Ya tengo cuenta"** (este último, desde el corte 15; en el corte 14 no aparece).
- 429: "Demasiados intentos. Espera unos minutos."
- Al recargar o volver con la URL original, después de entrar se queda en esa URL.

### Código de recuperación (después de "Empezar")

- Título "Guarda tu código". El código en grande, con fuente monoespaciada, y el botón **"Copiar"** (anuncia "Código copiado" con `aria-live`).
- Aviso: "Es la única forma de volver a tu progreso desde otro navegador o si se borran los datos de este. No lo volveremos a mostrar."
- Botón **"Listo, guardé mi código"**. No se puede saltar con Escape ni haciendo clic fuera.
- Después sigue el flujo actual de elegir nivel.
- La misma pantalla se usa al regenerar el código desde el perfil.

### "Tengo un código"

- Un campo con placeholder `luna-tigre-47`, `autocapitalize="none"` y `autocomplete="off"`, y el botón "Entrar".
- 401: "No encontramos ese código. Revisa que esté bien escrito."
- "Volver" regresa a la Bienvenida.

### Login (corte 15)

- Es un paso de la Bienvenida ("Ya tengo cuenta") y también la ruta `/login`: sin sesión, `AuthGate` muestra el login en lugar de la Bienvenida; con sesión de invitado, la ruta se abre dentro del shell (para el registrado que quiere entrar desde un navegador donde había un invitado).
- Correo (`autocomplete="email"`) y contraseña (`autocomplete="current-password"`, con botón mostrar u ocultar).
- **Si hay un invitado activo** en este navegador (la query `['me']` dice `guest`) y se llega a `/login`: aviso antes de enviar, "Perderás el progreso de {name} en este navegador. Si guardaste su código, podrás volver a él." con "Continuar" y "Cancelar".
- 401: "Correo o contraseña incorrectos." 429: el mensaje de intentos.
- Nota "¿Olvidaste tu contraseña? Pronto podrás restablecerla por correo." (sin enlace; llega en la fase 6).

### Crear cuenta (corte 15)

- Desde el perfil o desde el aviso del panel. Diálogo o página `/account/register`, según el shell.
- Correo, contraseña y confirmación (`autocomplete="new-password"`).
- **Indicador de fuerza simple**: débil, aceptable o fuerte según el largo y la variedad de caracteres. Solo orienta; la única regla dura es 8 a 128 caracteres.
- 409 `EMAIL_TAKEN`: "Ese correo ya tiene una cuenta. ¿Quieres iniciar sesión?".
- Al terminar: se actualiza `['me']`, aparece el toast del logro 🔐 y un mensaje "Tu progreso queda guardado en tu cuenta."

### Aviso para invitados (panel, corte 15)

- Tarjeta amable arriba del panel, solo para invitados: "Guarda tu progreso: crea tu cuenta" con "Crear cuenta" y "Ahora no".
- "Ahora no" la oculta **7 días** (`localStorage`, clave `fluento.guestNudgeDismissedAt`).

### Perfil → Cuenta

- No hay página de perfil hoy: la sección **"Cuenta"** va primera en la página `/settings` (Ajustes), antes de "Voz". La entrada del menú sigue siendo "Ajustes".
- Contenido:
  - **nombre**, editable (corte 15);
  - invitado: "Estás como invitado", **"Crear cuenta"** y **"Generar nuevo código"** (aviso: "El código anterior dejará de funcionar.");
  - registrado: **correo** y **contraseña** (cada uno con su formulario que pide la contraseña actual);
  - **"Cerrar sesión"** y **"Cerrar sesión en todos los dispositivos"**;
  - **"Borrar cuenta"**, en una zona de peligro, con confirmación fuerte: el registrado escribe su contraseña y el invitado escribe `BORRAR`.

### Cerrar sesión

- Está en la sección Cuenta y en la hoja "Más" (celular) o el pie del menú lateral (escritorio).
- Un **invitado** ve antes un diálogo: "Sin cuenta, necesitarás tu código para volver. ¿Salir?", con "Crear cuenta", "Salir" y "Cancelar".
- Al cerrar sesión, borrar la cuenta o cerrar todas: se limpia **toda** la caché de TanStack Query (`queryClient.clear()`) y se vuelve a la Bienvenida.

### 401 global

- Cualquier 401 de la API (fuera de `/auth/login` y `/auth/recover`, que muestran su propio error) limpia la caché y deja a `AuthGate` en la Bienvenida.
- Se implementa en el `QueryCache`/`MutationCache` del `queryClient`, no en cada pantalla.

### Cliente HTTP

- `src/shared/api/client.ts` usa `credentials: 'include'` en todas las llamadas.

---

## El usuario fijo existente ("Continuar como …")

- Hoy todo el progreso del usuario está en el usuario fijo (`DEFAULT_USER_ID`, "Estudiante"). La migración lo deja como `guest`, sin código y sin correo: **no se pierde nada**.
- Con `DEFAULT_USER_ID` configurado, la Bienvenida ofrece "Continuar como {name}". Al usarlo, el navegador queda con una sesión de invitado de ese usuario.
- Desde ahí, el usuario puede crear su cuenta (corte 15) y el usuario fijo pasa a `registered`. Desde ese momento "Continuar como …" deja de aparecer y se entra con correo y contraseña.
- `pnpm seed` sigue creando el usuario fijo si falta y no lo modifica si existe.
- **En producción** (fase 6) `DEFAULT_USER_ID` **no se configura**: cualquiera que abriera la app podría entrar como ese usuario mientras sea invitado.

---

## Accesibilidad

- Formularios con `<label>` visibles, `autocomplete` correcto y errores asociados con `aria-describedby`; el error general con `role="alert"`.
- El foco va al título de cada paso de la Bienvenida (código, "Tengo un código", login) al cambiar de paso.
- Los diálogos de confirmación son modales accesibles (foco atrapado, Escape cancela, foco de vuelta al botón que los abrió), salvo la pantalla del código, que no se cierra con Escape.
- "Copiar" anuncia el resultado con `aria-live="polite"`.
- El indicador de fuerza tiene texto ("Débil", "Aceptable", "Fuerte"), no solo color.
- Mostrar u ocultar la contraseña es un botón con `aria-pressed` y `aria-label`.
- Responsive de 320 a 1920 px, con tema claro y oscuro. La Bienvenida se ve bien en un celular sin teclado tapando el botón.

---

## Pruebas

### Back

- **Unitarias:**
  - código de recuperación: formato, lista de 256 palabras sin tildes ni repetidas, normalización (mayúsculas, espacios, guiones bajos) y hash;
  - token y hash de sesión; duración por tipo; cuándo toca renovar (justo antes y justo después de 24 h);
  - límite de intentos: ventana, conteo por IP y ruta, `Retry-After`;
  - comprobación de `Origin` (sin header, igual, distinto, método `GET`);
  - DTOs: nombre recortado de 2 a 30, correo, contraseña de 8 y de 128, `confirm`;
  - métrica `registered` y logro `account-created`.
- **E2E** con `{ auth: 'real' }`:
  - `test/auth.e2e-spec.ts` (corte 14): crear invitado (cookie `httpOnly`, `SameSite=Lax`, sin token en el body), `GET /me` con y sin cookie, recuperar con el código (también con mayúsculas y espacios), código inválido, regenerar el código (el viejo deja de servir), "Continuar como" disponible y no disponible, logout, sesión vencida con `CLOCK`, renovación, `FORBIDDEN_ORIGIN`, 429 con `Retry-After`, y que las rutas sin `@Public()` den 401 sin cookie;
  - `test/accounts.e2e-spec.ts` (corte 15): registrar (mismo usuario, progreso intacto, código anulado, sesión rotada, logro y catálogo en 33), `EMAIL_TAKEN` sin importar mayúsculas, `ALREADY_REGISTERED`, login correcto e incorrecto con el mismo mensaje, login que cierra la sesión de invitado sin borrarlo, cambiar nombre, correo y contraseña (cierra las otras sesiones), `WRONG_PASSWORD`, logout-all, borrar la cuenta de registrado y de invitado con borrado en cascada completo;
  - `test/isolation.e2e-spec.ts`: dos usuarios con su propia cookie no ven el progreso, las palabras propias ni las sesiones del otro (404 con ids ajenos).
- Las ~281 e2e existentes pasan sin cambios con el resolvedor del usuario fijo.

### Front

- `renderWithProviders` y los fixtures MSW siguen autenticados por defecto, con un handler de `GET /me` logueado (invitado con nivel elegido). Las ~487 pruebas existentes no cambian.
- `AuthGate`: cargando, 401 → Bienvenida, error de red → reintentar, 200 → shell.
- Bienvenida: validación del nombre, crear invitado, pantalla del código con "Copiar", "Continuar como" visible u oculto, "Tengo un código" con código inválido, 429.
- 401 global: limpia la caché y vuelve a la Bienvenida.
- Cerrar sesión: aviso para invitados, `queryClient.clear()`.
- Corte 15: login con aviso de invitado, crear cuenta con indicador de fuerza y toast del logro, `EMAIL_TAKEN`, aviso del panel y descartarlo 7 días (con fecha falsa), sección Cuenta de invitado y de registrado, cambiar correo y contraseña con `WRONG_PASSWORD`, borrar cuenta con confirmación.
- Verificación visual con datos simulados: Bienvenida, código, "Tengo un código", login, crear cuenta, aviso del panel y sección Cuenta, a 360, 768, 1280 y 1920 px, claro y oscuro, sin desplazamiento horizontal.

---

## Riesgos

| Riesgo | Mitigación |
|---|---|
| Un invitado pierde la cookie (borra los datos del navegador, cambia de navegador) **sin haber guardado el código**: su progreso queda inaccesible | La pantalla del código no se puede saltar sin confirmar; "Generar nuevo código" en el perfil; aviso en el panel para crear cuenta; aviso al cerrar sesión. Se acepta que se pierda: no hay forma segura de recuperarlo sin un dato que solo el usuario tenga |
| Invitados abandonados acumulan filas | Se acepta en esta fase. Una limpieza de invitados sin actividad (`last_seen_at` muy viejo) puede llegar con el despliegue |
| Adivinar un código de recuperación (≈ 6,5 millones de combinaciones) | Límite de 5 intentos cada 15 minutos por IP; el código solo da acceso a un invitado, que es progreso de estudio, no datos sensibles; crear una cuenta lo anula |
| Front y back en dominios distintos en producción (Vercel y Render): una cookie `SameSite=Lax` no viaja entre sitios distintos | Fase 6: servir la API bajo el mismo sitio (rewrite de Vercel a Render en `/api`) o un dominio propio con subdominios. Se anota en la visión general |
| El límite de intentos en memoria se reinicia con cada despliegue y no se comparte entre instancias; detrás de un proxy todas las IP son la del proxy | Suficiente con una instancia; en la fase 6 se configura `trust proxy` |
| Login en un navegador con un invitado activo deja a ese invitado fuera del navegador | Aviso previo con su nombre; el invitado no se borra y sigue accesible con su código |
| `DEFAULT_USER_ID` configurado en producción expondría ese usuario | Se documenta que no se configura fuera de local; `available` exige que siga siendo `guest` |
| Romper las ~281 e2e y las ~487 pruebas del front al exigir sesión | Resolvedor del usuario fijo por defecto en `createTestApp`; `/me` logueado por defecto en MSW |
| Migración registrada a medias aplicada por el back del usuario en modo watch (pasó en la fase 4) | Probar up/down en `fluento-db-test` con rollback y registrar solo la versión final |
| `words_created_by_fkey` con `SET NULL` deja palabras huérfanas al borrar un usuario | Migración `DeleteUserCascade` en el corte 15 y e2e de borrado completo |
| Fijación o robo de sesión | Token aleatorio de 32 bytes, solo su hash en la base, `httpOnly`, rotación al registrarse, cerrar sesión en todos los dispositivos |

---

## Desviaciones al implementar

La fase quedó hecha en back `56cb33e` y front `e5ce4aa`. Cambios respecto a esta spec (el detalle por corte está en los planes `2026-12-15-corte-14-invitados.md` y `2026-12-15-corte-15-cuentas.md`):

### Código de recuperación

- **Formato `palabra-palabra-palabra-NNNN`** (3 palabras y 4 dígitos, por ejemplo `luna-tigre-sol-4721`), no `palabra-palabra-NN`. Son 256³ × 10⁴ ≈ 1,7 × 10¹¹ combinaciones (unos 37 bits) frente a los ≈ 6,5 millones (unos 22 bits) del diseño. Lo pidió la revisión de seguridad: la recuperación **no apunta a un usuario** (cualquier invitado puede coincidir), así que el atacante no necesita adivinar un código concreto sino uno cualquiera, y 22 bits no bastaban aunque hubiera límite de intentos.
- El azar sale de un token propio, **`RECOVERY_RANDOM`** (`crypto.randomInt`), y no del `RANDOM` del estudio: el código es una credencial.
- El índice sobre `recovery_code_hash` es **único y parcial** (`users_recovery_code_hash_key`, `WHERE recovery_code_hash IS NOT NULL`).
- `POST /auth/recover` acepta hasta 100 caracteres (no 60).
- **Regenerar el código cierra las demás sesiones** del usuario (la actual sigue): quien entró con el código viejo deja de estar dentro.

### Modelo y migración

- **Una sola migración**, `1797010000000-Accounts`. El cambio de `words_created_by_fkey` a `ON DELETE CASCADE` va dentro de ella; no existe `1797020000000-DeleteUserCascade`.
- El `CHECK` se llama `users_registered_credentials_check` y solo exige que un registrado tenga correo y contraseña; las demás invariantes (invitado sin correo, registrado sin código) las cuida el servicio.

### Endurecimiento de seguridad

Lo agregó la revisión de seguridad hecha antes del commit:

- **Límite por IP con IPv6 agrupado por /64**: un atacante con un bloque IPv6 no tiene una IP nueva por intento.
- **El limitador no expulsa contadores vivos**: si llega al máximo de claves (50 000), rechaza las claves nuevas con 429 en lugar de borrar las existentes (que dejaría reiniciar el contador inundándolo).
- **Tope global de códigos fallidos**: 300 `POST /auth/recover` fallidos por hora, sumando todas las IP. Frena una búsqueda distribuida del espacio de códigos.
- **Límites por usuario**: `passwordCheck` (5 cada 15 minutos) en `PATCH /me/email`, `PATCH /me/password` y `DELETE /me`; `register` (5 por hora) por usuario y también por IP.
- **`POST /auth/default-user/claim`**: 10 por hora por IP.
- **`TRUST_PROXY_HOPS`** (entero de 0 a 10, opcional): saltos de proxy de confianza para `req.ip`. Solo un entero; `true` confiaría en cualquier `X-Forwarded-For`.
- **Producción**: con `NODE_ENV=production` están prohibidos `DEFAULT_USER_ID` y `AUTH_RATE_LIMIT_ENABLED=false` (la app no arranca). `NODE_ENV` se valida (`development`, `test` o `production`).
- **Tope absoluto de 180 días** para las sesiones de registrado, aunque se sigan usando (la de invitado sigue con 365 días deslizantes y sin tope).
- **El registro destruye todas las sesiones** del usuario (no solo la de la cookie) y crea una nueva de registrado.
- **El registro comprueba el correo antes de calcular el hash**, para no gastar argon2 en un correo ya tomado.
- La comprobación de `Origin` es un guard global (`OriginGuard`, antes del `SessionGuard`), no un middleware. El comportamiento es el de la spec.

### API

- **`POST /auth/login`** responde `AuthUserDto` (`{ user }`); no hay un `LoginResponseDto` aparte.
- **Códigos de estado**: `POST /auth/guest` 201; `POST /auth/recover` y `POST /auth/default-user/claim` 200; `POST /auth/logout` 204; `POST /auth/register` **201** `{ user, newAchievements }` (no 200); `PATCH /me/password` 204; `DELETE /me` 204; `POST /me/recovery-code` 201.
- **`POST /auth/logout` es pública e idempotente**: sin sesión también responde 204 (no 401).
- **`PATCH /me`**: el nombre va de 2 a 30 caracteres, como en la spec.
- **`@UserAgent()`**: un decorador de parámetro propio lee el `User-Agent`. Con `@Headers('user-agent')`, Swagger marcaba el header como obligatorio y `gen:api` lo exigía en los tipos del front.

### Front

- **Crear cuenta es una página**, `/account/create`, no un diálogo. `/login` va fuera del `AuthGate`.
- **`endSession`** borra todas las consultas salvo `['me']`, y deja `['me']` en `null` para que el `AuthGate` vuelva a la Bienvenida. No usa `queryClient.clear()`: conservar la consulta `['me']` es lo que avisa al `AuthGate` del cambio.
- **Cerrar sesión** está en la hoja "Más", en el pie del menú lateral expandido (≥1024 px) y en Ajustes. En la barra de íconos (640 a 1023 px) solo está en Ajustes.
- **El aviso para invitados** guarda en `localStorage` la fecha hasta la que queda oculto, con la clave `fluento.guestBanner.dismissedUntil` (no `fluento.guestNudgeDismissedAt`).
- **Textos** algo distintos, por ejemplo "Tu código de recuperación" (en lugar de "Guarda tu código") y "Ese código no es válido" (en lugar de "No encontramos ese código…").

### Pruebas

- Back: 757 unitarias y 418 e2e en 19 suites, con las nuevas `auth`, `auth-security`, `accounts` e `isolation`.
- Front: 579 pruebas en 64 suites.

### Pendientes conocidos

- `test/setup-e2e.ts`: una segunda llamada a `createTestApp` en el mismo archivo falla, porque la primera deja `DATABASE_URL` apuntando a la base de pruebas y la comprobación de seguridad la confunde con la de desarrollo. `test/isolation.e2e-spec.ts` lo esquiva con `anotherTestApp()`.
- El menú lateral no tiene desplazamiento: con 800 px de alto no se ve completo.
