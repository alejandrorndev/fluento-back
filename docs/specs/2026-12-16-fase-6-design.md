# Fase 6: Despliegue

Fecha: 2026-12-16

**Estado: completada** (2026-12-15/16) y cerrada con la **v1.0.0** en los dos repos. Back `a7c9e90`, `ae5bd9c`, `425854b`, `24ac0f5`, `4211327`, `3940528` y `3ad8509`; front `a67c6e8`, `cdcde18`, `93773e1`, `ca7cb3a`, `06c136c`, `9ae9af8`, `2d2a305`, `9a191b4`, `ee27b7d`, `9bc085a` y `2b2a68c`. Lo que cambió respecto al plan está en "Desviaciones al implementar", y lo que pasó después de escribir este spec, en "Después del primer cierre", al final. Queda pendiente, ya sin bloquear la versión, comprobar con tráfico real la IP del cliente (`TRUST_PROXY_HOPS=2`).

Este spec se escribe al cerrar la fase y describe lo que quedó. El plan de partida, elegido el 2026-12-15, está en "Plan de despliegue (fase 6)" de la visión general. Decisiones de partida:
- Hosting **gratis y sin tarjeta**: front en **Vercel**, back en **Render Free** y base en **Neon Free**.
- La API se sirve bajo el **mismo sitio** que el front (proxy de `/api/*`), para que la cookie de sesión `SameSite=Lax` siga llegando al back.
- Restablecer la contraseña por correo (pendiente desde la fase 5) entra en esta fase, con **Brevo**.

## Objetivo

Que otras personas puedan usar Fluento desde internet, sin pagar nada y sin dejar una tarjeta, y que publicar un cambio sea seguro: nada llega a `main` (y por tanto a producción) sin pasar el CI.

| Pieza | Qué se construye |
|---|---|
| **Despliegue** | Front en Vercel con proxy a Render, back en Render con el blueprint `render.yaml`, base en Neon sembrada con `pnpm deploy:seed`, pantalla "Despertando el servidor…" |
| **Validaciones** | CI en GitHub Actions (job `ci`) en los dos repos, hook `pre-push`, ruleset `proteger-main` y validación de la configuración de producción |
| **Versionado** | release-please en los dos repos (versión inicial 0.6.0), versión visible en el health check y en Ajustes → Acerca de |
| **Correo** | Restablecer la contraseña por correo con Brevo |
| **Mantener despierto** | `GET /api/v1/ping` y un cron de cron-job.org |
| **Sonidos** (extra) | Sonidos de juego sintetizados con Web Audio, paquetes Zen y Clásico |

## Alcance

- Publicar el front, el back y la base en servicios gratuitos, con las variables y comandos documentados en los README.
- Que el back no arranque con una configuración de producción peligrosa o incompleta.
- CI obligatorio para fusionar en `main`; `main` es la rama que despliegan Render y Vercel.
- Versiones SemVer automáticas a partir de los commits convencionales.
- "¿Olvidaste tu contraseña?" para las cuentas registradas.

## Fuera de alcance

- **Dominio propio.** Se usan `*.vercel.app` y `*.onrender.com`. Sin dominio, el remitente del correo no puede autenticarse con SPF/DKIM y los correos pueden llegar a spam (ver "Riesgos").
- Varias instancias del back: los límites de intentos siguen en memoria.
- Entornos de preview con su propio back: las mutaciones desde una URL de preview de Vercel responden 403 `FORBIDDEN_ORIGIN`.
- Verificar el correo al registrarse, login con otros proveedores, 2FA.
- Monitoreo y alertas más allá del cron y los logs de Render.
- **Capa de IA**: fase 7.

---

## Arquitectura de despliegue

```text
Navegador ──► Vercel (fluento-front-app.vercel.app)
                 │  archivos estáticos de dist/
                 │  /api/*  ──rewrite externo──►  Render (fluento-back.onrender.com)
                 │                                   │  NestJS, node dist/main.js
                 │                                   └──► Neon (PostgreSQL, base fluentodb, SSL)
cron-job.org ──► Render /api/v1/ping (cada 10 min, no toca Neon)
Render ──► Brevo (API HTTPS) ──► correo del usuario
```

