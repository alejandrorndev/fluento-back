import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import { ensureDefaultUser } from '../src/users/default-user.js';
import { createTestApp, sessionCookie } from './setup-e2e.js';

/**
 * Revisión de seguridad del corte 14: formato del código, tope global de
 * códigos fallidos, límite de "Continuar como …", regenerar el código cierra
 * las otras sesiones y el borrado en cascada de las palabras propias.
 */
describe('Auth: endurecimiento (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let defaultUserId: string;
  const window = 60 * 60 * 1000;

  const http = () => request(app.getHttpServer());
  const guest = async (name = 'Ana') => {
    const response = await http()
      .post('/api/v1/auth/guest')
      .send({ name })
      .expect(201);
    return {
      cookie: sessionCookie(response),
      code: (response.body as { recoveryCode: string }).recoveryCode,
    };
  };
  const me = (cookie: string) => http().get('/api/v1/me').set('Cookie', cookie);

  beforeAll(async () => {
    app = await createTestApp({
      auth: 'real',
      // Solo estas reglas; las demás rutas no limitan.
      rateLimits: {
        recoverFailuresGlobal: { max: 2, windowMs: window },
        defaultUserClaim: { max: 1, windowMs: window },
      },
    });
    dataSource = app.get(DataSource);
    defaultUserId = app.get<AppConfigType>(appConfig.KEY).defaultUserId;
    await dataSource.query('TRUNCATE words, topics, users CASCADE');
    await ensureDefaultUser(dataSource.manager, defaultUserId);
  });

  afterAll(async () => {
    await dataSource.query('TRUNCATE users CASCADE');
    await app.close();
  });

  it('el código es palabra-palabra-palabra-NNNN y sirve varias veces', async () => {
    const { code } = await guest();

    expect(code).toMatch(/^[a-z]+-[a-z]+-[a-z]+-\d{4}$/);
    await http().post('/api/v1/auth/recover').send({ code }).expect(200);
    await http()
      .post('/api/v1/auth/recover')
      .send({ code: code.toUpperCase().replaceAll('-', ' ') })
      .expect(200);
  });

  it('"Continuar como …" tiene límite de intentos', async () => {
    await http().post('/api/v1/auth/default-user/claim').expect(200);
    const response = await http()
      .post('/api/v1/auth/default-user/claim')
      .expect(429);

    expect(response.body).toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
  });

  it('regenerar el código cierra las otras sesiones y deja la actual', async () => {
    const first = await guest('Caro');
    const second = sessionCookie(
      await http()
        .post('/api/v1/auth/recover')
        .send({ code: first.code })
        .expect(200),
    );

    const response = await http()
      .post('/api/v1/me/recovery-code')
      .set('Cookie', first.cookie)
      .expect(201);
    const newCode = (response.body as { recoveryCode: string }).recoveryCode;

    expect(newCode).not.toBe(first.code);
    await me(first.cookie).expect(200);
    await me(second).expect(401);
  });

  it('borrar un usuario borra en cascada sus sesiones y sus palabras propias', async () => {
    const { cookie } = await guest('Dani');
    const body = (await me(cookie).expect(200)).body as { name: string };
    expect(body.name).toBe('Dani');
    const [{ id }] = await dataSource.query<{ id: string }[]>(
      `SELECT id FROM users WHERE name = 'Dani'`,
    );
    await dataSource.query(
      `INSERT INTO topics (slug, name, category) VALUES ('t-sec', 'T', 'general')
       ON CONFLICT (slug) DO NOTHING`,
    );
    await dataSource.query(
      `INSERT INTO words (term, meaning_es, example_en, example_es,
         part_of_speech, cefr_level, topic_id, source, created_by)
       SELECT 'mine', 'mía', 'It is {{mine}}.', 'Es mía.', 'noun', 'B1', id,
         'user', $1
       FROM topics WHERE slug = 't-sec'`,
      [id],
    );

    await dataSource.query('DELETE FROM users WHERE id = $1', [id]);

    await expect(
      dataSource.query(`SELECT 1 FROM words WHERE created_by = $1`, [id]),
    ).resolves.toEqual([]);
    await expect(
      dataSource.query(`SELECT 1 FROM sessions WHERE user_id = $1`, [id]),
    ).resolves.toEqual([]);
    await me(cookie).expect(401);
  });

  // Va al final: agota el tope global de `recover` para el resto del archivo.
  it('el tope global de códigos fallidos responde 429 incluso con un código válido', async () => {
    const { code } = await guest('Beto');
    const wrong = 'zzz-zzz-zzz-0000';

    for (let i = 0; i < 2; i++) {
      await http()
        .post('/api/v1/auth/recover')
        .send({ code: wrong })
        .expect(401);
    }
    const blocked = await http()
      .post('/api/v1/auth/recover')
      .send({ code })
      .expect(429);

    expect(blocked.body).toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });
});
