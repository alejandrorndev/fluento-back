import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { CLOCK } from '../src/common/clock/clock.js';
import { FakeClock } from '../src/common/clock/testing/fake-clock.js';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import type { DashboardDto } from '../src/progress/dto/dashboard.dto.js';
import { runSeed } from '../src/seed/run-seed.js';
import type { StudySessionDto } from '../src/study/dto/study-session.dto.js';
import type { Random } from '../src/study/exercise.rules.js';
import { RANDOM } from '../src/study/random.js';
import { createTestApp } from './setup-e2e.js';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'content');
/** 2026-12-10 10:00 en Bogotá (UTC-5). */
const START = new Date('2026-12-10T15:00:00Z');
const IDENTITY: Random = () => 0.999999;
/**
 * El usuario fijo de las e2e: invitado, sin correo ni código. Los usuarios
 * nuevos empiezan en A1; esta suite lo fija en B1 sin elegir (beforeEach).
 */
const ME = {
  name: 'Estudiante',
  cefrLevel: 'B1',
  levelChosen: false,
  levelSource: 'default',
  levelChosenAt: null,
  kind: 'guest',
  email: null,
  hasRecoveryCode: false,
};

interface OpenApiSchema {
  type?: string;
  properties: Record<string, Record<string, unknown>>;
  required?: string[];
}

