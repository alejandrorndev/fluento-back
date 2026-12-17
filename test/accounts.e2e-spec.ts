import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request, { type Response } from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import type {
  AchievementDto,
  AchievementsDto,
} from '../src/achievements/dto/achievement.dto.js';
import { CLOCK } from '../src/common/clock/clock.js';
import { FakeClock } from '../src/common/clock/testing/fake-clock.js';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import type { StorySummaryDto } from '../src/stories/dto/stories.dto.js';
import { runSeed } from '../src/seed/run-seed.js';
import type { MeDto } from '../src/users/dto/me.dto.js';
import { createTestApp } from './setup-e2e.js';

const CONTENT = join(import.meta.dirname, 'fixtures', 'content');
const GRAMMAR = join(import.meta.dirname, 'fixtures', 'grammar');
const DIALOGUES = join(import.meta.dirname, 'fixtures', 'dialogues');
const STORIES = join(import.meta.dirname, 'fixtures', 'stories');
/** 2026-12-10 10:00 en Bogotá (UTC-5). */
const START = new Date('2026-12-10T15:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const COOKIE = 'fluento_session';
const PASSWORD = 'clave-segura-1';
const INVALID_CREDENTIALS_MESSAGE = 'Correo o contraseña incorrectos.';

interface GuestCreated {
  user: MeDto;
  recoveryCode: string;
}

interface RegisterResponse {
  user: MeDto;
  newAchievements: AchievementDto[];
}

interface Account {
  id: string;
  name: string;
  cookie: string;
  recoveryCode: string;
  email?: string;
}

interface UserFk {
  table_name: string;
  column_name: string;
  delete_rule: string;
}

interface OpenApiSchema {
  properties: Record<string, Record<string, unknown>>;
  required?: string[];
}

/** Las FK de cualquier tabla a `users`, según `information_schema`. */
const USER_FKS_SQL = `
  SELECT tc.table_name, kcu.column_name, rc.delete_rule
  FROM information_schema.table_constraints tc
  JOIN information_schema.key_column_usage kcu
    ON kcu.constraint_name = tc.constraint_name
   AND kcu.table_schema = tc.table_schema
  JOIN information_schema.referential_constraints rc
    ON rc.constraint_name = tc.constraint_name
   AND rc.constraint_schema = tc.table_schema
  JOIN information_schema.constraint_column_usage ccu
    ON ccu.constraint_name = tc.constraint_name
   AND ccu.constraint_schema = tc.table_schema
  WHERE tc.constraint_type = 'FOREIGN KEY'
    AND tc.table_schema = 'public'
    AND ccu.table_name = 'users'
    AND ccu.column_name = 'id'
  ORDER BY tc.table_name, kcu.column_name`;

/** Los `Set-Cookie` de la respuesta. */
function setCookies(response: Response): string[] {
  const header = response.headers['set-cookie'] as unknown;
  if (Array.isArray(header)) return header as string[];
  return typeof header === 'string' ? [header] : [];
}

/** El `Set-Cookie` de la sesión, o `undefined`. */
function sessionSetCookie(response: Response): string | undefined {
  return setCookies(response).find((c) => c.startsWith(`${COOKIE}=`));
}

/** `fluento_session=<token>` para mandar en el header `Cookie`. */
function cookieOf(response: Response): string {
  const header = sessionSetCookie(response);
  if (!header) throw new Error('La respuesta no trae la cookie de sesión');
  const pair = header.split(';')[0];
  expect(pair.length).toBeGreaterThan(COOKIE.length + 1);
  return pair;
}

/** El `Set-Cookie` de la sesión la borra (valor vacío y ya vencida). */
function expectClearedCookie(response: Response): void {
  const header = sessionSetCookie(response);
  expect(header).toBeDefined();
  expect(header!.startsWith(`${COOKIE}=;`)).toBe(true);
  expect(header).toMatch(/Expires=Thu, 01 Jan 1970|Max-Age=0/i);
}

/** Todas las claves de un JSON, a cualquier profundidad. */
function keysDeep(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap((item) => keysDeep(item));
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, item]) => [
      key,
      ...keysDeep(item),
    ]);
  }
  return [];
}

/** Ningún body debe filtrar la contraseña ni su hash. */
function expectNoSecrets(body: unknown, ...secrets: string[]): void {
  const keys = keysDeep(body).map((key) => key.toLowerCase());
  for (const key of keys) {
    expect(key).not.toContain('password');
    expect(key).not.toContain('hash');
  }
  const json = JSON.stringify(body);
  expect(json).not.toContain('$argon2');
  for (const secret of secrets) expect(json).not.toContain(secret);
}

