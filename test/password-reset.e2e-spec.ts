import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { sha256Hex } from '../src/auth/token.js';
import { CLOCK } from '../src/common/clock/clock.js';
import { FakeClock } from '../src/common/clock/testing/fake-clock.js';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import { MAILER, type Mailer, type MailMessage } from '../src/mail/mailer.js';
import {
  createTestApp,
  sessionCookie,
  type TestAppOptions,
} from './setup-e2e.js';

const START = new Date('2026-12-16T15:00:00Z');
const MINUTE_MS = 60 * 1000;
const PASSWORD = 'clave-vieja-1';
const NEW_PASSWORD = 'clave-nueva-2';
const INVALID = {
  statusCode: 400,
  code: 'PASSWORD_RESET_TOKEN_INVALID',
  message: 'El enlace no es válido o ya caducó. Pide uno nuevo.',
};

/** Mailer falso: guarda los correos en vez de enviarlos. */
class FakeMailer implements Mailer {
  readonly sent: MailMessage[] = [];
  failing = false;

  send(message: MailMessage): Promise<void> {
    this.sent.push(message);
    return this.failing
      ? Promise.reject(new Error('Brevo respondió 500.'))
      : Promise.resolve();
  }

  clear(): void {
    this.sent.length = 0;
  }
}

/** Sufijo único por ejecución: los correos no chocan con otras suites. */
const RUN = Date.now().toString(36);

interface Harness {
  app: INestApplication<App>;
  dataSource: DataSource;
  mailer: FakeMailer;
  clock: FakeClock;
  userIds: string[];
  counter: number;
}

async function harness(
  rateLimits?: TestAppOptions['rateLimits'],
): Promise<Harness> {
  const mailer = new FakeMailer();
  const clock = new FakeClock(START);
  const app = await createTestApp({
    auth: 'real',
    rateLimits,
    configure: (builder) =>
      builder
        .overrideProvider(CLOCK)
        .useValue(clock)
        .overrideProvider(MAILER)
        .useValue(mailer),
  });
  return {
    app,
    dataSource: app.get(DataSource),
    mailer,
    clock,
    userIds: [],
    counter: 0,
  };
}

async function cleanup(h: Harness): Promise<void> {
  if (h.userIds.length > 0) {
    await h.dataSource.query('DELETE FROM users WHERE id = ANY($1)', [
      h.userIds,
    ]);
  }
  await h.app.close();
}

const http = (h: Harness) => request(h.app.getHttpServer());

const requestReset = (h: Harness, email: unknown) =>
  http(h).post('/api/v1/auth/password-reset/request').send({ email });

const confirmReset = (h: Harness, token: unknown, newPassword = NEW_PASSWORD) =>
  http(h)
    .post('/api/v1/auth/password-reset/confirm')
    .send({ token, newPassword });

const verifyReset = (h: Harness, token: unknown) =>
  http(h).post('/api/v1/auth/password-reset/verify').send({ token });

const login = (h: Harness, email: string, password: string) =>
  http(h).post('/api/v1/auth/login').send({ email, password });

const me = (h: Harness, cookie: string) =>
  http(h).get('/api/v1/me').set('Cookie', cookie);

/** Crea un invitado con sesión; devuelve su id y su cookie. */
async function guest(h: Harness): Promise<{ id: string; cookie: string }> {
  h.counter += 1;
  const name = `Olvido ${RUN}-${h.counter}`.slice(0, 30);
  const response = await http(h)
    .post('/api/v1/auth/guest')
    .send({ name })
    .expect(201);
  const [{ id }] = await h.dataSource.query<{ id: string }[]>(
    'SELECT id FROM users WHERE name = $1',
    [name],
  );
  h.userIds.push(id);
  return { id, cookie: sessionCookie(response) };
}

/** Un registrado con su cookie de sesión. */
async function registered(
  h: Harness,
): Promise<{ id: string; email: string; cookie: string }> {
  const account = await guest(h);
  const email = `olvido-${RUN}-${h.counter}@example.com`;
  const response = await http(h)
    .post('/api/v1/auth/register')
    .set('Cookie', account.cookie)
    .send({ email, password: PASSWORD })
    .expect(201);
  return { id: account.id, email, cookie: sessionCookie(response) };
}

