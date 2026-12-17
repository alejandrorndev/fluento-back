import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { Response } from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { CLOCK } from '../src/common/clock/clock.js';
import { FakeClock } from '../src/common/clock/testing/fake-clock.js';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import { runSeed } from '../src/seed/run-seed.js';
import { createTestApp, sessionCookie } from './setup-e2e.js';

const CONTENT = join(import.meta.dirname, 'fixtures', 'content');
/** 2026-12-10 10:00 en Bogotá (UTC-5). */
const START = new Date('2026-12-10T15:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const GUEST_DAYS = 365;
const COOKIE = 'fluento_session';
/** `palabra-palabra-palabra-NNNN`. */
const CODE = /^[a-z]+-[a-z]+-[a-z]+-\d{4}$/;
/** Un código bien formado que ningún usuario tiene (sus palabras no están en la lista). */
const fakeCode = (n: number) => `zzzz-yyyy-xxxx-${String(n).padStart(4, '0')}`;
const FOREIGN_ORIGIN = 'http://evil.example';
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

/** Rutas que responden sin sesión (método y ruta de Swagger). */
const PUBLIC_ROUTES = [
  'GET /api/v1/health',
  'POST /api/v1/auth/guest',
  'POST /api/v1/auth/recover',
  'POST /api/v1/auth/login',
  'GET /api/v1/auth/default-user',
  'POST /api/v1/auth/default-user/claim',
  'POST /api/v1/auth/logout',
  'GET /api/v1/ping',
  'POST /api/v1/auth/password-reset/request',
  'POST /api/v1/auth/password-reset/confirm',
  'POST /api/v1/auth/password-reset/verify',
].sort();

interface MeBody {
  name: string;
  cefrLevel: string;
  levelChosen: boolean;
  levelSource: 'default' | 'manual' | 'placement' | null;
  levelChosenAt: string | null;
  kind: 'guest' | 'registered';
  email: string | null;
  hasRecoveryCode: boolean;
}

interface SessionRow {
  user_id: string;
  token_hash: string;
  expires_at: Date;
}

/** Los `Set-Cookie` de una respuesta. */
function setCookies(response: Response): string[] {
  const header = response.headers['set-cookie'] as
    string[] | string | undefined;
  if (header === undefined) return [];
  return Array.isArray(header) ? header : [header];
}

/** El `Set-Cookie` de la sesión, o `undefined`. */
function sessionSetCookie(response: Response): string | undefined {
  return setCookies(response).find((c) => c.startsWith(`${COOKIE}=`));
}

/** Atributos de un `Set-Cookie`, con la clave en minúsculas. */
function cookieAttributes(header: string): Map<string, string> {
  const [, ...parts] = header.split(';');
  return new Map(
    parts.map((part) => {
      const [key, ...value] = part.trim().split('=');
      return [key.toLowerCase(), value.join('=')];
    }),
  );
}

/** El token en claro de `fluento_session=<token>`. */
const tokenOf = (cookie: string): string =>
  decodeURIComponent(cookie.slice(COOKIE.length + 1));

const sha256 = (value: string) => ({
  hex: createHash('sha256').update(value).digest('hex'),
  base64url: createHash('sha256').update(value).digest('base64url'),
});

/** Reemplaza los parámetros de una ruta de Swagger por valores válidos. */
const fillPath = (path: string): string =>
  path.replace(/\{(\w+)\}/g, (_, name: string) =>
    name === 'slug' ? 'some-slug' : MISSING_ID,
  );

/**
 * Una segunda app en el mismo archivo. `createTestApp` deja `DATABASE_URL`
 * apuntando a la base de pruebas y la segunda llamada lo tomaría por la base
 * de desarrollo: se borra para que vuelva a leerse del `.env`.
 */
function anotherTestApp(
  options: Parameters<typeof createTestApp>[0],
): ReturnType<typeof createTestApp> {
  delete process.env.DATABASE_URL;
  return createTestApp(options);
}

/** 429 TOO_MANY_ATTEMPTS con `Retry-After` en segundos; devuelve ese valor. */
function expectLimited(response: Response): number {
  expect(response.status).toBe(429);
  expect(response.body).toMatchObject({
    statusCode: 429,
    code: 'TOO_MANY_ATTEMPTS',
  });
  const retryAfter = Number(response.headers['retry-after']);
  expect(Number.isInteger(retryAfter)).toBe(true);
  expect(retryAfter).toBeGreaterThan(0);
  return retryAfter;
}

describe('Autenticación (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let config: AppConfigType;
  let defaultUserId: string;
  const clock = new FakeClock(START);

  const http = () => request(app.getHttpServer());
  const createGuest = (name: unknown = 'Ana') =>
    http().post('/api/v1/auth/guest').send({ name });
  const guest = async (name = 'Ana') => {
    const response = await createGuest(name).expect(201);
    const body = response.body as { user: MeBody; recoveryCode: string };
    return { response, cookie: sessionCookie(response), ...body };
  };
  const me = (cookie?: string) => {
    const req = http().get('/api/v1/me');
    return cookie ? req.set('Cookie', cookie) : req;
  };
  const recover = (code: unknown) =>
    http().post('/api/v1/auth/recover').send({ code });
  const sessions = () =>
    dataSource.query<SessionRow[]>(
      'SELECT user_id, token_hash, expires_at FROM sessions ORDER BY created_at',
    );
  const userIdByName = async (name: string): Promise<string> => {
    const [row] = await dataSource.query<{ id: string }[]>(
      'SELECT id FROM users WHERE name = $1',
      [name],
    );
    return row.id;
  };
  const userCount = async () => {
    const [{ n }] = await dataSource.query<{ n: number }[]>(
      'SELECT count(*)::int AS n FROM users',
    );
    return n;
  };
  const markRegistered = (userId: string) =>
    dataSource.query(
      `UPDATE users SET kind = 'registered', email = 'ana@example.com',
         password_hash = 'x', recovery_code_hash = NULL, registered_at = now()
       WHERE id = $1`,
      [userId],
    );

  beforeAll(async () => {
    app = await createTestApp({
      auth: 'real',
      configure: (builder) => builder.overrideProvider(CLOCK).useValue(clock),
    });
    dataSource = app.get(DataSource);
    config = app.get<AppConfigType>(appConfig.KEY);
    defaultUserId = config.defaultUserId;
    await dataSource.query('TRUNCATE words, topics, users CASCADE');
    await runSeed(dataSource, { contentDir: CONTENT, defaultUserId });
  });

  beforeEach(async () => {
    clock.set(START);
    await dataSource.query('TRUNCATE sessions');
    await dataSource.query('DELETE FROM users WHERE id <> $1', [defaultUserId]);
    await dataSource.query(
      `UPDATE users SET kind = 'guest', email = NULL, password_hash = NULL,
         registered_at = NULL
       WHERE id = $1`,
      [defaultUserId],
    );
  });

  afterAll(async () => {
    await dataSource.query('TRUNCATE sessions');
    await dataSource.query('DELETE FROM users WHERE id <> $1', [defaultUserId]);
    await app.close();
  });

  describe('sin cookie', () => {
    type Operations = Record<string, Record<string, unknown>>;
    let operations: [string, string][];

    beforeAll(async () => {
      const document = (await http().get('/api/docs-json').expect(200))
        .body as { paths: Operations };
      operations = Object.entries(document.paths).flatMap(([path, methods]) =>
        Object.keys(methods).map((method): [string, string] => [
          method.toUpperCase(),
          path,
        ]),
      );
    });

    it('toda ruta no pública responde 401 UNAUTHENTICATED; las públicas, no', async () => {
      expect(operations.length).toBeGreaterThan(40);
      const open: string[] = [];
      for (const [method, path] of operations) {
        const url = fillPath(path);
        const req = http()[method.toLowerCase() as 'get'](url);
        const response = await req;
        if (response.status === 401) {
          expect(response.body).toMatchObject({
            statusCode: 401,
            code: 'UNAUTHENTICATED',
          });
        } else {
          open.push(`${method} ${path}`);
        }
      }
      expect(open.sort()).toEqual(PUBLIC_ROUTES);
    });

    it('una cookie inválida también es 401, sin importar el cuerpo', async () => {
      for (const send of [
        () => me(`${COOKIE}=no-existe`),
        () => http().post('/api/v1/study-sessions').send({ mode: 'nada' }),
        () =>
          http()
            .patch('/api/v1/me')
            .set('Cookie', `${COOKIE}=no-existe`)
            .send({ cefrLevel: 'A1' }),
        () => http().delete(`/api/v1/my-words/${MISSING_ID}`),
        () => http().post('/api/v1/me/recovery-code'),
      ]) {
        const response = await send().expect(401);
        expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
      }
    });

    it('las rutas públicas funcionan sin cookie', async () => {
      await http().get('/api/v1/health').expect(200);
      await http().get('/api/docs-json').expect(200);
      await http().get('/api/docs').expect(200);
      await http().get('/api/v1/auth/default-user').expect(200);
      await http().post('/api/v1/auth/logout').expect(204);
      await guest();
      await recover(fakeCode(47)).expect(401);
    });
  });

  describe('POST /auth/guest', () => {
    it.each([
      ['vacío', ''],
      ['solo espacios', '    '],
      ['de un carácter tras recortar', '  a  '],
      ['de 31 caracteres', 'a'.repeat(31)],
      ['un número', 42],
      ['null', null],
    ])('rechaza un nombre %s con 400 VALIDATION_ERROR', async (_, name) => {
      const before = await userCount();
      const response = await createGuest(name).expect(400);

      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      expect(sessionSetCookie(response)).toBeUndefined();
      await expect(userCount()).resolves.toBe(before);
    });

    it('rechaza un cuerpo sin nombre o con propiedades de más', async () => {
      await http().post('/api/v1/auth/guest').send({}).expect(400);
      await http()
        .post('/api/v1/auth/guest')
        .send({ name: 'Ana', kind: 'registered' })
        .expect(400);
    });

    it.each([
      ['  Ana  ', 'Ana'],
      ['Al', 'Al'],
      ['b'.repeat(30), 'b'.repeat(30)],
      ['  ' + 'c'.repeat(30) + '  ', 'c'.repeat(30)],
    ])('acepta %j y guarda %j', async (name, saved) => {
      const { user } = await guest(name);

      expect(user.name).toBe(saved);
      await expect(userIdByName(saved)).resolves.toEqual(expect.any(String));
    });

    it('crea el invitado, pone la cookie segura y nunca manda el token en el cuerpo', async () => {
      const { response, cookie, user, recoveryCode } = await guest('Ana');

      expect(Object.keys(response.body as object).sort()).toEqual([
        'recoveryCode',
        'user',
      ]);
      expect(user).toEqual({
        name: 'Ana',
        cefrLevel: 'A1',
        levelChosen: false,
        levelSource: 'default',
        levelChosenAt: null,
        kind: 'guest',
        email: null,
        hasRecoveryCode: true,
      });
      expect(recoveryCode).toMatch(CODE);

      const header = sessionSetCookie(response)!;
      const attributes = cookieAttributes(header);
      expect(attributes.has('httponly')).toBe(true);
      expect(attributes.get('samesite')?.toLowerCase()).toBe('lax');
      expect(attributes.get('path')).toBe('/');
      expect(attributes.has('secure')).toBe(false);
      expect(Number(attributes.get('max-age'))).toBe(GUEST_DAYS * 24 * 3600);

      const token = tokenOf(cookie);
      expect(token.length).toBeGreaterThanOrEqual(43);
      expect(JSON.stringify(response.body)).not.toContain(token);
    });

    it('GET /me con la cookie devuelve al invitado', async () => {
      const { cookie } = await guest('Ana');

      const response = await me(cookie).expect(200);

      expect(response.body).toEqual({
        name: 'Ana',
        cefrLevel: 'A1',
        levelChosen: false,
        levelSource: 'default',
        levelChosenAt: null,
        kind: 'guest',
        email: null,
        hasRecoveryCode: true,
      });
    });

    it('guarda el usuario como guest, con el código hasheado', async () => {
      const { recoveryCode } = await guest('Ana');

      const [row] = await dataSource.query<
        {
          kind: string;
          email: string | null;
          password_hash: string | null;
          recovery_code_hash: string;
        }[]
      >(
        `SELECT kind, email, password_hash, recovery_code_hash
         FROM users WHERE name = 'Ana'`,
      );
      expect(row).toMatchObject({
        kind: 'guest',
        email: null,
        password_hash: null,
      });
      expect(row.recovery_code_hash).not.toContain(recoveryCode);
      expect(Object.values(sha256(recoveryCode))).toContain(
        row.recovery_code_hash,
      );
    });

    it('con una sesión previa en la cookie, la cierra antes', async () => {
      const first = await guest('Ana');

      const second = await http()
        .post('/api/v1/auth/guest')
        .set('Cookie', first.cookie)
        .send({ name: 'Beto' })
        .expect(201);

      await me(first.cookie).expect(401);
      await expect(
        me(sessionCookie(second)).expect(200),
      ).resolves.toMatchObject({ body: { name: 'Beto' } });
      const rows = await sessions();
      expect(rows).toHaveLength(1);
      expect(rows[0].user_id).toBe(await userIdByName('Beto'));
    });
  });

  describe('sesión', () => {
    it('guarda solo el hash del token, con la duración del invitado', async () => {
      const { cookie } = await guest('Ana');
      const token = tokenOf(cookie);

      const rows = await sessions();
      expect(rows).toHaveLength(1);
      expect(rows[0].user_id).toBe(await userIdByName('Ana'));
      expect(rows[0].token_hash).not.toContain(token);
      expect(Object.values(sha256(token))).toContain(rows[0].token_hash);
      expect(rows[0].expires_at).toEqual(
        new Date(START.getTime() + GUEST_DAYS * DAY),
      );
      const dump = JSON.stringify(
        await dataSource.query('SELECT * FROM sessions'),
      );
      expect(dump).not.toContain(token);
    });

    it('vence: pasado expires_at sin usarla, responde 401', async () => {
      const { cookie } = await guest('Ana');

      clock.set(new Date(START.getTime() + GUEST_DAYS * DAY - 60_000));
      await me(cookie).expect(200);
      // Usarla la renovó: hay que dejarla vencer desde ahí.
      const [row] = await sessions();
      clock.set(new Date(row.expires_at.getTime() + 60_000));

      const response = await me(cookie).expect(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });

    it('vence a los 365 días si no se usa', async () => {
      const { cookie } = await guest('Ana');

      clock.set(new Date(START.getTime() + GUEST_DAYS * DAY + 60_000));

      await me(cookie).expect(401);
    });

    it('se renueva al usarla, como mucho una vez al día', async () => {
      const { cookie } = await guest('Ana');

      // El mismo día: no se renueva ni se reenvía la cookie.
      clock.set(new Date(START.getTime() + 60 * 60 * 1000));
      const sameDay = await me(cookie).expect(200);
      expect(sessionSetCookie(sameDay)).toBeUndefined();
      expect((await sessions())[0].expires_at).toEqual(
        new Date(START.getTime() + GUEST_DAYS * DAY),
      );

      // Dos días después: se renueva y se reenvía la cookie con el mismo token.
      const later = new Date(START.getTime() + 2 * DAY);
      clock.set(later);
      const renewed = await me(cookie).expect(200);
      const header = sessionSetCookie(renewed);
      expect(header).toBeDefined();
      expect(header!.split(';')[0]).toBe(cookie);
      expect(Number(cookieAttributes(header!).get('max-age'))).toBe(
        GUEST_DAYS * 24 * 3600,
      );
      expect((await sessions())[0].expires_at).toEqual(
        new Date(later.getTime() + GUEST_DAYS * DAY),
      );

      // Ya pasó el plazo original, pero la renovación la mantiene viva.
      clock.set(new Date(START.getTime() + (GUEST_DAYS + 1) * DAY));
      await me(cookie).expect(200);
    });
  });

  describe('POST /auth/recover', () => {
    it('un código válido abre una sesión nueva sobre el mismo usuario', async () => {
      const { cookie, recoveryCode } = await guest('Ana');
      const userId = await userIdByName('Ana');

      const response = await recover(recoveryCode).expect(200);

      expect(response.body).toEqual({
        user: expect.objectContaining({
          name: 'Ana',
          kind: 'guest',
        }) as unknown,
      });
      const recovered = sessionCookie(response);
      expect(recovered).not.toBe(cookie);
      expect(JSON.stringify(response.body)).not.toContain(tokenOf(recovered));
      await expect(me(recovered).expect(200)).resolves.toMatchObject({
        body: { name: 'Ana' },
      });
      const rows = await sessions();
      expect(rows.map((r) => r.user_id)).toEqual([userId, userId]);
      await expect(userCount()).resolves.toBe(2);
    });

    it.each([
      ['otro código', fakeCode(0)],
      ['vacío', ''],
      ['basura', '!!!'],
    ])(
      'con %s responde 401 INVALID_RECOVERY_CODE sin cookie',
      async (_, code) => {
        await guest('Ana');

        const response = await recover(code);

        expect([400, 401]).toContain(response.status);
        if (response.status === 401) {
          expect(response.body).toMatchObject({
            code: 'INVALID_RECOVERY_CODE',
          });
        }
        expect(sessionSetCookie(response)).toBeUndefined();
      },
    );

    it('un código bien formado pero inexistente es 401 INVALID_RECOVERY_CODE', async () => {
      const { recoveryCode } = await guest('Ana');
      const wrong = recoveryCode.replace(/\d{4}$/, (n) =>
        String((Number(n) + 1) % 10_000).padStart(4, '0'),
      );

      const response = await recover(wrong).expect(401);

      expect(response.body).toMatchObject({
        statusCode: 401,
        code: 'INVALID_RECOVERY_CODE',
      });
    });

    it('normaliza mayúsculas y espacios', async () => {
      const { recoveryCode } = await guest('Ana');
      const [first, ...rest] = recoveryCode.split('-');

      for (const variant of [
        recoveryCode.toUpperCase(),
        `  ${recoveryCode}  `,
        recoveryCode.replaceAll('-', ' '),
        ` ${first.toUpperCase()}   ${rest.join('  ')} `,
      ]) {
        await expect(recover(variant).expect(200)).resolves.toMatchObject({
          body: { user: { name: 'Ana' } },
        });
      }
    });

    it('regenerar el código anula el anterior', async () => {
      const { cookie, recoveryCode } = await guest('Ana');

      const response = await http()
        .post('/api/v1/me/recovery-code')
        .set('Cookie', cookie)
        .expect(201);

      const fresh = (response.body as { recoveryCode: string }).recoveryCode;
      expect(Object.keys(response.body as object)).toEqual(['recoveryCode']);
      expect(fresh).toMatch(CODE);
      expect(fresh).not.toBe(recoveryCode);
      await recover(recoveryCode).expect(401);
      await recover(fresh).expect(200);
      await expect(me(cookie).expect(200)).resolves.toMatchObject({
        body: { hasRecoveryCode: true },
      });
    });

    it('regenerar el código cierra las otras sesiones del usuario, no la actual', async () => {
      const { cookie, recoveryCode } = await guest('Ana');
      const other = sessionCookie(await recover(recoveryCode).expect(200));
      const { cookie: stranger } = await guest('Beto');

      await http()
        .post('/api/v1/me/recovery-code')
        .set('Cookie', cookie)
        .expect(201);

      await me(cookie).expect(200);
      await me(other).expect(401);
      await me(stranger).expect(200);
    });

    it('un registrado no puede regenerar el código: 409 ALREADY_REGISTERED', async () => {
      const { cookie, recoveryCode } = await guest('Ana');
      await markRegistered(await userIdByName('Ana'));

      const response = await http()
        .post('/api/v1/me/recovery-code')
        .set('Cookie', cookie)
        .expect(409);

      expect(response.body).toMatchObject({ code: 'ALREADY_REGISTERED' });
      await recover(recoveryCode).expect(401);
      await expect(me(cookie).expect(200)).resolves.toMatchObject({
        body: {
          kind: 'registered',
          email: 'ana@example.com',
          hasRecoveryCode: false,
        },
      });
    });
  });

  describe('sesiones de registrados', () => {
    const register = (cookie: string) =>
      http()
        .post('/api/v1/auth/register')
        .set('Cookie', cookie)
        .send({ email: 'ana@example.com', password: 'una clave larga' });

    it('registrarse cierra todas las sesiones del usuario y abre una de 30 días', async () => {
      const { cookie, recoveryCode } = await guest('Ana');
      const other = sessionCookie(await recover(recoveryCode).expect(200));

      const response = await register(cookie).expect(201);

      const fresh = sessionCookie(response);
      expect(
        Number(cookieAttributes(sessionSetCookie(response)!).get('max-age')),
      ).toBe(30 * 24 * 3600);
      await me(cookie).expect(401);
      await me(other).expect(401);
      await expect(me(fresh).expect(200)).resolves.toMatchObject({
        body: { kind: 'registered', hasRecoveryCode: false },
      });
      const rows = await sessions();
      expect(rows).toHaveLength(1);
      expect(rows[0].expires_at).toEqual(new Date(START.getTime() + 30 * DAY));
    });

    it('la sesión de un registrado se desliza, pero vence a los 180 días aunque se use', async () => {
      const { cookie } = await guest('Ana');
      const fresh = sessionCookie(await register(cookie).expect(201));

      // Usada cada 20 días, se renueva (30 días deslizantes)…
      for (let day = 20; day < 180; day += 20) {
        clock.set(new Date(START.getTime() + day * DAY));
        await me(fresh).expect(200);
      }
      clock.set(new Date(START.getTime() + 179 * DAY));
      await me(fresh).expect(200);
      expect((await sessions())[0].expires_at.getTime()).toBeLessThanOrEqual(
        START.getTime() + 180 * DAY,
      );

      // …pero no pasa del tope absoluto.
      clock.set(new Date(START.getTime() + 180 * DAY + 60_000));
      const response = await me(fresh).expect(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });
  });

  describe('usuario por defecto', () => {
    const defaultUser = () => http().get('/api/v1/auth/default-user');
    const claim = () => http().post('/api/v1/auth/default-user/claim');

    it('está disponible si existe y es invitado', async () => {
      const response = await defaultUser().expect(200);

      expect(response.body).toEqual({ available: true, name: 'Estudiante' });
    });

    it('no está disponible si ya es registrado', async () => {
      await markRegistered(defaultUserId);

      await expect(defaultUser().expect(200)).resolves.toMatchObject({
        body: { available: false, name: null },
      });
      const response = await claim().expect(404);
      expect(response.body).toMatchObject({
        code: 'DEFAULT_USER_NOT_AVAILABLE',
      });
      expect(sessionSetCookie(response)).toBeUndefined();
    });

    it('reclamarlo abre una sesión sobre el usuario fijo', async () => {
      const response = await claim().expect(200);

      expect(response.body).toEqual({
        user: expect.objectContaining({
          name: 'Estudiante',
          kind: 'guest',
        }) as unknown,
      });
      const cookie = sessionCookie(response);
      await expect(me(cookie).expect(200)).resolves.toMatchObject({
        body: { name: 'Estudiante' },
      });
      const rows = await sessions();
      expect(rows.map((r) => r.user_id)).toEqual([defaultUserId]);
    });
  });

  describe('POST /auth/logout', () => {
    it('borra la sesión y limpia la cookie', async () => {
      const { cookie } = await guest('Ana');

      const response = await http()
        .post('/api/v1/auth/logout')
        .set('Cookie', cookie)
        .expect(204);

      const header = sessionSetCookie(response);
      expect(header).toBeDefined();
      const attributes = cookieAttributes(header!);
      const cleared =
        attributes.get('max-age') === '0' ||
        new Date(attributes.get('expires') ?? '').getTime() <= Date.now();
      expect(cleared).toBe(true);
      expect(header!.split(';')[0]).toBe(`${COOKIE}=`);
      await expect(sessions()).resolves.toEqual([]);
      await me(cookie).expect(401);
      // El usuario sigue existiendo: el código lo recupera.
      await expect(userCount()).resolves.toBe(2);
    });
  });

  describe('Origin', () => {
    it('una mutación con un Origin ajeno responde 403 FORBIDDEN_ORIGIN', async () => {
      const response = await http()
        .post('/api/v1/auth/guest')
        .set('Origin', FOREIGN_ORIGIN)
        .send({ name: 'Ana' })
        .expect(403);

      expect(response.body).toMatchObject({
        statusCode: 403,
        code: 'FORBIDDEN_ORIGIN',
      });
      await expect(userCount()).resolves.toBe(1);

      const { cookie } = await guest('Beto');
      for (const send of [
        () => http().patch('/api/v1/me').send({ cefrLevel: 'A1' }),
        () => http().post('/api/v1/auth/logout'),
        () => http().post('/api/v1/me/recovery-code'),
        () => http().delete(`/api/v1/my-words/${MISSING_ID}`),
      ]) {
        const rejected = await send()
          .set('Cookie', cookie)
          .set('Origin', FOREIGN_ORIGIN)
          .expect(403);
        expect(rejected.body).toMatchObject({ code: 'FORBIDDEN_ORIGIN' });
      }
      await me(cookie).expect(200);
    });

    it('con el Origin propio o sin Origin, la mutación pasa', async () => {
      await http()
        .post('/api/v1/auth/guest')
        .set('Origin', config.corsOrigin)
        .send({ name: 'Ana' })
        .expect(201);
      await http()
        .post('/api/v1/auth/guest')
        .send({ name: 'Beto' })
        .expect(201);
    });

    it('una lectura con un Origin ajeno no se rechaza', async () => {
      const { cookie } = await guest('Ana');

      await me(cookie).set('Origin', FOREIGN_ORIGIN).expect(200);
    });
  });

  describe('CORS', () => {
    it('permite credenciales para el origen configurado', async () => {
      const { cookie } = await guest('Ana');

      const response = await me(cookie)
        .set('Origin', config.corsOrigin)
        .expect(200);

      expect(response.headers['access-control-allow-origin']).toBe(
        config.corsOrigin,
      );
      expect(response.headers['access-control-allow-credentials']).toBe('true');
    });

    it('responde el preflight con credenciales', async () => {
      const response = await http()
        .options('/api/v1/auth/guest')
        .set('Origin', config.corsOrigin)
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'content-type');

      expect(response.status).toBeLessThan(300);
      expect(response.headers['access-control-allow-origin']).toBe(
        config.corsOrigin,
      );
      expect(response.headers['access-control-allow-credentials']).toBe('true');
    });
  });
});

describe('Autenticación: límites de intentos (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let defaultUserId: string;
  const clock = new FakeClock(START);

  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await anotherTestApp({
      auth: 'real',
      rateLimits: 'real',
      configure: (builder) => builder.overrideProvider(CLOCK).useValue(clock),
    });
    dataSource = app.get(DataSource);
    defaultUserId = app.get<AppConfigType>(appConfig.KEY).defaultUserId;
  });

  afterAll(async () => {
    await dataSource.query('TRUNCATE sessions');
    await dataSource.query('DELETE FROM users WHERE id <> $1', [defaultUserId]);
    await app.close();
  });

  it('POST /auth/guest: 10 por hora, luego 429 con Retry-After', async () => {
    clock.set(START);
    for (let i = 0; i < 10; i++) {
      await http()
        .post('/api/v1/auth/guest')
        .send({ name: `Invitado ${i}` })
        .expect(201);
    }

    const limited = await http()
      .post('/api/v1/auth/guest')
      .send({ name: 'Uno más' });

    const retryAfter = expectLimited(limited);
    expect(retryAfter).toBeLessThanOrEqual(3600);
    expect(sessionSetCookie(limited)).toBeUndefined();
  });

  it('POST /auth/recover: 5 cada 15 minutos, luego 429 aunque el código sea válido', async () => {
    clock.set(new Date(START.getTime() + 2 * DAY));
    for (let i = 0; i < 5; i++) {
      await http()
        .post('/api/v1/auth/recover')
        .send({ code: fakeCode(i) })
        .expect(401);
    }

    const retryAfter = expectLimited(
      await http()
        .post('/api/v1/auth/recover')
        .send({ code: fakeCode(99) }),
    );
    expect(retryAfter).toBeLessThanOrEqual(15 * 60);

    // Pasada la ventana, vuelve a responder.
    clock.set(new Date(START.getTime() + 2 * DAY + 16 * 60 * 1000));
    await http()
      .post('/api/v1/auth/recover')
      .send({ code: fakeCode(99) })
      .expect(401);
  });

  it('POST /auth/default-user/claim: 10 por hora, luego 429', async () => {
    clock.set(new Date(START.getTime() + 4 * DAY));
    for (let i = 0; i < 10; i++) {
      await http().post('/api/v1/auth/default-user/claim').expect(200);
    }

    const limited = await http().post('/api/v1/auth/default-user/claim');

    expect(expectLimited(limited)).toBeLessThanOrEqual(3600);
    expect(sessionSetCookie(limited)).toBeUndefined();
  });
});