describe('Registro y cuenta (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let defaultUserId: string;
  const clock = new FakeClock(START);
  let counter = 0;

  const http = () => request(app.getHttpServer());
  const me = (cookie: string) => http().get('/api/v1/me').set('Cookie', cookie);
  const register = (cookie: string | null, body: object) => {
    const req = http().post('/api/v1/auth/register');
    return (cookie ? req.set('Cookie', cookie) : req).send(body);
  };
  const login = (body: object, cookie?: string) => {
    const req = http().post('/api/v1/auth/login');
    return (cookie ? req.set('Cookie', cookie) : req).send(body);
  };
  const recover = (code: string) =>
    http().post('/api/v1/auth/recover').send({ code });
  const patchMe = (cookie: string, body: object) =>
    http().patch('/api/v1/me').set('Cookie', cookie).send(body);
  const patchEmail = (cookie: string, body: object) =>
    http().patch('/api/v1/me/email').set('Cookie', cookie).send(body);
  const patchPassword = (cookie: string, body: object) =>
    http().patch('/api/v1/me/password').set('Cookie', cookie).send(body);
  const logoutAll = (cookie: string) =>
    http().post('/api/v1/auth/logout-all').set('Cookie', cookie);
  const deleteMe = (cookie: string, body?: object) => {
    const req = http().delete('/api/v1/me').set('Cookie', cookie);
    return body ? req.send(body) : req;
  };

  const userRow = async (id: string) => {
    const [row] = await dataSource.query<
      {
        kind: string;
        email: string | null;
        password_hash: string | null;
        recovery_code_hash: string | null;
        registered_at: Date | null;
      }[]
    >(
      `SELECT kind, email, password_hash, recovery_code_hash, registered_at
       FROM users WHERE id = $1`,
      [id],
    );
    return row;
  };
  const sessionsOf = (id: string) =>
    dataSource.query<{ id: string; expires_at: Date }[]>(
      'SELECT id, expires_at FROM sessions WHERE user_id = $1',
      [id],
    );

  /** Crea un invitado con sesión (nombre único). */
  async function guest(): Promise<Account> {
    counter += 1;
    const name = `Invitado ${counter}`;
    const response = await http()
      .post('/api/v1/auth/guest')
      .send({ name })
      .expect(201);
    const body = response.body as GuestCreated;
    const [{ id }] = await dataSource.query<{ id: string }[]>(
      'SELECT id FROM users WHERE name = $1',
      [name],
    );
    return {
      id,
      name,
      cookie: cookieOf(response),
      recoveryCode: body.recoveryCode,
    };
  }

  const nextEmail = () => {
    counter += 1;
    return `persona${counter}@example.com`;
  };

  /** Un invitado que ya se registró; `cookie` es la sesión de registrado. */
  async function registered(password = PASSWORD): Promise<Account> {
    const account = await guest();
    const email = nextEmail();
    const response = await register(account.cookie, { email, password }).expect(
      201,
    );
    return { ...account, email, cookie: cookieOf(response) };
  }

  /** Otra sesión del mismo usuario registrado (otro dispositivo). */
  const otherSession = async (account: Account, password = PASSWORD) =>
    cookieOf(await login({ email: account.email, password }).expect(200));

  /** Escribe progreso del usuario en todos los módulos. */
  async function seedEverything(userId: string, cookie: string): Promise<void> {
    const one = async (sql: string) =>
      (await dataSource.query<{ id: string }[]>(sql))[0].id;
    const wordId = await one(
      `SELECT id FROM words WHERE source = 'seed' ORDER BY term LIMIT 1`,
    );
    const lessonId = await one('SELECT id FROM grammar_lessons LIMIT 1');
    const dialogueId = await one('SELECT id FROM dialogues LIMIT 1');
    const storyId = await one(
      `SELECT id FROM stories WHERE slug = 'lost-keys'`,
    );
    const at = START.toISOString();
    const q = (sql: string, params: unknown[]) =>
      dataSource.query<{ id: string }[]>(sql, params);

    // Estadísticas: la fila puede existir ya (se crea con el invitado).
    await q(
      `INSERT INTO user_stats (user_id) SELECT $1
       WHERE NOT EXISTS (SELECT 1 FROM user_stats WHERE user_id = $1)`,
      [userId],
    );
    await q('UPDATE user_stats SET total_points = 150 WHERE user_id = $1', [
      userId,
    ]);
    // Estudio: palabra, sesión e intento.
    await q(
      `INSERT INTO user_words (user_id, word_id, box, next_review_on,
         first_seen_on, last_reviewed_at)
       VALUES ($1, $2, 2, '2026-12-12', '2026-12-09', $3)`,
      [userId, wordId, at],
    );
    const [{ id: sessionId }] = await q(
      `INSERT INTO study_sessions (user_id, status, plan, started_at)
       VALUES ($1, 'completed', '[]', $2) RETURNING id`,
      [userId, at],
    );
    await q(
      `INSERT INTO attempts (session_id, user_id, word_id, exercise_id,
         exercise_type, answer_given, is_correct, is_retry, points,
         streak_bonus)
       VALUES ($1, $2, $3, gen_random_uuid(), 'write', 'luggage', true,
         false, 10, 0)`,
      [sessionId, userId, wordId],
    );
    // Supervivencia, gramática, diálogos, historias, escuchar, pronunciar.
    await q(
      `INSERT INTO survival_runs (user_id, status, lives, started_at)
       VALUES ($1, 'open', 3, $2)`,
      [userId, at],
    );
    await q(
      `INSERT INTO grammar_attempts (user_id, lesson_id, exercises, status,
         total, started_at)
       VALUES ($1, $2, '[]', 'open', 0, $3)`,
      [userId, lessonId, at],
    );
    await q(
      'INSERT INTO user_grammar_lessons (user_id, lesson_id) VALUES ($1, $2)',
      [userId, lessonId],
    );
    await q(
      `INSERT INTO dialogue_runs (user_id, dialogue_id, status, current_node,
         started_at)
       VALUES ($1, $2, 'active', 'n1', $3)`,
      [userId, dialogueId, at],
    );
    await q(
      'INSERT INTO user_dialogues (user_id, dialogue_id) VALUES ($1, $2)',
      [userId, dialogueId],
    );
    await q(
      `INSERT INTO story_runs (user_id, story_id, status, current_node,
         started_at)
       VALUES ($1, $2, 'completed', 'end-home', $3)`,
      [userId, storyId, at],
    );
    await q(
      `INSERT INTO user_story_endings (user_id, story_id, ending_id, found_at)
       VALUES ($1, $2, 'home', $3)`,
      [userId, storyId, at],
    );
    await q(
      `INSERT INTO listening_sessions (user_id, status, items, item_count,
         started_at)
       VALUES ($1, 'active', '[]', 0, $2)`,
      [userId, at],
    );
    await q(
      `INSERT INTO pronunciation_sessions (user_id, status, items, started_at)
       VALUES ($1, 'active', '[]', $2)`,
      [userId, at],
    );
    await q(
      `INSERT INTO user_achievements (user_id, code, unlocked_at)
       VALUES ($1, 'first-session', $2)`,
      [userId, at],
    );
    // Un día de la semana del panel (inicio H).
    await q(
      `INSERT INTO user_study_days (user_id, day) VALUES ($1, '2026-12-10')
       ON CONFLICT DO NOTHING`,
      [userId],
    );
    // Un enlace para restablecer la contraseña (fase 6), ya usado.
    await q(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, used_at)
       VALUES ($1, $2, $3, $3)`,
      [userId, randomBytes(32).toString('hex'), at],
    );
    // Examen de nivel (fase 7): un intento abierto con una respuesta.
    const itemId = await one('SELECT id FROM placement_items LIMIT 1');
    const [{ id: placementId }] = await q(
      `INSERT INTO placement_attempts (user_id, status, form,
         listening_included, items, key, started_at)
       VALUES ($1, 'stage1', 'A', true, '{}', '{}', $2) RETURNING id`,
      [userId, at],
    );
    await q(
      `INSERT INTO placement_responses (attempt_id, item_id, option_given,
         correct, ms_to_answer)
       VALUES ($1, $2, NULL, false, 1000)`,
      [placementId, itemId],
    );
    // Mis palabras, por la API (llena `words.created_by`).
    await http()
      .post('/api/v1/my-words')
      .set('Cookie', cookie)
      .send({
        term: `kettle${counter}`,
        meaningEs: 'hervidor',
        partOfSpeech: 'noun',
        cefrLevel: 'A2',
      })
      .expect(201);
  }

  /** Filas que referencian al usuario, por cada FK a `users`. */
  async function referencesTo(userId: string): Promise<Record<string, number>> {
    const fks = await dataSource.query<UserFk[]>(USER_FKS_SQL);
    const counts: Record<string, number> = {};
    for (const { table_name: table, column_name: column } of fks) {
      const [{ count }] = await dataSource.query<{ count: number }[]>(
        `SELECT count(*)::int AS count FROM "${table}" WHERE "${column}" = $1`,
        [userId],
      );
      counts[`${table}.${column}`] = count;
    }
    // Las respuestas del examen cuelgan del intento (CASCADE), no de `users`.
    const [{ count: responses }] = await dataSource.query<{ count: number }[]>(
      `SELECT count(*)::int AS count FROM placement_responses r
       JOIN placement_attempts a ON a.id = r.attempt_id WHERE a.user_id = $1`,
      [userId],
    );
    counts['placement_responses (por intento)'] = responses;
    return counts;
  }

  /** Comprueba que hay progreso en todas las tablas antes de borrar. */
  async function expectFullFootprint(userId: string): Promise<void> {
    const before = await referencesTo(userId);
    // Si aparece una tabla nueva con FK a `users`, hay que sembrarla arriba.
    expect(Object.entries(before).filter(([, n]) => n === 0)).toEqual([]);
    expect(Object.keys(before)).toEqual(
      expect.arrayContaining([
        'attempts.user_id',
        'dialogue_runs.user_id',
        'grammar_attempts.user_id',
        'listening_sessions.user_id',
        'password_reset_tokens.user_id',
        'placement_attempts.user_id',
        'pronunciation_sessions.user_id',
        'sessions.user_id',
        'story_runs.user_id',
        'study_sessions.user_id',
        'survival_runs.user_id',
        'user_achievements.user_id',
        'user_dialogues.user_id',
        'user_grammar_lessons.user_id',
        'user_study_days.user_id',
        'user_stats.user_id',
        'user_story_endings.user_id',
        'user_words.user_id',
        'words.created_by',
      ]),
    );
  }

  /** Después de borrar: nada referencia al usuario y su fila no existe. */
  async function expectNoFootprint(userId: string): Promise<void> {
    const after = await referencesTo(userId);
    expect(Object.entries(after).filter(([, n]) => n !== 0)).toEqual([]);
    await expect(userRow(userId)).resolves.toBeUndefined();
    // `words.created_by` debe borrar la palabra, no dejarla huérfana.
    const orphans = await dataSource.query<unknown[]>(
      `SELECT 1 FROM words WHERE source = 'user' AND created_by IS NULL`,
    );
    expect(orphans).toHaveLength(0);
  }

  beforeAll(async () => {
    app = await createTestApp({
      auth: 'real',
      configure: (builder) => builder.overrideProvider(CLOCK).useValue(clock),
    });
    dataSource = app.get(DataSource);
    defaultUserId = app.get<AppConfigType>(appConfig.KEY).defaultUserId;
    await dataSource.query('TRUNCATE words, topics, users CASCADE');
    await dataSource.query('TRUNCATE grammar_lessons CASCADE');
    await dataSource.query('TRUNCATE dialogues CASCADE');
    await dataSource.query('TRUNCATE stories CASCADE');
    await runSeed(dataSource, {
      contentDir: CONTENT,
      grammarDir: GRAMMAR,
      dialoguesDir: DIALOGUES,
      storiesDir: STORIES,
      defaultUserId,
    });
  });

  beforeEach(() => {
    clock.set(START);
  });

  afterAll(async () => {
    await dataSource.query('DELETE FROM users WHERE id <> $1', [defaultUserId]);
    await dataSource.query(`DELETE FROM words WHERE source = 'user'`);
    await app.close();
  });

  it('todas las FK a users borran en cascada', async () => {
    const fks = await dataSource.query<UserFk[]>(USER_FKS_SQL);
    expect(fks.length).toBeGreaterThanOrEqual(16);
    expect(
      fks
        .filter((fk) => fk.delete_rule !== 'CASCADE')
        .map((fk) => `${fk.table_name}.${fk.column_name}`),
    ).toEqual([]);
  });

  describe('POST /auth/register', () => {
    it('convierte al invitado en registrado sin cambiar su id', async () => {
      const account = await guest();
      const email = nextEmail();
      const response = await register(account.cookie, {
        email,
        password: PASSWORD,
      }).expect(201);
      const body = response.body as RegisterResponse;

      expect(body.user).toEqual({
        name: account.name,
        cefrLevel: expect.any(String) as string,
        levelChosen: false,
        levelSource: 'default',
        levelChosenAt: null,
        kind: 'registered',
        email,
        hasRecoveryCode: false,
      });
      expectNoSecrets(body, PASSWORD);

      const row = await userRow(account.id);
      expect(row.kind).toBe('registered');
      expect(row.email).toBe(email);
      expect(row.registered_at).toEqual(START);
      const [{ count }] = await dataSource.query<{ count: number }[]>(
        'SELECT count(*)::int AS count FROM users WHERE name = $1',
        [account.name],
      );
      expect(count).toBe(1);

      const after = (await me(cookieOf(response)).expect(200)).body as MeDto;
      expect(after).toEqual(body.user);
    });

    it('conserva todo el progreso: puntos, palabras y finales', async () => {
      const account = await guest();
      await seedEverything(account.id, account.cookie);
      const before = await referencesTo(account.id);

      const response = await register(account.cookie, {
        email: nextEmail(),
        password: PASSWORD,
      }).expect(201);
      const cookie = cookieOf(response);

      const after = await referencesTo(account.id);
      // Solo cambian los logros (account-created); la sesión rota (1 -> 1).
      expect(after).toEqual({
        ...before,
        'user_achievements.user_id': before['user_achievements.user_id'] + 1,
      });
      expect(after['sessions.user_id']).toBe(1);

      const stats = (
        await http().get('/api/v1/me/stats').set('Cookie', cookie).expect(200)
      ).body as { totalPoints: number };
      expect(stats.totalPoints).toBe(150);
      const stories = (
        await http().get('/api/v1/stories').set('Cookie', cookie).expect(200)
      ).body as StorySummaryDto[];
      expect(stories.find((s) => s.slug === 'lost-keys')?.endingsFound).toBe(1);
      const words = await dataSource.query<unknown[]>(
        'SELECT 1 FROM user_words WHERE user_id = $1',
        [account.id],
      );
      expect(words.length).toBeGreaterThanOrEqual(1);
    });

    it('rota la sesión: las cookies viejas mueren y la nueva dura 30 días', async () => {
      const account = await guest();
      const [guestSession] = await sessionsOf(account.id);
      // Otro dispositivo entró con el código: también se cierra.
      const otherDevice = cookieOf(
        await recover(account.recoveryCode).expect(200),
      );
      await expect(sessionsOf(account.id)).resolves.toHaveLength(2);
      const response = await register(account.cookie, {
        email: nextEmail(),
        password: PASSWORD,
      }).expect(201);
      const cookie = cookieOf(response);

      expect(cookie).not.toBe(account.cookie);
      const header = sessionSetCookie(response)!;
      expect(header).toMatch(/HttpOnly/i);
      expect(header).toMatch(/SameSite=Lax/i);
      expect(header).toMatch(/Path=\//);
      expect(header).toContain(`Max-Age=${30 * 24 * 60 * 60}`);

      const sessions = await sessionsOf(account.id);
      expect(sessions).toHaveLength(1);
      expect(sessions[0].id).not.toBe(guestSession.id);
      expect(sessions[0].expires_at).toEqual(
        new Date(START.getTime() + 30 * DAY_MS),
      );

      const stale = await me(account.cookie).expect(401);
      expect(stale.body).toMatchObject({ code: 'UNAUTHENTICATED' });
      await me(otherDevice).expect(401);
      await me(cookie).expect(200);
    });

    it('anula el código de recuperación', async () => {
      const fresh = await guest();
      await recover(fresh.recoveryCode).expect(200);
      expect((await userRow(fresh.id)).recovery_code_hash).not.toBeNull();

      await register(fresh.cookie, {
        email: nextEmail(),
        password: PASSWORD,
      }).expect(201);

      expect((await userRow(fresh.id)).recovery_code_hash).toBeNull();
      const response = await recover(fresh.recoveryCode).expect(401);
      expect(response.body).toMatchObject({ code: 'INVALID_RECOVERY_CODE' });
    });

    it('devuelve el logro account-created', async () => {
      const account = await guest();
      const response = await register(account.cookie, {
        email: nextEmail(),
        password: PASSWORD,
      }).expect(201);
      const { newAchievements } = response.body as RegisterResponse;

      const created = newAchievements.find((a) => a.code === 'account-created');
      expect(created).toEqual({
        code: 'account-created',
        name: 'Cuenta creada',
        description: 'Crea tu cuenta para guardar tu progreso.',
        icon: '🔐',
      });
      const rows = await dataSource.query<unknown[]>(
        `SELECT 1 FROM user_achievements
         WHERE user_id = $1 AND code = 'account-created'`,
        [account.id],
      );
      expect(rows).toHaveLength(1);
      // El catálogo crece a 33.
      const all = (
        await http()
          .get('/api/v1/achievements')
          .set('Cookie', cookieOf(response))
          .expect(200)
      ).body as AchievementsDto;
      expect(all.total).toBe(33);
      expect(all.items).toHaveLength(33);
      expect(all.items.at(-1)?.code).toBe('account-created');
      expect(all.items.at(-1)?.unlockedAt).toBe(START.toISOString());
    });

    it('guarda el correo recortado y en minúsculas', async () => {
      const account = await guest();
      const email = nextEmail();
      const response = await register(account.cookie, {
        email: `  ${email.toUpperCase()} `,
        password: PASSWORD,
      }).expect(201);
      expect((response.body as RegisterResponse).user.email).toBe(email);
      expect((await userRow(account.id)).email).toBe(email);
    });

    it('409 EMAIL_TAKEN, también con otras mayúsculas', async () => {
      const taken = await registered();
      for (const email of [taken.email!, taken.email!.toUpperCase()]) {
        const account = await guest();
        const response = await register(account.cookie, {
          email,
          password: PASSWORD,
        }).expect(409);
        expect(response.body).toMatchObject({
          statusCode: 409,
          code: 'EMAIL_TAKEN',
        });
        expect((await userRow(account.id)).kind).toBe('guest');
        await me(account.cookie).expect(200);
      }
    });

    it('409 ALREADY_REGISTERED si ya está registrado', async () => {
      const account = await registered();
      const response = await register(account.cookie, {
        email: nextEmail(),
        password: PASSWORD,
      }).expect(409);
      expect(response.body).toMatchObject({ code: 'ALREADY_REGISTERED' });
      expect((await userRow(account.id)).email).toBe(account.email);
    });

    it.each([
      ['un correo inválido', { email: 'no-es-correo', password: PASSWORD }],
      ['sin correo', { password: PASSWORD }],
      ['una contraseña de 7', { email: 'a@example.com', password: '1234567' }],
      [
        'una contraseña de 129',
        { email: 'a@example.com', password: 'x'.repeat(129) },
      ],
      ['sin contraseña', { email: 'a@example.com' }],
    ])('400 VALIDATION_ERROR con %s', async (_label, body) => {
      const account = await guest();
      const response = await register(account.cookie, body).expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      expect((await userRow(account.id)).kind).toBe('guest');
    });

    it('acepta contraseñas de 8 y de 128', async () => {
      for (const password of ['12345678', 'x'.repeat(128)]) {
        const account = await guest();
        await register(account.cookie, {
          email: nextEmail(),
          password,
        }).expect(201);
      }
    });

    it('401 sin sesión', async () => {
      const response = await register(null, {
        email: nextEmail(),
        password: PASSWORD,
      }).expect(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });
  });

  describe('POST /auth/login', () => {
    it('entra y cierra la sesión del invitado que había en la cookie', async () => {
      const account = await registered();
      const visitor = await guest();

      const response = await login(
        { email: account.email, password: PASSWORD },
        visitor.cookie,
      ).expect(200);
      const body = response.body as { user: MeDto };
      expect(body.user).toMatchObject({
        name: account.name,
        kind: 'registered',
        email: account.email,
      });
      expectNoSecrets(body, PASSWORD);

      const cookie = cookieOf(response);
      expect(sessionSetCookie(response)).toContain(
        `Max-Age=${30 * 24 * 60 * 60}`,
      );
      await me(cookie).expect(200);
      await me(visitor.cookie).expect(401);
      await expect(sessionsOf(visitor.id)).resolves.toHaveLength(0);
      // El invitado no se borra: sigue recuperable con su código.
      expect((await userRow(visitor.id)).kind).toBe('guest');
      await recover(visitor.recoveryCode).expect(200);
      // La sesión del registro sigue: son dos dispositivos.
      await me(account.cookie).expect(200);
    });

    it('el correo no distingue mayúsculas', async () => {
      const account = await registered();
      await login({
        email: ` ${account.email!.toUpperCase()} `,
        password: PASSWORD,
      }).expect(200);
    });

    it('401 INVALID_CREDENTIALS idéntico con clave mala o correo inexistente', async () => {
      const account = await registered();
      const wrong = await login({
        email: account.email,
        password: 'otra-clave-123',
      }).expect(401);
      const missing = await login({
        email: 'nadie@example.com',
        password: PASSWORD,
      }).expect(401);

      expect(wrong.body).toEqual({
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
        message: INVALID_CREDENTIALS_MESSAGE,
      });
      expect(missing.body).toEqual(wrong.body);
      expect(sessionSetCookie(wrong)).toBeUndefined();
      expect(sessionSetCookie(missing)).toBeUndefined();
    });

    it('400 VALIDATION_ERROR sin contraseña', async () => {
      const response = await login({ email: 'a@example.com' }).expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('guarda argon2id y nunca devuelve el hash', async () => {
      const account = await registered();
      const row = await userRow(account.id);
      expect(row.password_hash).toMatch(/^\$argon2id\$/);
      expect(row.password_hash).not.toContain(PASSWORD);

      const loginBody = (
        await login({ email: account.email, password: PASSWORD }).expect(200)
      ).body as unknown;
      const meBody = (await me(account.cookie).expect(200)).body as unknown;
      for (const body of [loginBody, meBody]) {
        expectNoSecrets(body, PASSWORD, row.password_hash!);
      }
    });
  });

  describe('PATCH /me', () => {
    it('cambia el nombre (recortado)', async () => {
      const account = await guest();
      const response = await patchMe(account.cookie, {
        name: '  Ana María  ',
      }).expect(200);
      expect((response.body as MeDto).name).toBe('Ana María');
      expect(((await me(account.cookie).expect(200)).body as MeDto).name).toBe(
        'Ana María',
      );
    });

    it.each([
      ['un nombre vacío', { name: '   ' }],
      ['un nombre de 1', { name: ' x ' }],
      ['un nombre de 31', { name: 'x'.repeat(31) }],
      ['un body vacío', {}],
    ])('400 VALIDATION_ERROR con %s', async (_label, body) => {
      const account = await guest();
      const response = await patchMe(account.cookie, body).expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    });
  });

  describe('PATCH /me/email', () => {
    it('cambia el correo con la contraseña correcta', async () => {
      const account = await registered();
      const email = nextEmail();
      const response = await patchEmail(account.cookie, {
        email: email.toUpperCase(),
        currentPassword: PASSWORD,
      }).expect(200);
      expect(response.body as MeDto).toMatchObject({
        kind: 'registered',
        email,
      });
      expect((await userRow(account.id)).email).toBe(email);
      await login({ email, password: PASSWORD }).expect(200);
      await login({ email: account.email, password: PASSWORD }).expect(401);
    });

    it('403 WRONG_PASSWORD con otra contraseña', async () => {
      const account = await registered();
      const response = await patchEmail(account.cookie, {
        email: nextEmail(),
        currentPassword: 'otra-clave-123',
      }).expect(403);
      expect(response.body).toMatchObject({ code: 'WRONG_PASSWORD' });
      expect((await userRow(account.id)).email).toBe(account.email);
      // No es un 401: la sesión sigue viva.
      await me(account.cookie).expect(200);
    });

    it('409 EMAIL_TAKEN si el correo es de otro', async () => {
      const other = await registered();
      const account = await registered();
      const response = await patchEmail(account.cookie, {
        email: other.email!.toUpperCase(),
        currentPassword: PASSWORD,
      }).expect(409);
      expect(response.body).toMatchObject({ code: 'EMAIL_TAKEN' });
    });

    it('409 NOT_REGISTERED para un invitado', async () => {
      const visitor = await guest();
      const response = await patchEmail(visitor.cookie, {
        email: nextEmail(),
        currentPassword: PASSWORD,
      }).expect(409);
      expect(response.body).toMatchObject({ code: 'NOT_REGISTERED' });
    });

    it('400 con un correo inválido', async () => {
      const account = await registered();
      await patchEmail(account.cookie, {
        email: 'no-es-correo',
        currentPassword: PASSWORD,
      }).expect(400);
    });
  });

  describe('PATCH /me/password', () => {
    it('cambia la clave, cierra las otras sesiones y deja la actual', async () => {
      const account = await registered();
      const other = await otherSession(account);
      const newPassword = 'otra-clave-nueva';

      await patchPassword(account.cookie, {
        currentPassword: PASSWORD,
        newPassword,
      }).expect(204);

      await me(account.cookie).expect(200);
      await me(other).expect(401);
      await expect(sessionsOf(account.id)).resolves.toHaveLength(1);
      await login({ email: account.email, password: PASSWORD }).expect(401);
      await login({ email: account.email, password: newPassword }).expect(200);
      expect((await userRow(account.id)).password_hash).toMatch(
        /^\$argon2id\$/,
      );
    });

    it('403 WRONG_PASSWORD y no cierra nada', async () => {
      const account = await registered();
      const other = await otherSession(account);
      const response = await patchPassword(account.cookie, {
        currentPassword: 'otra-clave-123',
        newPassword: 'otra-clave-nueva',
      }).expect(403);
      expect(response.body).toMatchObject({ code: 'WRONG_PASSWORD' });
      await me(other).expect(200);
      await login({ email: account.email, password: PASSWORD }).expect(200);
    });

    it('400 con una clave nueva de 7', async () => {
      const account = await registered();
      await patchPassword(account.cookie, {
        currentPassword: PASSWORD,
        newPassword: '1234567',
      }).expect(400);
    });

    it('409 NOT_REGISTERED para un invitado', async () => {
      const visitor = await guest();
      const response = await patchPassword(visitor.cookie, {
        currentPassword: PASSWORD,
        newPassword: 'otra-clave-nueva',
      }).expect(409);
      expect(response.body).toMatchObject({ code: 'NOT_REGISTERED' });
    });
  });

  describe('POST /auth/logout-all', () => {
    it('cierra todas las sesiones y limpia la cookie', async () => {
      const account = await registered();
      const other = await otherSession(account);

      const response = await logoutAll(account.cookie).expect(204);
      expectClearedCookie(response);

      await me(account.cookie).expect(401);
      await me(other).expect(401);
      await expect(sessionsOf(account.id)).resolves.toHaveLength(0);
      await expect(userRow(account.id)).resolves.toBeDefined();
    });

    it('401 sin sesión', async () => {
      await http().post('/api/v1/auth/logout-all').expect(401);
    });
  });

  describe('DELETE /me', () => {
    it('un registrado con su contraseña borra todo su rastro', async () => {
      const account = await registered();
      await seedEverything(account.id, account.cookie);
      const other = await otherSession(account);
      const bystander = await guest();
      await seedEverything(bystander.id, bystander.cookie);
      const bystanderBefore = await referencesTo(bystander.id);
      await expectFullFootprint(account.id);

      const response = await deleteMe(account.cookie, {
        password: PASSWORD,
      }).expect(204);
      expectClearedCookie(response);

      await expectNoFootprint(account.id);
      await me(account.cookie).expect(401);
      await me(other).expect(401);
      await login({ email: account.email, password: PASSWORD }).expect(401);
      // Los datos de otros usuarios no se tocan.
      await expect(referencesTo(bystander.id)).resolves.toEqual(
        bystanderBefore,
      );
      await me(bystander.cookie).expect(200);
    });

    it('un registrado con otra contraseña recibe 403 y no pierde nada', async () => {
      const account = await registered();
      const before = await referencesTo(account.id);
      const response = await deleteMe(account.cookie, {
        password: 'otra-clave-123',
      }).expect(403);
      expect(response.body).toMatchObject({ code: 'WRONG_PASSWORD' });
      await expect(referencesTo(account.id)).resolves.toEqual(before);
      await me(account.cookie).expect(200);
    });

    it('un registrado sin contraseña recibe 400', async () => {
      const account = await registered();
      const response = await deleteMe(account.cookie, {
        confirm: 'BORRAR',
      }).expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      await expect(userRow(account.id)).resolves.toBeDefined();
    });

    it('un invitado con "BORRAR" borra todo su rastro', async () => {
      const visitor = await guest();
      await seedEverything(visitor.id, visitor.cookie);
      await expectFullFootprint(visitor.id);

      const response = await deleteMe(visitor.cookie, {
        confirm: 'BORRAR',
      }).expect(204);
      expectClearedCookie(response);

      await expectNoFootprint(visitor.id);
      await me(visitor.cookie).expect(401);
      await recover(visitor.recoveryCode).expect(401);
    });

    it.each([
      ['"borrar"', { confirm: 'borrar' }],
      ['otro texto', { confirm: 'SI' }],
      ['sin confirmación', {}],
    ])('un invitado con %s recibe 400', async (_label, body) => {
      const visitor = await guest();
      const response = await deleteMe(visitor.cookie, body).expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      await expect(userRow(visitor.id)).resolves.toBeDefined();
      await me(visitor.cookie).expect(200);
    });

    it('401 sin sesión', async () => {
      await http().delete('/api/v1/me').send({ confirm: 'BORRAR' }).expect(401);
    });
  });

  it('documenta las rutas y los DTO en Swagger', async () => {
    const response = await http().get('/api/docs-json').expect(200);
    const document = response.body as {
      paths: Record<
        string,
        Record<string, { responses: Record<string, unknown> }>
      >;
      components: { schemas: Record<string, OpenApiSchema> };
    };
    const { paths } = document;
    const { schemas } = document.components;
    const responses = (path: string, method: string) =>
      Object.keys(paths[path][method].responses).sort();
    const required = (name: string) => schemas[name].required?.sort();
    const properties = (name: string) =>
      Object.keys(schemas[name].properties).sort();

    expect(Object.keys(paths['/api/v1/auth/register'])).toContain('post');
    expect(Object.keys(paths['/api/v1/auth/login'])).toContain('post');
    expect(Object.keys(paths['/api/v1/auth/logout-all'])).toContain('post');
    expect(Object.keys(paths['/api/v1/me'])).toEqual(
      expect.arrayContaining(['get', 'patch', 'delete']),
    );
    expect(Object.keys(paths['/api/v1/me/email'])).toContain('patch');
    expect(Object.keys(paths['/api/v1/me/password'])).toContain('patch');

    expect(responses('/api/v1/auth/register', 'post')).toEqual(
      expect.arrayContaining(['201', '400', '401', '409']),
    );
    expect(responses('/api/v1/auth/login', 'post')).toEqual(
      expect.arrayContaining(['200', '400', '401', '429']),
    );
    expect(responses('/api/v1/auth/logout-all', 'post')).toEqual(
      expect.arrayContaining(['204', '401']),
    );
    expect(responses('/api/v1/me/email', 'patch')).toEqual(
      expect.arrayContaining(['200', '400', '403', '409']),
    );
    expect(responses('/api/v1/me/password', 'patch')).toEqual(
      expect.arrayContaining(['204', '400', '403', '409']),
    );
    expect(responses('/api/v1/me', 'delete')).toEqual(
      expect.arrayContaining(['204', '400', '403']),
    );

    expect(required('RegisterDto')).toEqual(['email', 'password']);
    expect(required('LoginDto')).toEqual(['email', 'password']);
    expect(required('ChangeEmailDto')).toEqual(['currentPassword', 'email']);
    expect(required('ChangePasswordDto')).toEqual([
      'currentPassword',
      'newPassword',
    ]);
    expect(properties('DeleteMeDto')).toEqual(['confirm', 'password']);
    expect(required('DeleteMeDto') ?? []).toEqual([]);
    expect(properties('UpdateMeDto')).toEqual(
      expect.arrayContaining(['cefrLevel', 'name']),
    );
    expect(required('RegisterResponseDto')).toEqual([
      'newAchievements',
      'user',
    ]);
    expect(required('AuthUserDto')).toEqual(['user']);
    expect(properties('MeDto')).toEqual(
      expect.arrayContaining(['email', 'hasRecoveryCode', 'kind', 'name']),
    );
    for (const name of ['MeDto', 'RegisterResponseDto', 'AuthUserDto']) {
      for (const key of properties(name)) {
        expect(key.toLowerCase()).not.toContain('password');
      }
    }
  });
});

describe('Límite de intentos del login (e2e)', () => {
  let app: INestApplication<App>;
  const window = 15 * 60 * 1000;

  beforeAll(async () => {
    app = await createTestApp({
      auth: 'real',
      rateLimits: {
        guest: { max: 1000, windowMs: window },
        recover: { max: 1000, windowMs: window },
        login: { max: 2, windowMs: window },
        defaultUserClaim: { max: 1000, windowMs: window },
        passwordCheck: { max: 1000, windowMs: window },
        register: { max: 1000, windowMs: window },
      },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('responde 429 TOO_MANY_ATTEMPTS con Retry-After', async () => {
    const login = () =>
      request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'nadie@example.com', password: PASSWORD });
    await login().expect(401);
    await login().expect(401);

    const response = await login().expect(429);
    expect(response.body).toMatchObject({
      statusCode: 429,
      code: 'TOO_MANY_ATTEMPTS',
    });
    const retryAfter = Number(response.headers['retry-after']);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(window / 1000);
  });
});