describe('Nivel del usuario: PATCH /me (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let userId: string;
  const clock = new FakeClock(START);

  const http = () => request(app.getHttpServer());
  const dashboard = async (): Promise<DashboardDto> =>
    (await http().get('/api/v1/dashboard').expect(200)).body as DashboardDto;
  const start = async (): Promise<StudySessionDto> =>
    (await http().post('/api/v1/study-sessions').expect(201))
      .body as StudySessionDto;
  const newWordLevels = (session: StudySessionDto): string[] =>
    session.exercises
      .filter((e) => e.isNew && !e.isRetry)
      .map((e) => e.word.cefrLevel)
      .sort();
  const userRow = async () => {
    const [row] = await dataSource.query<
      { cefr_level: string; level_chosen_at: Date | null }[]
    >('SELECT cefr_level, level_chosen_at FROM users WHERE id = $1', [userId]);
    return row;
  };
  const setNewWordsPerDay = (count: number) =>
    dataSource.query('UPDATE users SET new_words_per_day = $1 WHERE id = $2', [
      count,
      userId,
    ]);

  beforeAll(async () => {
    app = await createTestApp((builder) =>
      builder
        .overrideProvider(CLOCK)
        .useValue(clock)
        .overrideProvider(RANDOM)
        .useValue(IDENTITY),
    );
    dataSource = app.get(DataSource);
    userId = app.get<AppConfigType>(appConfig.KEY).defaultUserId;
    await dataSource.query('TRUNCATE words, topics, users CASCADE');
    await runSeed(dataSource, { contentDir: FIXTURES, defaultUserId: userId });
    // El contenido de prueba no tiene A1: se agregan dos palabras a "travel".
    for (const [term, meaning] of [
      ['bag', 'bolso'],
      ['hotel', 'hotel'],
    ]) {
      await dataSource.query(
        `INSERT INTO words (term, meaning_es, example_en, example_es,
           part_of_speech, cefr_level, topic_id, source)
         SELECT $1, $2, 'I have a {{' || $1 || '}}.', 'Tengo un ' || $2 || '.',
           'noun', 'A1', topic_id, source
         FROM words WHERE term = 'luggage'`,
        [term, meaning],
      );
    }
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE attempts, study_sessions, user_words, user_achievements',
    );
    await dataSource.query(
      `UPDATE users SET name = 'Estudiante', cefr_level = 'B1',
         level_chosen_at = NULL, level_source = 'default',
         level_up_dismissed_at = NULL, new_words_per_day = 10
       WHERE id = $1`,
      [userId],
    );
    clock.set(START);
  });

  afterAll(async () => {
    await dataSource.query(`DELETE FROM words WHERE cefr_level = 'A1'`);
    await app.close();
  });

  it('elegir nivel lo guarda con la hora del reloj y el panel pasa a levelChosen true', async () => {
    await expect(dashboard()).resolves.toMatchObject({
      user: { name: 'Estudiante', cefrLevel: 'B1', levelChosen: false },
    });

    const response = await http()
      .patch('/api/v1/me')
      .send({ cefrLevel: 'A1' })
      .expect(200);

    expect(response.body).toEqual({
      ...ME,
      cefrLevel: 'A1',
      levelChosen: true,
      levelSource: 'manual',
      levelChosenAt: START.toISOString(),
    });
    await expect(userRow()).resolves.toEqual({
      cefr_level: 'A1',
      level_chosen_at: START,
    });
    await expect(dashboard()).resolves.toMatchObject({
      user: { name: 'Estudiante', cefrLevel: 'A1', levelChosen: true },
    });
  });

  it('se puede cambiar de nivel después', async () => {
    await http().patch('/api/v1/me').send({ cefrLevel: 'A1' }).expect(200);
    clock.advanceDays(3);

    const response = await http()
      .patch('/api/v1/me')
      .send({ cefrLevel: 'B2' })
      .expect(200);

    expect(response.body).toEqual({
      ...ME,
      cefrLevel: 'B2',
      levelChosen: true,
      levelSource: 'manual',
      levelChosenAt: '2026-12-13T15:00:00.000Z',
    });
    await expect(userRow()).resolves.toEqual({
      cefr_level: 'B2',
      level_chosen_at: new Date('2026-12-13T15:00:00Z'),
    });
  });

  it.each([
    ['un nivel sin contenido', { cefrLevel: 'C1' }],
    ['minúsculas', { cefrLevel: 'a1' }],
    ['un número', { cefrLevel: 1 }],
    ['sin nivel', {}],
    ['una propiedad no admitida', { cefrLevel: 'A1', kind: 'registered' }],
    ['un nombre de una letra', { name: 'A' }],
    ['un nombre nulo', { name: null }],
  ])(
    'rechaza %s con 400 VALIDATION_ERROR sin cambiar nada',
    async (_, body) => {
      const response = await http().patch('/api/v1/me').send(body).expect(400);

      expect(response.body).toMatchObject({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
      });
      await expect(userRow()).resolves.toEqual({
        cefr_level: 'B1',
        level_chosen_at: null,
      });
    },
  );

  it('PATCH /me con name cambia solo el nombre (recortado), sin elegir nivel', async () => {
    const response = await http()
      .patch('/api/v1/me')
      .send({ name: '  Ana  ' })
      .expect(200);

    expect(response.body).toEqual({ ...ME, name: 'Ana' });
    await expect(userRow()).resolves.toEqual({
      cefr_level: 'B1',
      level_chosen_at: null,
    });
    const [{ name }] = await dataSource.query<{ name: string }[]>(
      'SELECT name FROM users WHERE id = $1',
      [userId],
    );
    expect(name).toBe('Ana');
  });

  it('GET /me devuelve el usuario con kind, email y hasRecoveryCode', async () => {
    const response = await http().get('/api/v1/me').expect(200);

    expect(response.body).toEqual(ME);
  });

  it('PATCH /me cambia el nombre (recortado) sin tocar el nivel', async () => {
    const response = await http()
      .patch('/api/v1/me')
      .send({ name: '  Ana María  ' })
      .expect(200);

    expect(response.body).toEqual({ ...ME, name: 'Ana María' });
    await expect(dashboard()).resolves.toMatchObject({
      user: { name: 'Ana María', cefrLevel: 'B1', levelChosen: false },
    });
    await expect(userRow()).resolves.toEqual({
      cefr_level: 'B1',
      level_chosen_at: null,
    });
  });

  it('PATCH /me acepta nombre y nivel a la vez', async () => {
    const response = await http()
      .patch('/api/v1/me')
      .send({ name: 'Al', cefrLevel: 'A2' })
      .expect(200);

    expect(response.body).toEqual({
      ...ME,
      name: 'Al',
      cefrLevel: 'A2',
      levelChosen: true,
      levelSource: 'manual',
      levelChosenAt: START.toISOString(),
    });
  });

  it.each([
    ['vacío', ''],
    ['de un carácter tras recortar', '  a  '],
    ['de 31 caracteres', 'a'.repeat(31)],
    ['que no es texto', 7],
  ])('rechaza un nombre %s con 400 VALIDATION_ERROR', async (_, name) => {
    const response = await http()
      .patch('/api/v1/me')
      .send({ name })
      .expect(400);

    expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(http().get('/api/v1/me').expect(200)).resolves.toMatchObject({
      body: { name: 'Estudiante' },
    });
  });

  // Fase 7 (regla de nivel): un A1 nunca recibe palabras nuevas de A2 o más,
  // aunque ya no le queden de A1.
  it('un usuario A1 solo recibe palabras nuevas A1, aunque se agoten', async () => {
    await http().patch('/api/v1/me').send({ cefrLevel: 'A1' }).expect(200);

    await setNewWordsPerDay(2);
    expect(newWordLevels(await start())).toEqual(['A1', 'A1']);

    await dataSource.query('TRUNCATE attempts, study_sessions, user_words');
    await setNewWordsPerDay(4);
    expect(newWordLevels(await start())).toEqual(['A1', 'A1']);
  });

  it('cambiar de nivel no altera la sesión abierta; aplica a la siguiente', async () => {
    await http().patch('/api/v1/me').send({ cefrLevel: 'A1' }).expect(200);
    await setNewWordsPerDay(2);
    const open = await start();
    expect(newWordLevels(open)).toEqual(['A1', 'A1']);

    await http().patch('/api/v1/me').send({ cefrLevel: 'B1' }).expect(200);

    // Con una sesión abierta, POST la devuelve tal cual (200).
    const again = (await http().post('/api/v1/study-sessions').expect(200))
      .body as StudySessionDto;
    expect(again.id).toBe(open.id);
    expect(newWordLevels(again)).toEqual(['A1', 'A1']);

    await dataSource.query('TRUNCATE attempts, study_sessions, user_words');
    expect(newWordLevels(await start())).toEqual(['B1', 'B1']);
  });

  it('POST /me/level-up/dismiss responde 204 y guarda la hora sin cambiar el nivel', async () => {
    await http().post('/api/v1/me/level-up/dismiss').expect(204, '');

    const [row] = await dataSource.query<
      {
        level_up_dismissed_at: Date | null;
        cefr_level: string;
        level_source: string;
      }[]
    >(
      'SELECT level_up_dismissed_at, cefr_level, level_source FROM users WHERE id = $1',
      [userId],
    );
    expect(row).toEqual({
      level_up_dismissed_at: START,
      cefr_level: 'B1',
      level_source: 'default',
    });
    await expect(http().get('/api/v1/me').expect(200)).resolves.toMatchObject({
      body: ME,
    });
  });

  describe('volver de la pausa (D3)', () => {
    const wordRows = async () =>
      dataSource.query<{ term: string; box: number; next: string }[]>(
        `SELECT w.term, uw.box, uw.next_review_on::text AS next
         FROM user_words uw JOIN words w ON w.id = uw.word_id
         WHERE uw.user_id = $1 ORDER BY w.term`,
        [userId],
      );
    const startWord = (term: string, box: number, nextReviewOn: string) =>
      dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on,
           first_seen_on, last_reviewed_at)
         SELECT $1, id, $3, $4, '2026-11-01', now() FROM words
         WHERE term = $2 AND source = 'seed'`,
        [userId, term, box, nextReviewOn],
      );

    beforeEach(async () => {
      await dataSource.query(
        `UPDATE users SET cefr_level = 'A1', level_chosen_at = now(),
           level_source = 'manual' WHERE id = $1`,
        [userId],
      );
    });

    it('al subir reparte las vencidas que vuelven y baja una caja a las muy atrasadas', async () => {
      // A1 → A2: vuelve B1 (el nuevo reto). A2 era el reto de A1 y ya se
      // repasaba; B2 sigue dos niveles por encima (en pausa).
      await startWord('postpone', 3, '2026-11-20'); // B1, 20 días > 2×4: baja
      await startWord('agenda', 2, '2026-12-09'); // B1, vencida 1 día
      await startWord('book', 4, '2026-12-15'); // B1, aún no vence
      await startWord('follow up', 3, '2026-11-20'); // B2, sigue en pausa
      await startWord('late', 2, '2026-11-20'); // A2, era reto: no se toca

      const response = await http()
        .patch('/api/v1/me')
        .send({ cefrLevel: 'A2' })
        .expect(200);

      expect(response.body).toMatchObject({
        cefrLevel: 'A2',
        levelSource: 'manual',
      });
      await expect(wordRows()).resolves.toEqual([
        { term: 'agenda', box: 2, next: '2026-12-10' },
        { term: 'book', box: 4, next: '2026-12-15' },
        { term: 'follow up', box: 3, next: '2026-11-20' },
        { term: 'late', box: 2, next: '2026-11-20' },
        { term: 'postpone', box: 2, next: '2026-12-10' },
      ]);
    });

    it('al subir dos niveles vuelven los dos niveles que salen de la pausa', async () => {
      await startWord('postpone', 3, '2026-11-20'); // B1: vuelve y baja
      await startWord('follow up', 3, '2026-11-20'); // B2: vuelve y baja
      await startWord('late', 2, '2026-11-20'); // A2, era reto: no se toca

      await http().patch('/api/v1/me').send({ cefrLevel: 'B1' }).expect(200);

      await expect(wordRows()).resolves.toEqual([
        { term: 'follow up', box: 2, next: '2026-12-10' },
        { term: 'late', box: 2, next: '2026-11-20' },
        { term: 'postpone', box: 2, next: '2026-12-10' },
      ]);
    });

    it('al bajar no toca user_words', async () => {
      await dataSource.query(
        `UPDATE users SET cefr_level = 'B2' WHERE id = $1`,
        [userId],
      );
      await startWord('postpone', 3, '2026-11-20');
      await startWord('follow up', 5, '2026-12-01');

      await http().patch('/api/v1/me').send({ cefrLevel: 'A2' }).expect(200);

      await expect(wordRows()).resolves.toEqual([
        { term: 'follow up', box: 5, next: '2026-12-01' },
        { term: 'postpone', box: 3, next: '2026-11-20' },
      ]);
    });
  });

  it('Swagger documenta PATCH /me, UpdateMeDto, MeDto y levelChosen del panel', async () => {
    const response = await http().get('/api/docs-json').expect(200);
    const document = response.body as {
      paths: Record<
        string,
        Record<
          string,
          {
            requestBody?: unknown;
            responses: Record<string, unknown>;
          }
        >
      >;
      components: { schemas: Record<string, OpenApiSchema> };
    };
    const { schemas } = document.components;

    const patch = document.paths['/api/v1/me']?.patch;
    expect(patch).toBeDefined();
    expect(patch.requestBody).toMatchObject({
      required: true,
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/UpdateMeDto' },
        },
      },
    });
    expect(patch.responses['200']).toMatchObject({
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/MeDto' },
        },
      },
    });
    expect(Object.keys(patch.responses).sort()).toEqual(['200', '400', '500']);

    // Corte 15: `name` y `cefrLevel` son opcionales; al menos uno.
    expect(schemas.UpdateMeDto.required ?? []).toEqual([]);
    expect(schemas.UpdateMeDto.properties.name).toMatchObject({
      type: 'string',
      minLength: 2,
      maxLength: 30,
    });
    expect(schemas.UpdateMeDto.properties.cefrLevel).toMatchObject({
      type: 'string',
      enum: ['A1', 'A2', 'B1', 'B2'],
    });
    expect(schemas.MeDto.required?.sort()).toEqual(
      [
        'cefrLevel',
        'email',
        'hasRecoveryCode',
        'kind',
        'levelChosen',
        'levelChosenAt',
        'levelSource',
        'name',
      ].sort(),
    );
    expect(schemas.MeDto.properties.levelSource).toMatchObject({
      allOf: [{ $ref: '#/components/schemas/LevelSource' }],
    });
    expect(schemas.LevelSource).toMatchObject({
      type: 'string',
      enum: ['default', 'manual', 'placement'],
    });
    expect(schemas.MeDto.properties.levelChosenAt).toMatchObject({
      type: 'string',
      format: 'date-time',
      nullable: true,
    });
    const dismiss = document.paths['/api/v1/me/level-up/dismiss']?.post;
    expect(dismiss).toBeDefined();
    expect(Object.keys(dismiss.responses).sort()).toEqual(['204', '401']);
    expect(schemas.MeDto.properties.kind).toMatchObject({
      allOf: [{ $ref: '#/components/schemas/UserKind' }],
    });
    expect(schemas.UserKind).toMatchObject({
      type: 'string',
      enum: ['guest', 'registered'],
    });
    expect(schemas.MeDto.properties.email).toMatchObject({
      type: 'string',
      nullable: true,
    });
    expect(schemas.MeDto.properties.hasRecoveryCode).toMatchObject({
      type: 'boolean',
    });
    expect(schemas.MeDto.properties.levelChosen).toMatchObject({
      type: 'boolean',
    });
    expect(schemas.DashboardUserDto.required?.sort()).toEqual(
      ['cefrLevel', 'levelChosen', 'levelSource', 'name'].sort(),
    );
    expect(schemas.DashboardUserDto.properties.levelChosen).toMatchObject({
      type: 'boolean',
    });
  });
});