| Pieza | Servicio | URL / nombre | Despliega desde |
|---|---|---|---|
| Front | Vercel (Hobby) | https://fluento-front-app.vercel.app | `main` de `fluento-front` |
| API | Render Free (Node 24, Virginia) | https://fluento-back.onrender.com (Swagger en `/api/docs`) | `main` de `fluento-back` (blueprint `render.yaml`) |
| Base | Neon Free | base `fluentodb`, región `us-east` | migraciones y seed con `pnpm deploy:seed`; además, `DB_MIGRATIONS_RUN=true` al arrancar |
| Correo | Brevo (plan gratis) | API transaccional `POST /v3/smtp/email` | — |
| Pinger | cron-job.org | `GET /api/v1/ping` | — |

### El proxy de `/api/*`

La sesión es una cookie `httpOnly` con `SameSite=Lax` (fase 5). Si el front en `*.vercel.app` llamara directamente a `*.onrender.com` serían sitios distintos y el navegador no mandaría la cookie en los `fetch`. Por eso:

- En producción el front llama a rutas relativas (`/api/v1/...`): `src/shared/config/env.ts` usa `''` como base cuando `VITE_API_URL` está vacía.
- `vercel.json` reescribe `/api/:path*` hacia `https://fluento-back.onrender.com/api/:path*`. Es el **único** lugar con la URL de Render.
- El resto de rutas que no son archivos, `/api` ni `/assets/` caen en `/index.html` (SPA); `/assets/*` lleva caché de un año (`immutable`), y todas las respuestas, `X-Content-Type-Options: nosniff` y `Referrer-Policy: strict-origin-when-cross-origin`.
- Para el navegador todo es el mismo origen, así que el `Origin` que llega al back es el del front y debe coincidir con `CORS_ORIGIN`.

Una petición recorre navegador → edge de Vercel → balanceador de Render → app. Vercel reemplaza `X-Forwarded-For` por la IP del cliente y el balanceador de Render agrega la de Vercel: por eso `TRUST_PROXY_HOPS=2`. Falta comprobarlo con tráfico real (ver "Pendientes").

### Arranque en frío

Render Free duerme el servicio tras 15 minutos sin tráfico y la primera petición tarda alrededor de un minuto. El front lo cubre con `ServerWakingScreen` ("Despertando el servidor…", "La primera visita del día tarda hasta un minuto. ¡Ya casi!"), que `AuthGate` muestra mientras `GET /me` tarda o se reintenta; con `prefers-reduced-motion` los puntos quedan quietos. Para que casi nunca se vea, un cron lo mantiene despierto (ver "Mantener despierto el back").

## Variables por servicio

Sin valores secretos: los secretos viven solo en el panel de cada servicio y en archivos ignorados por git (`.env`, `.env.neon`).

### Render (back)

Definidas en `render.yaml`; las marcadas `sync: false` las pide Render al crear el servicio.

| Variable | Valor | Por qué |
|---|---|---|
| `NODE_VERSION` | `24` | Node del build y del runtime |
| `NODE_ENV` | `production` | Cookie `Secure`; activa la validación de producción |
| `NODE_OPTIONS` | `--max-old-space-size=400` | El plan Free tiene 512 MB: el recolector actúa antes de que Render mate el proceso |
| `DB_MIGRATIONS_RUN` | `true` | Aplica al arrancar las migraciones que `deploy:seed` no haya aplicado |
| `TRUST_PROXY_HOPS` | `2` | Vercel + balanceador de Render |
| `DATABASE_URL` | secreta (`sync: false`) | Conexión **directa** de Neon (sin `-pooler`) con `sslmode=verify-full` |
| `CORS_ORIGIN` | `sync: false` | `https://fluento-front-app.vercel.app`, exacta y sin barra final |
| `MAIL_PROVIDER` | `brevo` | Obligatorio en producción |
| `BREVO_API_KEY` | secreta (`sync: false`) | API key de Brevo |
| `MAIL_FROM_EMAIL` | `sync: false` | Remitente verificado en Brevo |
| `MAIL_FROM_NAME` | (defecto `Fluento`) | Opcional |
| `PORT`, `RENDER_GIT_COMMIT` | (las pone Render) | `RENDER_GIT_COMMIT` alimenta el `commit` del health check |

