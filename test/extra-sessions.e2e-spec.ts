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
import type {
  CompleteSessionResponseDto,
  StudySessionDto,
} from '../src/study/dto/study-session.dto.js';
import type { Random } from '../src/study/exercise.rules.js';
import { RANDOM } from '../src/study/random.js';
import type { PlanItem } from '../src/study/session-plan.js';
import { createTestApp } from './setup-e2e.js';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'content');
/** 2026-12-10 10:00 en Bogotá. */
const START = new Date('2026-12-10T15:00:00Z');
/** Con este azar, `shuffle` no cambia el orden: el plan es predecible. */
const IDENTITY: Random = () => 0.999999;
/** Palabras que se agregan a `travel` para tener más de 30 nunca vistas. */
const EXTRA_TRAVEL_WORDS = 30;

/**
 * Sesión extra (ajuste "seguir aprendiendo", S1–S3): palabras nuevas aunque
 * el cupo diario ya esté agotado, y `unseenWords` en el panel.
 */
describe('Sesión extra (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let userId: string;
  const clock = new FakeClock(START);
  /** Tema de cada palabra, por id. */
  let topicOf: Map<string, string>;
  let topics: Record<string, string>;
  let totalWords: number;

  const http = () => request(app.getHttpServer());
  const start = (body?: object) => {
    const req = http().post('/api/v1/study-sessions');
    return body ? req.send(body) : req;
  };
  const complete = async (sessionId: string) =>
    (
      (
        await http()
          .post(`/api/v1/study-sessions/${sessionId}/complete`)
          .expect(200)
      ).body as CompleteSessionResponseDto
    ).summary;
  const dashboard = async () =>
    (await http().get('/api/v1/dashboard').expect(200)).body as DashboardDto;
  const setNewWordsPerDay = (count: number) =>
    dataSource.query('UPDATE users SET new_words_per_day = $1 WHERE id = $2', [
      count,
      userId,
    ]);

  /**
   * Responde bien todos los ejercicios de la sesión. Solo hay ejercicios
   * `choice` (palabras nuevas o en cajas 1–2): la opción correcta se lee del
   * plan guardado.
   */
  async function answerAll(session: StudySessionDto): Promise<void> {
    const [{ plan }] = await dataSource.query<{ plan: PlanItem[] }[]>(
      'SELECT plan FROM study_sessions WHERE id = $1',
      [session.id],
    );
    for (const item of plan) {
      const option = item.options!.find((o) => o.wordId === item.wordId)!;
      await http()
        .post(`/api/v1/study-sessions/${session.id}/answers`)
        .send({ exerciseId: item.exerciseId, answer: option.optionId })
        .expect(201);
    }
  }

  /** Crea, responde y completa una sesión; devuelve la sesión y el resumen. */
  async function study(body?: object) {
    const session = (await start(body).expect(201)).body as StudySessionDto;
    await answerAll(session);
    return { session, summary: await complete(session.id) };
  }

  const wordIds = (session: StudySessionDto) =>
    session.exercises.map((e) => e.word.id);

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
    const topicRows = await dataSource.query<{ id: string; slug: string }[]>(
      'SELECT id, slug FROM topics',
    );
    topics = Object.fromEntries(topicRows.map((t) => [t.slug, t.id]));
    for (let n = 1; n <= EXTRA_TRAVEL_WORDS; n += 1) {
      await dataSource.query(
        `INSERT INTO words (term, meaning_es, example_en, example_es, part_of_speech, cefr_level, topic_id, source)
         VALUES ($1, $2, $3, $4, 'noun', 'B1', $5, 'seed')`,
        [
          `extra${n}`,
          `extra ${n}`,
          `This is {{extra${n}}}.`,
          `Esto es extra ${n}.`,
          topics.travel,
        ],
      );
    }
    const wordRows = await dataSource.query<{ id: string; topic_id: string }[]>(
      'SELECT id, topic_id FROM words',
    );
    topicOf = new Map(wordRows.map((row) => [row.id, row.topic_id]));
    totalWords = wordRows.length;
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE attempts, study_sessions, user_words, user_achievements',
    );
    await dataSource.query(`DELETE FROM users WHERE id <> $1`, [userId]);
    await dataSource.query(
      `UPDATE user_stats SET total_points = 0, game_level = 1, current_streak = 0,
         longest_streak = 0, last_study_on = NULL`,
    );
    await setNewWordsPerDay(10);
    // B2: todas las palabras de los fixtures (A2, B1, B2) están disponibles.
    await dataSource.query(
      `UPDATE users SET cefr_level = 'B2', level_chosen_at = now() WHERE id = $1`,
      [userId],
    );
    clock.set(START);
  });

  afterAll(async () => {
    await app.close();
  });

  it('agotado el cupo diario, daily responde NOTHING_TO_STUDY y extra trae nuevas hasta el tope diario (D4)', async () => {
    const daily = await study({ mode: 'daily' });
    expect(daily.session.exercises).toHaveLength(10);
    // Corte 5.1: el bono diario lo da la primera respuesta, no completar.
    expect(daily.summary.dailyBonus).toBe(0);

    const again = await start({ mode: 'daily' }).expect(409);
    expect(again.body).toMatchObject({
      code: 'NOTHING_TO_STUDY',
      details: { reason: 'up-to-date' },
    });
    // Sin `mode` es `daily`.
    await start().expect(409);

    const first = await study({ mode: 'extra' });
    expect(first.session.exercises).toHaveLength(10);
    expect(first.session.exercises.every((e) => e.isNew)).toBe(true);

    // Tope diario: como mucho `newWordsPerDay` (10) nuevas extra por día.
    const limit = await start({ mode: 'extra' }).expect(409);
    expect(limit.body).toMatchObject({
      code: 'NOTHING_TO_STUDY',
      details: { reason: 'extra-limit' },
    });

    const seen = [daily, first].flatMap(({ session }) => wordIds(session));
    expect(new Set(seen).size).toBe(20);

    // Al día siguiente vuelve a haber cupo y extra.
    clock.advanceDays(1);
    const tomorrow = await study({ mode: 'extra' });
    expect(tomorrow.session.exercises.filter((e) => e.isNew)).toHaveLength(10);
  });

  it('el tope de extra cuenta lo visto en el día: con 14 nuevas hoy, extra trae 6', async () => {
    await setNewWordsPerDay(7);
    await study();
    await study({ mode: 'extra' });
    // 7 del cupo + 7 extra = 14 = 2 × 7: no queda tope.
    await start({ mode: 'extra' }).expect(409);

    await setNewWordsPerDay(10);
    const { session } = await study({ mode: 'extra' });
    expect(session.exercises).toHaveLength(6);
  });

  it('la sesión extra no da el bono diario si ya hubo actividad ese día, pero suma puntos', async () => {
    const daily = await study();
    expect(daily.summary.dailyBonus).toBe(0);
    // 10 aciertos (con dos bonos de racha) más el bono diario de la primera.
    expect((await dashboard()).stats.totalPoints).toBe(
      daily.summary.pointsEarned + 30,
    );
    const before = await dashboard();

    const extra = await study({ mode: 'extra' });
    expect(extra.summary.dailyBonus).toBe(0);
    expect(extra.summary.pointsEarned).toBeGreaterThan(0);

    const after = await dashboard();
    expect(after.stats.totalPoints).toBe(
      before.stats.totalPoints + extra.summary.pointsEarned,
    );
    expect(after.stats.currentStreak).toBe(1);
  });

  it('extra con tema solo trae palabras nuevas del tema', async () => {
    await study({ topicId: topics.travel });

    const { session } = await study({
      mode: 'extra',
      topicId: topics.meetings,
    });
    expect(session.topicId).toBe(topics.meetings);
    expect(session.exercises).toHaveLength(4);
    for (const id of wordIds(session)) {
      expect(topicOf.get(id)).toBe(topics.meetings);
    }

    // El tema quedó sin palabras nunca vistas y no hay repasos pendientes.
    const exhausted = await start({
      mode: 'extra',
      topicId: topics.meetings,
    }).expect(409);
    expect(exhausted.body).toMatchObject({
      code: 'NOTHING_TO_STUDY',
      details: { reason: 'level-exhausted' },
    });
  });

  it('extra trae los repasos pendientes y el total no pasa de 15', async () => {
    // Con cupo 10 y nada visto hoy, el tope de extra (D4) no limita aquí.
    const ids = [...topicOf.keys()].slice(0, 8);
    for (const id of ids) {
      await dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on, first_seen_on, last_reviewed_at)
         VALUES ($1, $2, 1, '2026-12-10', '2026-12-01', now())`,
        [userId, id],
      );
    }

    const session = (await start({ mode: 'extra' }).expect(201))
      .body as StudySessionDto;
    expect(session.exercises).toHaveLength(15);
    expect(session.exercises.filter((e) => !e.isNew)).toHaveLength(8);
    expect(session.exercises.filter((e) => e.isNew)).toHaveLength(7);
  });

  it('extra sin palabras nunca vistas ni repasos: 409 NOTHING_TO_STUDY', async () => {
    await setNewWordsPerDay(totalWords);
    const all = await study();
    expect(all.session.exercises).toHaveLength(15);
    // 15 por sesión: se completan las que quedan con sesiones extra.
    while ((await dashboard()).today.unseenWords > 0) {
      await study({ mode: 'extra' });
    }

    const response = await start({ mode: 'extra' }).expect(409);
    expect(response.body).toMatchObject({
      code: 'NOTHING_TO_STUDY',
      details: { reason: 'level-exhausted' },
    });
  });

  it('con una sesión abierta devuelve esa, sin importar el modo', async () => {
    const open = (await start({ mode: 'daily' }).expect(201))
      .body as StudySessionDto;

    const extra = await start({ mode: 'extra' }).expect(200);
    expect((extra.body as StudySessionDto).id).toBe(open.id);
  });

  it.each([['otro'], [''], [1], ['EXTRA']])(
    'mode inválido %p: 400 VALIDATION_ERROR',
    async (mode) => {
      const response = await start({ mode }).expect(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ field: 'mode' }],
      });
    },
  );

  it('el panel cuenta las palabras nunca vistas, sin cupo ni tema', async () => {
    await setNewWordsPerDay(5);
    await expect(dashboard()).resolves.toMatchObject({
      today: { newWordsAvailable: 5, unseenWords: totalWords },
    });

    await study({ topicId: topics.travel });
    await study({ mode: 'extra', topicId: topics.meetings });
    // 5 de travel por el cupo y las 4 de meetings en la extra.
    await expect(dashboard()).resolves.toMatchObject({
      today: { newWordsAvailable: 0, unseenWords: totalWords - 9 },
      vocabulary: { total: totalWords, started: 9 },
    });
  });

  it('Swagger documenta mode como enum opcional con valor por defecto', async () => {
    const response = await http().get('/api/docs-json').expect(200);
    const document = response.body as {
      components: {
        schemas: Record<
          string,
          {
            properties: Record<string, Record<string, unknown>>;
            required?: string[];
          }
        >;
      };
    };
    const schema = document.components.schemas.CreateStudySessionDto;

    expect(schema.properties.mode).toMatchObject({
      type: 'string',
      enum: ['daily', 'extra', 'challenge'],
      default: 'daily',
    });
    expect(schema.required ?? []).not.toContain('mode');
  });
});