/** El token del último correo capturado. */
function lastToken(h: Harness): string {
  const message = h.mailer.sent.at(-1);
  if (!message) throw new Error('No se envió ningún correo');
  const match = /\/restablecer-contrasena\?token=([A-Za-z0-9_-]+)/.exec(
    message.text,
  );
  if (!match) throw new Error('El correo no trae el enlace');
  return match[1];
}

describe('Restablecer la contraseña (e2e)', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await harness();
  });

  beforeEach(() => {
    h.clock.set(START);
    h.mailer.clear();
    h.mailer.failing = false;
  });

  afterAll(async () => {
    await cleanup(h);
  });

  describe('POST /auth/password-reset/request', () => {
    it('con una cuenta registrada: 202 sin cuerpo y manda el enlace', async () => {
      const account = await registered(h);

      const response = await requestReset(h, account.email).expect(202);

      expect(response.text).toBe('');
      expect(h.mailer.sent).toHaveLength(1);
      const [message] = h.mailer.sent;
      expect(message.to).toBe(account.email);
      expect(message.subject).toBe('Restablece tu contraseña de Fluento');
      const token = lastToken(h);
      const front = h.app.get<AppConfigType>(appConfig.KEY).corsOrigin;
      expect(message.text).toContain(
        `${front}/restablecer-contrasena?token=${token}`,
      );
      expect(message.html).toContain(
        `${front}/restablecer-contrasena?token=${token}`,
      );
      expect(message.text).toContain('30 minutos');

      // La base guarda solo el hash, con caducidad a los 30 minutos.
      const rows = await h.dataSource.query<
        { token_hash: string; expires_at: Date; used_at: Date | null }[]
      >(
        'SELECT token_hash, expires_at, used_at FROM password_reset_tokens WHERE user_id = $1',
        [account.id],
      );
      expect(rows).toEqual([
        {
          token_hash: sha256Hex(token),
          expires_at: new Date(START.getTime() + 30 * MINUTE_MS),
          used_at: null,
        },
      ]);
    });

    it('encuentra la cuenta sin distinguir mayúsculas', async () => {
      const account = await registered(h);

      await requestReset(h, `  ${account.email.toUpperCase()} `).expect(202);

      expect(h.mailer.sent.map((m) => m.to)).toEqual([account.email]);
    });

    it('con un correo sin cuenta: 202 igual y no manda nada', async () => {
      const response = await requestReset(h, `nadie-${RUN}@example.com`).expect(
        202,
      );

      expect(response.text).toBe('');
      expect(h.mailer.sent).toHaveLength(0);
    });

    it('un invitado (sin correo) no recibe nada', async () => {
      const visitor = await guest(h);

      await requestReset(h, `olvido-${RUN}-${h.counter}@example.com`).expect(
        202,
      );

      expect(h.mailer.sent).toHaveLength(0);
      const [{ count }] = await h.dataSource.query<{ count: number }[]>(
        'SELECT count(*)::int AS count FROM password_reset_tokens WHERE user_id = $1',
        [visitor.id],
      );
      expect(count).toBe(0);
    });

    it('si falla el correo responde 202 igual', async () => {
      const account = await registered(h);
      h.mailer.failing = true;

      await requestReset(h, account.email).expect(202);

      expect(h.mailer.sent).toHaveLength(1);
    });

    it('400 VALIDATION_ERROR con un correo inválido', async () => {
      const response = await requestReset(h, 'no-es-correo').expect(400);

      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('403 FORBIDDEN_ORIGIN desde otro origen', async () => {
      const response = await http(h)
        .post('/api/v1/auth/password-reset/request')
        .set('Origin', 'https://evil.example.com')
        .send({ email: 'ana@example.com' })
        .expect(403);

      expect(response.body).toMatchObject({ code: 'FORBIDDEN_ORIGIN' });
    });
  });

  describe('POST /auth/password-reset/verify', () => {
    it('un token válido → 204 sin cuerpo y no lo consume', async () => {
      const account = await registered(h);
      await requestReset(h, account.email).expect(202);
      const token = lastToken(h);

      const response = await verifyReset(h, token).expect(204);
      await verifyReset(h, token).expect(204);

      expect(response.text).toBe('');
      expect(response.headers['set-cookie']).toBeUndefined();
      const [row] = await h.dataSource.query<{ used_at: Date | null }[]>(
        'SELECT used_at FROM password_reset_tokens WHERE token_hash = $1',
        [sha256Hex(token)],
      );
      expect(row.used_at).toBeNull();
      // No cambió la contraseña ni cerró sesiones.
      await me(h, account.cookie).expect(200);
      await login(h, account.email, PASSWORD).expect(200);
      // Confirm sigue funcionando con el mismo token.
      await confirmReset(h, token).expect(204);
      await login(h, account.email, NEW_PASSWORD).expect(200);
    });

    it('un token ya usado → 400 PASSWORD_RESET_TOKEN_INVALID', async () => {
      const account = await registered(h);
      await requestReset(h, account.email).expect(202);
      const token = lastToken(h);
      await confirmReset(h, token).expect(204);

      const response = await verifyReset(h, token).expect(400);

      expect(response.body).toEqual(INVALID);
    });

    it('un token caducado (30 min) → 400', async () => {
      const account = await registered(h);
      await requestReset(h, account.email).expect(202);
      const token = lastToken(h);
      h.clock.set(new Date(START.getTime() + 29 * MINUTE_MS));
      await verifyReset(h, token).expect(204);
      h.clock.set(new Date(START.getTime() + 30 * MINUTE_MS));

      const response = await verifyReset(h, token).expect(400);

      expect(response.body).toEqual(INVALID);
    });

    it('un token inexistente → 400', async () => {
      const response = await verifyReset(
        h,
        'esto-no-es-un-token-de-verdad',
      ).expect(400);

      expect(response.body).toEqual(INVALID);
    });

    it.each([
      ['sin token', undefined],
      ['vacío', ''],
      ['no es texto', 12345],
      ['demasiado largo', 'a'.repeat(129)],
    ])(
      'token mal formado (%s) → 400 VALIDATION_ERROR',
      async (_case, token) => {
        const response = await verifyReset(h, token).expect(400);

        expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      },
    );

    it('403 FORBIDDEN_ORIGIN desde otro origen', async () => {
      const response = await http(h)
        .post('/api/v1/auth/password-reset/verify')
        .set('Origin', 'https://evil.example.com')
        .send({ token: 'x' })
        .expect(403);

      expect(response.body).toMatchObject({ code: 'FORBIDDEN_ORIGIN' });
    });
  });

  describe('POST /auth/password-reset/confirm', () => {
    it('cambia la contraseña, cierra todas las sesiones y no inicia sesión', async () => {
      const account = await registered(h);
      const other = sessionCookie(
        await login(h, account.email, PASSWORD).expect(200),
      );
      await requestReset(h, account.email).expect(202);
      const token = lastToken(h);

      const response = await confirmReset(h, token).expect(204);

      expect(response.headers['set-cookie']).toBeUndefined();
      await me(h, account.cookie).expect(401);
      await me(h, other).expect(401);
      await login(h, account.email, PASSWORD).expect(401);
      const fresh = await login(h, account.email, NEW_PASSWORD).expect(200);
      await me(h, sessionCookie(fresh)).expect(200);
      const [row] = await h.dataSource.query<{ used_at: Date | null }[]>(
        'SELECT used_at FROM password_reset_tokens WHERE token_hash = $1',
        [sha256Hex(token)],
      );
      expect(row.used_at).toEqual(START);
    });

    it('un token ya usado → 400 PASSWORD_RESET_TOKEN_INVALID', async () => {
      const account = await registered(h);
      await requestReset(h, account.email).expect(202);
      const token = lastToken(h);
      await confirmReset(h, token).expect(204);

      const response = await confirmReset(h, token, 'otra-clave-3').expect(400);

      expect(response.body).toEqual(INVALID);
      await login(h, account.email, NEW_PASSWORD).expect(200);
    });

    it('un token caducado (más de 30 min) → 400', async () => {
      const account = await registered(h);
      await requestReset(h, account.email).expect(202);
      const token = lastToken(h);
      h.clock.set(new Date(START.getTime() + 30 * MINUTE_MS));

      const response = await confirmReset(h, token).expect(400);

      expect(response.body).toEqual(INVALID);
      await login(h, account.email, PASSWORD).expect(200);
    });

    it('sigue sirviendo un minuto antes de caducar', async () => {
      const account = await registered(h);
      await requestReset(h, account.email).expect(202);
      h.clock.set(new Date(START.getTime() + 29 * MINUTE_MS));

      await confirmReset(h, lastToken(h)).expect(204);
    });

    it('un token inventado → 400', async () => {
      const response = await confirmReset(
        h,
        'esto-no-es-un-token-de-verdad',
      ).expect(400);

      expect(response.body).toEqual(INVALID);
    });

    it('pedir otro enlace anula el anterior', async () => {
      const account = await registered(h);
      await requestReset(h, account.email).expect(202);
      const first = lastToken(h);
      await requestReset(h, account.email).expect(202);
      const second = lastToken(h);
      expect(second).not.toBe(first);

      await expect(confirmReset(h, first).expect(400)).resolves.toMatchObject({
        body: INVALID,
      });
      await confirmReset(h, second).expect(204);
    });

    it('400 VALIDATION_ERROR si la contraseña nueva es corta', async () => {
      const account = await registered(h);
      await requestReset(h, account.email).expect(202);
      const token = lastToken(h);

      const response = await confirmReset(h, token, 'corta').expect(400);

      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      // El token sigue sirviendo.
      await confirmReset(h, token).expect(204);
    });

    it('borrar la cuenta borra sus enlaces', async () => {
      const account = await registered(h);
      await requestReset(h, account.email).expect(202);
      const token = lastToken(h);

      await http(h)
        .delete('/api/v1/me')
        .set('Cookie', account.cookie)
        .send({ password: PASSWORD })
        .expect(204);

      const rows = await h.dataSource.query<unknown[]>(
        'SELECT 1 FROM password_reset_tokens WHERE user_id = $1',
        [account.id],
      );
      expect(rows).toHaveLength(0);
      await confirmReset(h, token).expect(400);
    });
  });
});