Sin `DEFAULT_USER_ID`: con `NODE_ENV=production` la app no arranca si la tiene.

Comandos: build `corepack enable && COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NODE_ENV=development pnpm install --frozen-lockfile && pnpm build` (`NODE_ENV=development` en la instalación porque Render aplica `production` también al build y pnpm omitiría las devDependencies, entre ellas `@nestjs/cli`); start `node dist/main.js` (`pnpm start` es lo mismo); health check `/api/v1/health`.

### Vercel (front)

**Ninguna variable.** `vercel.json` fija framework Vite, salida `dist` y `buildCommand: "VITE_API_URL= pnpm build"`: vacía la variable a propósito para que ningún `.env` ni valor heredado hornee una URL absoluta en el bundle. `VERCEL_GIT_COMMIT_SHA` (la pone Vercel) alimenta el commit de "Acerca de".

### Neon

Base `fluentodb`. Se usa la cadena de conexión directa (no la del pooler) con `sslmode=verify-full`, guardada en `.env.neon` (ignorado por git). `pnpm deploy:seed [archivo]` compila, aplica las migraciones pendientes y corre el seed usando **solo** las variables de ese archivo (no carga `.env` y descarta las de la app que vengan del shell), muestra el destino sin credenciales y se niega si falta `DATABASE_URL` o si hay `DEFAULT_USER_ID`. Es idempotente.

## Validación de la configuración de producción

`src/common/config/env.validation.ts` (Joi). Con `NODE_ENV=production` la app no arranca si algo falla, y reporta todos los problemas juntos sin mostrar el valor de `DATABASE_URL`:

- `CORS_ORIGIN`: solo el origen `https://` del front, sin ruta, query ni barra final; se rechazan `*` y `http://`.
- `TRUST_PROXY_HOPS`: obligatoria (un entero; nunca `true`).
- `DATABASE_URL`: debe llevar `sslmode=require`, `verify-ca` o `verify-full`, salvo con host `localhost` o `127.0.0.1` (el Postgres del CI).
- `MAIL_PROVIDER=brevo` con `BREVO_API_KEY` y un `MAIL_FROM_EMAIL` válido; `log` está prohibido.
- Siguen prohibidos `DEFAULT_USER_ID` y `AUTH_RATE_LIMIT_ENABLED=false` (fase 5).

## CI/CD

### Flujo

1. El trabajo se hace en `develop`. El hook `.githooks/pre-push` (lo activa `pnpm install` con `core.hooksPath`) corre lint y pruebas unitarias antes de cada push (el back también compila; el front también revisa el formato). `--no-verify` queda para emergencias: el CI revisa igual.
2. Cada push y PR a `develop` o `main` corre el job `ci` (GitHub Actions; una ejecución nueva del mismo ref cancela la anterior).
3. A `main` solo se llega por PR. El ruleset **`proteger-main`** de cada repo exige PR y el check `ci` en verde.
4. Render y Vercel despliegan `main` al recibir el merge. En Render, con **Auto-Deploy "After CI Checks Pass"**: el servicio está conectado al repo por la Render GitHub App y solo despliega cuando el CI del commit de `main` pasa (ver "Después del primer cierre").
5. release-please abre el PR de release; al fusionarlo, crea el tag y la Release y sincroniza `develop` (ver "Versionado").

### Job `ci` del back (`.github/workflows/ci.yml`)

Con un PostgreSQL 16 efímero:

