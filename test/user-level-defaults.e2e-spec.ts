import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource, type QueryRunner } from 'typeorm';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import { USER_LEVEL_DEFAULTS_DATA_SQL } from '../src/migrations/1797040000000-UserLevelDefaults.js';
import { runSeed } from '../src/seed/run-seed.js';
import { createTestApp } from './setup-e2e.js';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'content');

/**
 * Corrección de datos de la migración `UserLevelDefaults` (D1). Corre su SQL
 * sobre usuarios sembrados dentro de una transacción que se deshace al final,
 * para no tocar al resto de la base de pruebas.
 */
describe('Migración UserLevelDefaults: corrección de datos (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let runner: QueryRunner;

  beforeAll(async () => {
    app = await createTestApp();
    dataSource = app.get(DataSource);
    const userId = app.get<AppConfigType>(appConfig.KEY).defaultUserId;
    await dataSource.query('TRUNCATE words, topics, users CASCADE');
    await runSeed(dataSource, { contentDir: FIXTURES, defaultUserId: userId });
  });

  beforeEach(async () => {
    runner = dataSource.createQueryRunner();
    await runner.startTransaction();
  });

  afterEach(async () => {
    await runner.rollbackTransaction();
    await runner.release();
  });

  afterAll(async () => {
    await app.close();
  });

  /** `QueryRunner.query` no es genérico: tipa el resultado. */
  const q = <T = unknown>(sql: string, params?: unknown[]): Promise<T> =>
    runner.query(sql, params) as Promise<T>;
  const createUser = async (
    name: string,
    level: string,
    chosen: boolean,
  ): Promise<string> => {
    const [{ id }] = await q<{ id: string }[]>(
      `INSERT INTO users (name, timezone, cefr_level, new_words_per_day,
         level_chosen_at, level_source)
       VALUES ($1, 'America/Bogota', $2, 10, $3, NULL) RETURNING id`,
      [name, level, chosen ? new Date('2026-12-01T00:00:00Z') : null],
    );
    return id;
  };
  const startWord = (userId: string, term: string) =>
    q(
      `INSERT INTO user_words (user_id, word_id, box, next_review_on,
         first_seen_on, last_reviewed_at)
       SELECT $1, id, 2, '2026-12-10', '2026-12-01', now() FROM words
       WHERE term = $2`,
      [userId, term],
    );
  const ownWord = async (userId: string, level: string) => {
    const [{ id }] = await q<{ id: string }[]>(
      `INSERT INTO words (term, meaning_es, example_en, example_es,
         part_of_speech, cefr_level, topic_id, source, created_by)
       SELECT 'serendipity', 'casualidad', 'Pure {{serendipity}}.',
         'Pura casualidad.', 'noun', $2, topic_id, 'user', $1
       FROM words WHERE term = 'luggage'
       RETURNING id`,
      [userId, level],
    );
    await q(
      `INSERT INTO user_words (user_id, word_id, box, next_review_on,
         first_seen_on, last_reviewed_at)
       VALUES ($1, $2, 2, '2026-12-10', '2026-12-01', now())`,
      [userId, id],
    );
  };
  const migrateData = async () => {
    for (const sql of USER_LEVEL_DEFAULTS_DATA_SQL) {
      await q(sql);
    }
  };
  const levelOf = async (userId: string) => {
    const [row] = await q<
      { cefr_level: string; level_source: string | null }[]
    >('SELECT cefr_level, level_source FROM users WHERE id = $1', [userId]);
    return row;
  };

  it('sin elegir y sin palabras por encima de A2 → A1 (default)', async () => {
    const empty = await createUser('Sin palabras', 'B1', false);
    const onlyA2 = await createUser('Solo A2', 'B1', false);
    await startWord(onlyA2, 'luggage');

    await migrateData();

    await expect(levelOf(empty)).resolves.toEqual({
      cefr_level: 'A1',
      level_source: 'default',
    });
    await expect(levelOf(onlyA2)).resolves.toEqual({
      cefr_level: 'A1',
      level_source: 'default',
    });
  });

  it('sin elegir y con una palabra B1 empezada → conserva su nivel (default)', async () => {
    const started = await createUser('Con B1', 'B1', false);
    await startWord(started, 'postpone');

    await migrateData();

    await expect(levelOf(started)).resolves.toEqual({
      cefr_level: 'B1',
      level_source: 'default',
    });
  });

  it('una palabra propia B1 no cuenta: las propias nunca quedan en pausa', async () => {
    const own = await createUser('Propia', 'B1', false);
    await ownWord(own, 'B1');

    await migrateData();

    await expect(levelOf(own)).resolves.toEqual({
      cefr_level: 'A1',
      level_source: 'default',
    });
  });

  it('quien eligió nivel lo conserva → manual', async () => {
    const chosen = await createUser('Eligió', 'B2', true);

    await migrateData();

    await expect(levelOf(chosen)).resolves.toEqual({
      cefr_level: 'B2',
      level_source: 'manual',
    });
  });

  it('cefr_level tiene DEFAULT A1', async () => {
    const [{ id }] = await q<{ id: string }[]>(
      `INSERT INTO users (name, timezone, new_words_per_day)
       VALUES ('Nuevo', 'America/Bogota', 10) RETURNING id`,
    );

    await expect(levelOf(id)).resolves.toEqual({
      cefr_level: 'A1',
      level_source: null,
    });
  });
});
