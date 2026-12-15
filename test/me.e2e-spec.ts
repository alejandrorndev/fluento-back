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
      `UPDATE users SET cefr_level = 'B1', level_chosen_at = NULL,
         new_words_per_day = 10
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
      name: 'Estudiante',
      cefrLevel: 'A1',
      levelChosen: true,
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
      name: 'Estudiante',
      cefrLevel: 'B2',
      levelChosen: true,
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
    ['una propiedad no admitida', { cefrLevel: 'A1', name: 'Otro' }],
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

  it('un usuario A1 empieza con palabras A1 y, agotadas, sigue con A2', async () => {
    await http().patch('/api/v1/me').send({ cefrLevel: 'A1' }).expect(200);

    await setNewWordsPerDay(2);
    expect(newWordLevels(await start())).toEqual(['A1', 'A1']);

    await dataSource.query('TRUNCATE attempts, study_sessions, user_words');
    await setNewWordsPerDay(4);
    expect(newWordLevels(await start())).toEqual(['A1', 'A1', 'A2', 'A2']);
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

    expect(schemas.UpdateMeDto.required).toEqual(['cefrLevel']);
    expect(schemas.UpdateMeDto.properties.cefrLevel).toMatchObject({
      type: 'string',
      enum: ['A1', 'A2', 'B1', 'B2'],
    });
    expect(schemas.MeDto.required?.sort()).toEqual(
      ['cefrLevel', 'levelChosen', 'name'].sort(),
    );
    expect(schemas.MeDto.properties.levelChosen).toMatchObject({
      type: 'boolean',
    });
    expect(schemas.DashboardUserDto.required?.sort()).toEqual(
      ['cefrLevel', 'levelChosen', 'name'].sort(),
    );
    expect(schemas.DashboardUserDto.properties.levelChosen).toMatchObject({
      type: 'boolean',
    });
  });
});