1. `pnpm install --frozen-lockfile` (Node 24, pnpm de `packageManager`).
2. `pnpm lint`, `pnpm build`, `pnpm test` (unitarias).
3. **Esquema sin migraciones pendientes**: aplica todas las migraciones a una base vacía y corre `scripts/migration-check.mjs` (equivale a `typeorm migration:generate --check`). **No ignora ninguna diferencia**: las cuatro "diferencias conocidas" se eliminaron alineando las entidades con el esquema real sin migrar nada (índices parciales con `@Index(..., { where })`, índices por expresión con `@Index(nombre, { synchronize: false })`, el `CHECK` de credenciales con `@Check` y el default jsonb de `story_runs.options` como objeto).
4. e2e contra su propia base (variables definidas en el workflow).
5. **Arranque como en Render**: `pnpm start` con `NODE_ENV=production` y las variables de `render.yaml` (valores ficticios para el correo) contra una base vacía; falla si `/api/v1/health` no responde en 60 s y muestra el log.

### Job `ci` del front

1. `pnpm install --frozen-lockfile` (Node de `.nvmrc`).
2. `pnpm lint`, `pnpm format:check`, `pnpm test`.
3. Build igual que Vercel: `VITE_API_URL= pnpm build`.
4. `pnpm check:deploy` (`scripts/check-deploy.mjs`): `vercel.json` válido, rewrite de `/api/:path*` a Render, fallback SPA, `buildCommand` que vacía `VITE_API_URL` y ningún archivo de `dist/` con `localhost` ni `127.0.0.1` (salvo el literal `"http://localhost"` sin puerto que react-router usa internamente).

## Versionado

- Cada repo versiona por separado con **release-please** (`googleapis/release-please-action`, `release-type: node`, rama `main`). Versión inicial **0.6.0** en los dos (la fase en curso); solo cuentan los commits posteriores al `bootstrap-sha` (back `24ac0f5`, front `ca7cb3a`).
- Tags `vX.Y.Z`. `CHANGELOG.md` en español: `feat` → Funcionalidades, `fix` → Correcciones, `perf` → Rendimiento, `revert` → Reversiones; el resto de tipos no aparece.
- Mientras sea 0.x: un `feat` sube la menor, un `fix` el parche y un cambio incompatible (`feat!`) también sube la menor (`bump-minor-pre-major`), para no saltar a 1.0.0 sin querer.
- Workflow `.github/workflows/release-please.yml` en cada push a `main`:
  - job `release-please` con el secret **`RELEASE_PLEASE_TOKEN`**, un PAT fine-grained con lectura y escritura en *Contents* y *Pull requests*. Los PR creados con `GITHUB_TOKEN` no disparan el CI y el ruleset exige `ci`; sin el secret el job falla con un error claro en lugar de caer a `GITHUB_TOKEN`;
  - job `sync-develop`, solo si se creó una release: fusiona `main` en `develop` ("chore: sincroniza main en develop tras la release vX.Y.Z"). Con conflicto, falla y el merge se hace a mano.
- Con squash merge, el título del PR es el commit que ve release-please: debe ser convencional.
- Dónde se ve: `GET /api/v1/health` devuelve `version` (de `package.json`, leída una vez) y `commit` (7 caracteres de `RENDER_GIT_COMMIT`, `null` en local y CI), también con la base caída; Swagger muestra la versión; en el front, **Ajustes → Acerca de** muestra "App" (`__APP_VERSION__` y `__APP_COMMIT__`, inyectadas por Vite desde `package.json` y `VERCEL_GIT_COMMIT_SHA`) y "Servidor" (del health; "Consultando…" o "No disponible").
- Versiones publicadas durante la fase: back **0.7.0**, **0.8.0** y **0.9.0**; front **0.7.0** y **0.8.0** (la 0.9.0 del front quedó en su PR de release).
- **1.0.0**: cierra la fase 6 en los dos repos. Como `bump-minor-pre-major` no deja saltar sola a la 1.0, se fuerza con un commit que lleve el pie `Release-As: 1.0.0`, en cada repo. Desde la 1.0.0, un cambio incompatible sube la mayor.

## Restablecer la contraseña por correo

### Back