describe('Límites de intentos de restablecer la contraseña (e2e)', () => {
  const window = 15 * 60 * 1000;
  let h: Harness;

  beforeAll(async () => {
    h = await harness({
      passwordResetRequest: { max: 3, windowMs: window },
      passwordResetEmail: { max: 2, windowMs: window },
      passwordResetConfirm: { max: 2, windowMs: window },
    });
  });

  afterAll(async () => {
    await cleanup(h);
  });

  const expect429 = (response: request.Response) => {
    expect(response.body).toMatchObject({
      statusCode: 429,
      code: 'TOO_MANY_ATTEMPTS',
    });
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
  };

  it('por correo: el mismo correo se agota antes que la IP', async () => {
    const email = `limite-${RUN}@example.com`;
    await requestReset(h, email).expect(202);
    await requestReset(h, email.toUpperCase()).expect(202);

    expect429(await requestReset(h, email).expect(429));
  });

  it('por IP: se agota aunque cambie el correo', async () => {
    // La IP ya gastó 3 intentos en la prueba anterior.
    expect429(await requestReset(h, `otro-${RUN}@example.com`).expect(429));
  });

  it('confirmar: por IP', async () => {
    await confirmReset(h, 'inventado-1').expect(400);
    await confirmReset(h, 'inventado-2').expect(400);

    expect429(await confirmReset(h, 'inventado-3').expect(429));
  });

  it('verificar: comparte la cubeta por IP con confirmar', async () => {
    // La IP ya gastó los 2 intentos de confirmar en la prueba anterior.
    expect429(await verifyReset(h, 'inventado-4').expect(429));
  });
});