describe('Autenticación: límites por /64 y tope global (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let defaultUserId: string;
  const clock = new FakeClock(START);
  const HOUR = 60 * 60 * 1000;

  const http = () => request(app.getHttpServer());
  const guestFrom = (ip: string, name: string) =>
    http().post('/api/v1/auth/guest').set('X-Forwarded-For', ip).send({ name });
  const recoverFrom = (ip: string, code: string) =>
    http()
      .post('/api/v1/auth/recover')
      .set('X-Forwarded-For', ip)
      .send({ code });

  beforeAll(async () => {
    // Detrás de un proxy: `req.ip` sale de X-Forwarded-For.
    process.env.TRUST_PROXY_HOPS = '1';
    app = await anotherTestApp({
      auth: 'real',
      rateLimits: {
        guest: { max: 2, windowMs: HOUR },
        recoverFailuresGlobal: { max: 3, windowMs: HOUR },
      },
      configure: (builder) => builder.overrideProvider(CLOCK).useValue(clock),
    });
    delete process.env.TRUST_PROXY_HOPS;
    dataSource = app.get(DataSource);
    defaultUserId = app.get<AppConfigType>(appConfig.KEY).defaultUserId;
  });

  afterAll(async () => {
    await dataSource.query('TRUNCATE sessions');
    await dataSource.query('DELETE FROM users WHERE id <> $1', [defaultUserId]);
    await app.close();
  });

  it('agrupa IPv6 por /64; IPv4 cuenta cada dirección', async () => {
    await guestFrom('2001:db8:1:2::1', 'Seis uno').expect(201);
    await guestFrom('2001:db8:1:2:ffff::9', 'Seis dos').expect(201);
    expectLimited(await guestFrom('2001:db8:1:2::abcd', 'Seis tres'));

    await guestFrom('2001:db8:1:3::1', 'Otra red').expect(201);
    await guestFrom('203.0.113.5', 'Cuatro uno').expect(201);
    await guestFrom('203.0.113.5', 'Cuatro dos').expect(201);
    expectLimited(await guestFrom('203.0.113.5', 'Cuatro tres'));
    await guestFrom('203.0.113.6', 'Vecina').expect(201);
  });

  it('tope global de códigos fallidos: desde cualquier IP, luego 429 aunque el código sea válido', async () => {
    clock.set(new Date(START.getTime() + 2 * DAY));
    const created = await guestFrom('198.51.100.1', 'Ana').expect(201);
    const { recoveryCode } = created.body as { recoveryCode: string };

    // Un acierto no cuenta como fallo.
    await recoverFrom('198.51.100.2', recoveryCode).expect(200);
    for (let i = 0; i < 3; i++) {
      await recoverFrom(`198.51.100.${10 + i}`, fakeCode(i)).expect(401);
    }

    expectLimited(await recoverFrom('198.51.100.20', fakeCode(9)));
    expectLimited(await recoverFrom('198.51.100.21', recoveryCode));

    clock.set(new Date(START.getTime() + 2 * DAY + HOUR + 60_000));
    await recoverFrom('198.51.100.22', recoveryCode).expect(200);
  });
});

describe('Autenticación: sin DEFAULT_USER_ID (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    app = await anotherTestApp({
      auth: 'real',
      configure: (builder) =>
        builder.overrideProvider(appConfig.KEY).useFactory({
          factory: () => ({ ...appConfig(), defaultUserId: '' }),
        }),
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /auth/default-user no está disponible y reclamarlo es 404', async () => {
    await expect(
      request(app.getHttpServer()).get('/api/v1/auth/default-user').expect(200),
    ).resolves.toMatchObject({ body: { available: false, name: null } });

    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/default-user/claim')
      .expect(404);
    expect(response.body).toMatchObject({ code: 'DEFAULT_USER_NOT_AVAILABLE' });
  });
});