- Tabla `password_reset_tokens` (migración `1797030000000-PasswordResetTokens`): `user_id` con `ON DELETE CASCADE`, `token_hash` único (SHA-256 en hex), `expires_at`, `used_at`, `created_at`. La entidad `User` no cambia.
- `POST /api/v1/auth/password-reset/request` `{ email }` → **siempre 202** sin cuerpo: no revela si el correo existe. Si hay una cuenta registrada con ese correo (sin distinguir mayúsculas), anula sus tokens abiertos, crea uno nuevo (32 bytes aleatorios en base64url; solo se guarda el hash) que caduca en **30 minutos** y envía el correo "Restablece tu contraseña de Fluento" con el enlace `${CORS_ORIGIN}/restablecer-contrasena?token=…`. Invitados y correos desconocidos: nada. El envío va en segundo plano; si el proveedor falla, se registra en el log sin el token ni la clave y la respuesta sigue siendo 202.
- `POST /api/v1/auth/password-reset/confirm` `{ token, newPassword }` → **204**: guarda la contraseña (argon2id, misma validación que el registro), marca el token usado (**un solo uso**) y **cierra todas las sesiones**. No inicia sesión. Token inexistente, usado o caducado → 400 `PASSWORD_RESET_TOKEN_INVALID` ("El enlace no es válido o ya caducó. Pide uno nuevo.").
- `POST /api/v1/auth/password-reset/verify` `{ token }` → **204** si el enlace sirve (el token existe, no se usó y no caducó); si no, 400 `PASSWORD_RESET_TOKEN_INVALID`. **No consume el token** ni escribe nada: solo deja que el front sepa, al abrir el enlace, si vale la pena mostrar el formulario.
- Límites (429 `TOO_MANY_ATTEMPTS`): pedir, 5 cada 15 minutos por IP y 3 por hora por correo (exista o no); confirmar y comprobar (`verify`) **comparten la misma cubeta** por IP, 10 cada 15 minutos, para que `verify` no dé intentos extra a quien quiera adivinar tokens.
- `MailModule` con la interfaz `Mailer`:
  - `BrevoMailer`: API HTTPS de Brevo con timeout de 10 s; error si no es 2xx, sin registrar la clave ni el cuerpo.
  - `LogMailer`: escribe en el log el destinatario y el enlace; es el defecto en desarrollo y pruebas, y está prohibido en producción.
- Brevo: remitente verificado, API key en Render, **IPs autorizadas desactivadas** (Render Free no tiene IP de salida fija; con el bloqueo, Brevo responde 401).

### Front

- En `/login`, "¿Olvidaste tu contraseña?" → `/recuperar-contrasena`: pide el correo y siempre responde "Si hay una cuenta con ese correo, te enviamos un enlace… Caduca en 30 minutos. **Revisa también tu carpeta de spam.**", y recuerda que también se puede entrar con el código de recuperación.
- `/restablecer-contrasena?token=…`: lee el token y lo quita de la URL (`history.replaceState`) y lo comprueba con `verify` antes de mostrar nada: "Comprobando el enlace…". Si sirve, pide la contraseña nueva con el indicador de fuerza y, al terminar, manda al login. Si ya se usó o caducó, muestra directamente el aviso con **"Pedir otro enlace"**, sin formulario. Un 429 o un error de red muestran el error con **"Reintentar"**.
- Las dos rutas son públicas, como `/login`.

## Mantener despierto el back

- `GET /api/v1/ping`: público, sin sesión, sin base de datos y sin límite de intentos; `200 { "pong": true }` con `Cache-Control: no-store`.
- cron-job.org lo llama con `*/10 0-1,6-23 * * *` en America/Bogota: cada 10 minutos de 06:00 a 02:00. De 02:00 a 06:00 Render puede dormirse.
- No usa `/health` porque su `SELECT 1` despertaría a Neon y gastaría sus horas de cómputo; `/ping` solo mantiene vivo a Render.
- Presupuesto: Render Free da **750 horas al mes** por cuenta; con esta ventana el servicio queda despierto unas **600–620 horas al mes**, con margen.
- **Revisión el 2027-01-16**: mirar las horas consumidas en Render y Neon, y si el arranque en frío de la mañana molesta; según eso, ajustar la ventana del cron.

