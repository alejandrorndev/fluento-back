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
import { markerText } from '../src/content/example-text.js';
import type { MeStatsDto } from '../src/gamification/dto/stats.dto.js';
import { USER_STATS_MISSING_MESSAGE } from '../src/gamification/gamification.errors.js';
import { UserStats1796922577635 } from '../src/migrations/1796922577635-UserStats.js';
import { runSeed } from '../src/seed/run-seed.js';
import type {
  AnswerResultDto,
  CompleteSessionResponseDto,
  ExerciseDto,
  SessionSummaryDto,
  StudySessionDto,
} from '../src/study/dto/study-session.dto.js';
import type { Random } from '../src/study/exercise.rules.js';
import { RANDOM } from '../src/study/random.js';
import type { PlanItem } from '../src/study/session-plan.js';
import { createTestApp } from './setup-e2e.js';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'content');
/** 2026-12-10 10:00 en Bogotá (UTC-5). */
const START = new Date('2026-12-10T15:00:00Z');
/** Con este azar, `shuffle` no cambia el orden: el plan es predecible. */
const IDENTITY: Random = () => 0.999999;

interface StatsRow {
  total_points: number;
  game_level: number;
  current_streak: number;
  longest_streak: number;
  last_study_on: string | null;
}

describe('Juego: puntos, nivel y racha (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let userId: string;
  const clock = new FakeClock(START);
  let examples: Map<string, string>;
  let topics: Record<string, string>;

  const http = () => request(app.getHttpServer());
  const start = (body?: object) => {
    const req = http().post('/api/v1/study-sessions');
    return body ? req.send(body) : req;
  };
  const answer = (sessionId: string, exerciseId: string, value: string) =>
    http()
      .post(`/api/v1/study-sessions/${sessionId}/answers`)
      .send({ exerciseId, answer: value });
  const complete = async (sessionId: string): Promise<SessionSummaryDto> => {
    const response = await http()
      .post(`/api/v1/study-sessions/${sessionId}/complete`)
      .expect(200);
    return (response.body as CompleteSessionResponseDto).summary;
  };
  const getSession = async (sessionId: string): Promise<StudySessionDto> =>
    (await http().get(`/api/v1/study-sessions/${sessionId}`).expect(200))
      .body as StudySessionDto;
  const meStats = async (): Promise<MeStatsDto> =>
    (await http().get('/api/v1/me/stats').expect(200)).body as MeStatsDto;
  const statsRow = async (): Promise<StatsRow> => {
    const [row] = await dataSource.query<StatsRow[]>(
      `SELECT total_points, game_level, current_streak, longest_streak,
         last_study_on::text AS last_study_on
       FROM user_stats WHERE user_id = $1`,
      [userId],
    );
    return row;
  };
  const setStats = (patch: Partial<StatsRow>) =>
    dataSource.query(
      `UPDATE user_stats SET total_points = $2, game_level = $3,
         current_streak = $4, longest_streak = $5, last_study_on = $6
       WHERE user_id = $1`,
      [
        userId,
        patch.total_points ?? 0,
        patch.game_level ?? 1,
        patch.current_streak ?? 0,
        patch.longest_streak ?? 0,
        patch.last_study_on ?? null,
      ],
    );
  const setNewWordsPerDay = (count: number) =>
    dataSource.query('UPDATE users SET new_words_per_day = $1 WHERE id = $2', [
      count,
      userId,
    ]);

  /** Respuesta correcta; la opción correcta se lee del plan guardado. */
  const rightAnswer = async (
    sessionId: string,
    exercise: ExerciseDto,
  ): Promise<string> => {
    if (exercise.type === 'write') {
      return markerText(examples.get(exercise.word.id)!)!;
    }
    const [{ plan }] = await dataSource.query<{ plan: PlanItem[] }[]>(
      'SELECT plan FROM study_sessions WHERE id = $1',
      [sessionId],
    );
    const item = plan.find((i) => i.exerciseId === exercise.exerciseId)!;
    return item.options!.find((o) => o.wordId === item.wordId)!.optionId;
  };

  /** Responde bien todos los ejercicios pendientes. */
  async function answerAll(session: StudySessionDto): Promise<void> {
    for (const exercise of session.exercises.filter((e) => !e.answered)) {
      await answer(
        session.id,
        exercise.exerciseId,
        await rightAnswer(session.id, exercise),
      ).expect(201);
    }
  }

  /** Empieza una sesión, la responde bien y la completa. */
  async function studySession(body?: object): Promise<SessionSummaryDto> {
    const session = (await start(body).expect(201)).body as StudySessionDto;
    await answerAll(session);
    return complete(session.id);
  }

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
    const rows = await dataSource.query<{ id: string; example_en: string }[]>(
      'SELECT id, example_en FROM words',
    );
    examples = new Map(rows.map((row) => [row.id, row.example_en]));
    const topicRows = await dataSource.query<{ id: string; slug: string }[]>(
      'SELECT id, slug FROM topics',
    );
    topics = Object.fromEntries(topicRows.map((t) => [t.slug, t.id]));
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE attempts, study_sessions, user_words, user_achievements',
    );
    await dataSource.query(`DELETE FROM users WHERE id <> $1`, [userId]);
    await setStats({});
    await setNewWordsPerDay(10);
    clock.set(START);
  });

  afterAll(async () => {
    await app.close();
  });

  it('aplica la migración UserStats', async () => {
    await expect(dataSource.showMigrations()).resolves.toBe(false);
    const applied = await dataSource.query<{ name: string }[]>(
      'SELECT name FROM migrations',
    );
    expect(applied.map((row) => row.name)).toContain('UserStats1796922577635');
  });

  it('la migración crea las estadísticas de los usuarios existentes a partir de su historial', async () => {
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const migration = new UserStats1796922577635();
      await migration.down(runner);

      const [{ id: other }] = (await runner.query(
        `INSERT INTO users (name, timezone, cefr_level, new_words_per_day)
         VALUES ('Otra', 'America/Bogota', 'B1', 10) RETURNING id`,
      )) as { id: string }[];
      const [{ id: wordId }] = (await runner.query(
        'SELECT id FROM words LIMIT 1',
      )) as { id: string }[];
      // Días locales (Bogotá) con sesiones completadas: 1, 2 (a las 23:30
      // locales, ya día 3 en UTC) y 3; luego 6 y 7 (dos sesiones el 7).
      const completedAt = [
        '2026-12-01T15:00:00Z',
        '2026-12-03T04:30:00Z',
        '2026-12-03T15:00:00Z',
        '2026-12-06T15:00:00Z',
        '2026-12-07T14:00:00Z',
        '2026-12-07T16:00:00Z',
      ];
      const sessionIds: string[] = [];
      for (const at of completedAt) {
        const [{ id }] = (await runner.query(
          `INSERT INTO study_sessions (user_id, status, plan, started_at, completed_at)
           VALUES ($1, 'completed', '[]', $2, $2) RETURNING id`,
          [other, at],
        )) as { id: string }[];
        sessionIds.push(id);
      }
      // Una sesión abierta no cuenta para la racha.
      await runner.query(
        `INSERT INTO study_sessions (user_id, status, plan, started_at)
         VALUES ($1, 'open', '[]', '2026-12-08T15:00:00Z')`,
        [other],
      );
      for (const [i, points] of [250, 60].entries()) {
        await runner.query(
          `INSERT INTO attempts (session_id, user_id, word_id, exercise_id, exercise_type,
             answer_given, is_correct, is_retry, points, streak_bonus)
           VALUES ($1, $2, $3, gen_random_uuid(), 'choice', 'x', true, false, $4, 0)`,
          [sessionIds[i], other, wordId, points],
        );
      }

      await migration.up(runner);

      const rows = (await runner.query(
        `SELECT user_id, total_points, game_level, current_streak, longest_streak,
           last_study_on::text AS last_study_on
         FROM user_stats ORDER BY total_points`,
      )) as (StatsRow & { user_id: string })[];
      expect(rows).toEqual([
        {
          user_id: userId,
          total_points: 0,
          game_level: 1,
          current_streak: 0,
          longest_streak: 0,
          last_study_on: null,
        },
        {
          user_id: other,
          total_points: 310,
          game_level: 2,
          current_streak: 2,
          longest_streak: 3,
          last_study_on: '2026-12-07',
        },
      ]);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
    await expect(statsRow()).resolves.toMatchObject({ total_points: 0 });
  });

  describe('puntos y nivel', () => {
    it('responder suma los puntos al total y el nivel sube al cruzar 100', async () => {
      await setStats({ total_points: 95 });
      const session = (await start({ topicId: topics.travel }).expect(201))
        .body as StudySessionDto;
      const [first, second] = session.exercises;

      const right = await answer(
        session.id,
        first.exerciseId,
        await rightAnswer(session.id, first),
      ).expect(201);
      expect((right.body as AnswerResultDto).stats).toEqual({
        totalPoints: 105,
        gameLevel: 2,
      });
      await expect(meStats()).resolves.toMatchObject({
        totalPoints: 105,
        gameLevel: 2,
        pointsForCurrentLevel: 100,
        pointsForNextLevel: 400,
      });

      // Un fallo no suma ni resta.
      const wrongOption = second.type === 'choice' ? second.options : [];
      const correct = await rightAnswer(session.id, second);
      const wrong = await answer(
        session.id,
        second.exerciseId,
        wrongOption.find((o) => o.id !== correct)!.id,
      ).expect(201);
      expect((wrong.body as AnswerResultDto).stats).toEqual({
        totalPoints: 105,
        gameLevel: 2,
      });
      await expect(statsRow()).resolves.toMatchObject({
        total_points: 105,
        game_level: 2,
      });
    });

    it('sin la fila de estadísticas: 500 con un mensaje claro', async () => {
      await dataSource.query('DELETE FROM user_stats WHERE user_id = $1', [
        userId,
      ]);
      try {
        const response = await http().get('/api/v1/me/stats').expect(500);
        expect(response.body).toEqual({
          statusCode: 500,
          code: 'INTERNAL_ERROR',
          message: USER_STATS_MISSING_MESSAGE,
        });
      } finally {
        await dataSource.query('INSERT INTO user_stats (user_id) VALUES ($1)', [
          userId,
        ]);
      }
    });
  });

  describe('bono diario', () => {
    it('la primera sesión del día da 30; la segunda del mismo día no', async () => {
      await expect(meStats()).resolves.toEqual({
        totalPoints: 0,
        gameLevel: 1,
        pointsForCurrentLevel: 0,
        pointsForNextLevel: 100,
        currentStreak: 0,
        longestStreak: 0,
        studiedToday: false,
      });

      // 3 aciertos de 10 más el bono.
      const first = await studySession({ topicId: topics.travel });
      expect(first).toMatchObject({
        pointsEarned: 60,
        dailyBonus: 30,
        levelBefore: 1,
        levelAfter: 1,
        streakBefore: 0,
        streakAfter: 1,
        totalPoints: 60,
      });

      // 4 aciertos de 10, sin bono: el total cruza 100.
      const second = await studySession();
      expect(second).toMatchObject({
        pointsEarned: 40,
        dailyBonus: 0,
        levelBefore: 1,
        levelAfter: 2,
        streakBefore: 1,
        streakAfter: 1,
        totalPoints: 100,
      });

      await expect(
        dataSource.query(
          'SELECT points_earned, daily_bonus FROM study_sessions ORDER BY started_at, created_at',
        ),
      ).resolves.toEqual([
        { points_earned: 60, daily_bonus: 30 },
        { points_earned: 40, daily_bonus: 0 },
      ]);
      await expect(meStats()).resolves.toEqual({
        totalPoints: 100,
        gameLevel: 2,
        pointsForCurrentLevel: 100,
        pointsForNextLevel: 400,
        currentStreak: 1,
        longestStreak: 1,
        studiedToday: true,
      });
    });

    it('completar dos veces devuelve el mismo resumen sin doble bono ni cambio de racha', async () => {
      const session = (await start({ topicId: topics.travel }).expect(201))
        .body as StudySessionDto;
      await answerAll(session);
      const first = await complete(session.id);
      const statsAfterFirst = await statsRow();

      clock.advanceDays(1);
      const second = await complete(session.id);

      expect(second).toEqual(first);
      expect(first).toMatchObject({ dailyBonus: 30, streakAfter: 1 });
      await expect(statsRow()).resolves.toEqual(statsAfterFirst);
      expect(statsAfterFirst).toEqual({
        total_points: 60,
        game_level: 1,
        current_streak: 1,
        longest_streak: 1,
        last_study_on: '2026-12-10',
      });
      // Leer la sesión devuelve el mismo resumen guardado.
      await expect(getSession(session.id)).resolves.toMatchObject({
        summary: first,
        progress: { pointsEarned: 60 },
      });
    });
  });

  describe('racha', () => {
    it('días seguidos la suben; tras dos días sin estudiar se muestra 0 y vuelve a 1, con el récord intacto', async () => {
      await setNewWordsPerDay(1);

      const streaks: [number, number][] = [];
      for (let day = 0; day < 3; day++) {
        const summary = await studySession();
        streaks.push([summary.streakBefore, summary.streakAfter]);
        clock.advanceDays(1);
      }
      expect(streaks).toEqual([
        [0, 1],
        [1, 2],
        [2, 3],
      ]);

      // 13 de diciembre: estudió ayer, la racha sigue viva.
      await expect(meStats()).resolves.toMatchObject({
        currentStreak: 3,
        longestStreak: 3,
        studiedToday: false,
      });

      // 14 de diciembre: el 13 no estudió; la racha guardada sigue en 3.
      clock.advanceDays(1);
      await expect(meStats()).resolves.toMatchObject({
        currentStreak: 0,
        longestStreak: 3,
        studiedToday: false,
      });
      await expect(statsRow()).resolves.toMatchObject({ current_streak: 3 });

      const restarted = await studySession();
      expect(restarted).toMatchObject({
        dailyBonus: 30,
        streakBefore: 0,
        streakAfter: 1,
      });
      await expect(meStats()).resolves.toMatchObject({
        currentStreak: 1,
        longestStreak: 3,
        studiedToday: true,
      });
    });

    it('una sesión abierta un día y completada al siguiente usa el día en que se completa', async () => {
      await studySession({ topicId: topics.travel });

      const session = (await start().expect(201)).body as StudySessionDto;
      await answerAll(session);
      clock.advanceDays(1);
      const summary = await complete(session.id);

      expect(summary).toMatchObject({
        dailyBonus: 30,
        streakBefore: 1,
        streakAfter: 2,
      });
      await expect(statsRow()).resolves.toMatchObject({
        current_streak: 2,
        last_study_on: '2026-12-11',
      });
    });

    it('a las 23:30 en Bogotá (04:30 UTC del día siguiente) la sesión cuenta para ese día', async () => {
      clock.set(new Date('2026-12-11T04:30:00Z'));
      const late = await studySession({ topicId: topics.travel });
      expect(late).toMatchObject({ dailyBonus: 30, streakAfter: 1 });
      await expect(statsRow()).resolves.toMatchObject({
        last_study_on: '2026-12-10',
      });
      await expect(meStats()).resolves.toMatchObject({ studiedToday: true });

      // 00:30 en Bogotá: ya es otro día, con bono y racha nuevos.
      clock.set(new Date('2026-12-11T05:30:00Z'));
      await expect(meStats()).resolves.toMatchObject({
        currentStreak: 1,
        studiedToday: false,
      });
      const next = await studySession();
      expect(next).toMatchObject({
        dailyBonus: 30,
        streakBefore: 1,
        streakAfter: 2,
      });
      await expect(statsRow()).resolves.toMatchObject({
        last_study_on: '2026-12-11',
      });
    });
  });

  describe('récord de racha (isNewStreakRecord)', () => {
    it('la primera racha supera el récord en cero', async () => {
      await expect(
        studySession({ topicId: topics.travel }),
      ).resolves.toMatchObject({
        streakBefore: 0,
        streakAfter: 1,
        isNewStreakRecord: true,
      });
      // La segunda del mismo día no cambia la racha: no es récord.
      await expect(studySession()).resolves.toMatchObject({
        streakAfter: 1,
        isNewStreakRecord: false,
      });
    });

    it('empatar el récord no cuenta', async () => {
      await setStats({
        current_streak: 4,
        longest_streak: 5,
        last_study_on: '2026-12-09',
      });
      await expect(
        studySession({ topicId: topics.travel }),
      ).resolves.toMatchObject({
        streakBefore: 4,
        streakAfter: 5,
        isNewStreakRecord: false,
      });
    });

    it('superarlo sí, y queda guardado en el resumen', async () => {
      await setStats({
        current_streak: 5,
        longest_streak: 5,
        last_study_on: '2026-12-09',
      });
      const summary = await studySession({ topicId: topics.travel });
      expect(summary).toMatchObject({
        streakAfter: 6,
        isNewStreakRecord: true,
      });
      const [{ stored }] = await dataSource.query<{ stored: boolean }[]>(
        `SELECT (summary->>'isNewStreakRecord')::boolean AS stored
         FROM study_sessions WHERE status = 'completed'`,
      );
      expect(stored).toBe(true);
    });

    it('un resumen guardado sin el campo se lee como false', async () => {
      const session = (await start({ topicId: topics.travel }).expect(201))
        .body as StudySessionDto;
      await answerAll(session);
      await expect(complete(session.id)).resolves.toMatchObject({
        isNewStreakRecord: true,
      });
      await dataSource.query(
        `UPDATE study_sessions SET summary = summary - 'isNewStreakRecord'
         WHERE id = $1`,
        [session.id],
      );

      await expect(getSession(session.id)).resolves.toMatchObject({
        summary: { isNewStreakRecord: false, streakAfter: 1 },
      });
      await expect(complete(session.id)).resolves.toMatchObject({
        isNewStreakRecord: false,
      });
    });
  });

  it('Swagger documenta /me/stats, el resumen ampliado y stats en la respuesta', async () => {
    const response = await http().get('/api/docs-json').expect(200);
    const document = response.body as {
      paths: Record<string, unknown>;
      components: {
        schemas: Record<
          string,
          { properties: Record<string, unknown>; required?: string[] }
        >;
      };
    };

    expect(Object.keys(document.paths)).toContain('/api/v1/me/stats');
    const { schemas } = document.components;
    expect(schemas.MeStatsDto.required?.sort()).toEqual(
      [
        'currentStreak',
        'gameLevel',
        'longestStreak',
        'pointsForCurrentLevel',
        'pointsForNextLevel',
        'studiedToday',
        'totalPoints',
      ].sort(),
    );
    expect(schemas.SessionSummaryDto.required).toEqual(
      expect.arrayContaining([
        'dailyBonus',
        'levelBefore',
        'levelAfter',
        'streakBefore',
        'streakAfter',
        'totalPoints',
      ]),
    );
    expect(schemas.AnswerResultDto.properties.stats).toMatchObject({
      allOf: [{ $ref: '#/components/schemas/AnswerStatsDto' }],
    });
    expect(schemas.AnswerResultDto.required).toContain('stats');
  });
});