## Sonidos (extra)

Fuera del plan original, a pedido del usuario. Solo front, sin dependencias ni archivos de audio.

- `src/shared/sound/`: síntesis con la **Web Audio API** (ADSR, FM, filtro con envolvente, chorus, shimmer, transitorio de ruido, reverberación con impulso generado por paquete, compresor maestro). Un solo `AudioContext` perezoso; sin `AudioContext` (Jest, navegadores viejos) es un no-op.
- Ocho sonidos: acierto (sube de tono con el combo, tope 8), fallo, final, perfecto, logro, nivel, vida perdida y game over. Suenan cuando el usuario ve el resultado; logro y nivel salen de `useProgressUpdate` y esperan a que termine el sonido en curso.
- Paquetes **Zen** (por defecto) y **Clásico**. En Ajustes → Sonidos: interruptor, volumen, paquete y "Probar". Preferencias en `localStorage` (`fluento.sound`); un paquete desconocido vuelve a Zen.
- Silencio mientras escucha el micrófono o habla la voz sintética (`suppressSounds()`), y anti-spam de 80 ms.
- **Laboratorio `/dev/sonidos`**, solo en desarrollo (`import.meta.env.DEV` y `lazy()`): editar cada sonido, guardarlo como ajuste local (`fluento.sound.lab`) y copiarlo como JSON para hacerlo oficial. No entra al build de producción.

## Decisiones y alternativas descartadas

| Decisión | Alternativa descartada | Por qué |
|---|---|---|
| Vercel para el front | Netlify | Los dos cumplían (gratis, sin tarjeta, rewrites externos); todo el despliegue del front cabe en `vercel.json` (rewrites, headers, `buildCommand`) |
| Proxy `/api/*` en Vercel | Llamar a Render directamente con CORS | La cookie `SameSite=Lax` no viajaría entre sitios distintos; `SameSite=None` abriría la puerta a CSRF |
| Neon Free | Postgres gratis de Render | El de Render vence a los 30 días |
| Conexión directa de Neon con `verify-full` | Pooler (`-pooler`) | Hay una sola instancia del back, con su propio pool de TypeORM; la conexión directa sirve igual para la app, las migraciones y el seed |
| Brevo por API HTTPS | Resend; SMTP | Render Free bloquea los puertos SMTP salientes; Brevo deja verificar un remitente sin dominio propio |
| `node dist/main.js` en Render | `nest start` | `nest start` compila al arrancar y se quedaba sin memoria en 512 MB |
| `/ping` + cron-job.org | UptimeRobot; pingear `/health` | cron-job.org permite fijar la ventana horaria; `/health` despertaría a Neon |
| release-please con PAT | `GITHUB_TOKEN`; versionar a mano | Con `GITHUB_TOKEN` el PR de release no dispara el CI y el ruleset lo bloquearía |
| Versión inicial 0.6.0 | 0.1.0 o 1.0.0 | Refleja la fase en curso; la 1.0.0 queda para el cierre |
| Sonidos sintetizados | Archivos de audio | Sin peso extra ni licencias; se ajustan con código y en el laboratorio |

## Riesgos

- **Correo en spam.** Sin dominio propio, Brevo envía con un remitente verificado pero sin SPF/DKIM propios, y Gmail u Outlook pueden mandarlo a spam. La app lo avisa ("Revisa también tu carpeta de spam") y el código de recuperación sigue como otra vía. Se resuelve con un dominio propio.
- **Arranque en frío** fuera de la ventana del cron (02:00–06:00) o si cron-job.org falla: lo cubre "Despertando el servidor…".
- **Horas del plan Free** de Render (750 al mes) y de cómputo de Neon: se revisan el 2027-01-16.
- **IP del cliente** (sin comprobar aún con tráfico real): si `TRUST_PROXY_HOPS=2` no fuera correcto, los límites por IP usarían la IP de Vercel y todos compartirían el mismo contador.
- **Memoria**: 512 MB en Render; `--max-old-space-size=400` deja margen, pero un pico podría reiniciar el proceso.

## Desviaciones al implementar

- Front en **Vercel** y correo con **Brevo** (el plan dejaba abierto Vercel o Netlify, y Resend o Brevo).
- `pnpm start` pasó de `nest start` a `node dist/main.js` (`start:prod` es el mismo), y se agregó `NODE_OPTIONS=--max-old-space-size=400`.
- `vercel.json` vacía `VITE_API_URL` en el `buildCommand` y el CI lo comprueba con `check:deploy`: el primer bundle traía `http://localhost:3000` horneado.
- `/api/v1/ping` y el cron no estaban en el plan (el pinger era opcional); se agregaron para que el arranque en frío casi no se vea.
- `migration-check` dejó de ignorar diferencias (antes tenía cuatro "conocidas").
- Versionado con release-please y la versión visible no estaban en el plan.
- Sonidos de juego: extra pedido durante la fase.
- `POST /auth/password-reset/verify` no estaba en el plan: salió al probar el enlace en producción.
- La **1.0.0** se publicó sin esperar a la comprobación de la IP real, que queda como pendiente.

## Después del primer cierre

Lo que pasó después de escribir este spec, ya con la app en producción.

- **Comprobar el enlace al abrirlo** (back `3ad8509`, front `2b2a68c`). Antes, `/restablecer-contrasena` mostraba el formulario aunque el enlace ya se hubiera usado o caducado, y el aviso solo salía al enviarlo. El back ya era de un solo uso: el problema era de la pantalla. Se agregó `POST /api/v1/auth/password-reset/verify` y la pantalla lo llama al abrir (ver "Restablecer la contraseña por correo").
- **Pruebas frágiles al publicar una versión** (front `9a191b4`, `ee27b7d`, `9bc085a`):
  - `AboutSection.test` tenía `'v0.6.0'` escrito a mano y rompía el PR de release; ahora usa `__APP_VERSION__`;
  - la prueba de "Despertando el servidor…" de `AuthGate.test` era inestable en el CI: ahora espera hasta 5 s reales (500 × 10 ms) sin mover el reloj falso, porque con relojes falsos `Date.now` también es falso;
  - Prettier ignora el `CHANGELOG.md` que genera release-please.
- **Render no desplegaba solo.** El servicio se había creado con la URL pública del repo, así que Render no recibía los push. Se conectó la cuenta de GitHub (Render GitHub App) y se activó Auto-Deploy **"After CI Checks Pass"** sobre `main`.
- **Un PR develop → main se fusionó incompleto.** En el front, el PR #16 se fusionó cuando su head era el commit de `sync-develop` (que empujó a `develop` a la vez), antes de que llegara `2b2a68c`; la release 0.8.0 salió sin ese cambio y hubo que abrir el PR #18. Antes de fusionar hay que comprobar el head del PR.
- **Orden entre repos.** Cuando el front usa un endpoint nuevo, se publica primero el back: el front 0.9.0 llama a `verify`, que llegó con el back 0.9.0. Si el front sale antes, la pantalla falla contra un back que aún no tiene la ruta.
- **Versión 1.0.0** en los dos repos con `Release-As: 1.0.0`: cierra la fase.

## Pendientes

- Comprobar en producción que el back ve la IP real del cliente con `TRUST_PROXY_HOPS=2`. Prueba: 6 peticiones de "recuperar contraseña" seguidas desde el PC deben dar 429, y desde el móvil con datos (otra IP) debe seguir funcionando. Si el móvil también recibe 429, todos comparten la IP de Vercel.
- **Rotar la clave de Brevo de producción**: una clave se compartió en un chat. Usar claves distintas para local y para Render.
- Revisión del 2027-01-16: horas de Render y Neon, arranque en frío y ventana del cron.
- Dominio propio, para la entrega del correo (y URLs más cortas).
- Siguiente fase: **7, Capa de IA**.
