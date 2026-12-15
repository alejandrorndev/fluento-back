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
import type {
  GrammarAttemptDto,
  GrammarAttemptResultDto,
  GrammarLessonDto,
  GrammarLessonSummaryDto,
} from '../src/grammar/dto/grammar.dto.js';
import type { GrammarAnswerDto } from '../src/grammar/dto/grammar-requests.dto.js';
import { normalizeSentence } from '../src/grammar/grammar.rules.js';
import type { AttemptExercise } from '../src/grammar/grammar.types.js';
import type { DashboardDto } from '../src/progress/dto/dashboard.dto.js';
import { runSeed } from '../src/seed/run-seed.js';
import type { Random } from '../src/study/exercise.rules.js';
import { RANDOM } from '../src/study/random.js';
import { createTestApp } from './setup-e2e.js';

const CONTENT = join(import.meta.dirname, 'fixtures', 'content');
const GRAMMAR = join(import.meta.dirname, 'fixtures', 'grammar');
/** 2026-12-10 10:00 en Bogotá (UTC-5). */
const START = new Date('2026-12-10T15:00:00Z');
/** Con este azar, `shuffle` no cambia el orden: los intentos son predecibles. */
const IDENTITY: Random = () => 0.999999;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const LESSON_1 = 'be-basics';
const LESSON_2 = 'articles-basics';
const LESSON_3 = 'past-basics';

interface StatsRow {
  total_points: number;
  game_level: number;
  current_streak: number;
  longest_streak: number;
  last_study_on: string | null;
}

interface OpenApiSchema {
  properties: Record<string, Record<string, unknown>>;
  required?: string[];
}

describe('Gramática (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let userId: string;
  const clock = new FakeClock(START);

  const http = () => request(app.getHttpServer());
  const list = async (): Promise<GrammarLessonSummaryDto[]> =>
    (await http().get('/api/v1/grammar/lessons').expect(200))
      .body as GrammarLessonSummaryDto[];
  const start = (slug: string) =>
    http().post(`/api/v1/grammar/lessons/${slug}/attempts`);
  const startOk = async (slug: string): Promise<GrammarAttemptDto> =>
    (await start(slug).expect(201)).body as GrammarAttemptDto;
  const submit = (id: string, answers: unknown) =>
    http().post(`/api/v1/grammar/attempts/${id}/submit`).send({ answers });

  const statsRow = async (): Promise<StatsRow> => {
    const [row] = await dataSource.query<StatsRow[]>(
      `SELECT total_points, game_level, current_streak, longest_streak,
         last_study_on::text AS last_study_on
       FROM user_stats WHERE user_id = $1`,
      [userId],
    );
    return row;
  };
  const storedExercises = async (id: string): Promise<AttemptExercise[]> => {
    const [{ exercises }] = await dataSource.query<
      { exercises: AttemptExercise[] }[]
    >('SELECT exercises FROM grammar_attempts WHERE id = $1', [id]);
    return exercises;
  };

  /** Ids de las fichas para armar `sentence` (las repetidas, en orden). */
  const wordIdsFor = (
    exercise: Extract<AttemptExercise, { type: 'order' }>,
    sentence: string,
  ): string[] => {
    const left = [...exercise.words];
    return normalizeSentence(sentence)
      .split(' ')
      .map((text) => {
        const index = left.findIndex((w) => w.text.toLowerCase() === text);
        return left.splice(index, 1)[0].wordId;
      });
  };

  /**
   * Respuestas del intento: bien los ejercicios cuyo índice cumple `right`,
   * mal el resto. Un `order` bien armado usa `answer` (o `sentenceFor`).
   */
  async function answersFor(
    attemptId: string,
    right: (index: number) => boolean,
    sentenceFor: (
      exercise: Extract<AttemptExercise, { type: 'order' }>,
    ) => string = (exercise) => exercise.answer,
  ): Promise<GrammarAnswerDto[]> {
    const exercises = await storedExercises(attemptId);
    return exercises.map((exercise, index) => {
      if (exercise.type === 'choice') {
        const option = exercise.options.find(
          (o) => (o.text === exercise.answer) === right(index),
        )!;
        return { exerciseId: exercise.exerciseId, optionId: option.optionId };
      }
      return {
        exerciseId: exercise.exerciseId,
        // Las fichas salen en el orden del contenido, que no es una respuesta.
        wordIds: right(index)
          ? wordIdsFor(exercise, sentenceFor(exercise))
          : exercise.words.map((w) => w.wordId),
      };
    });
  }

  /** Empieza y envía un intento con `score` aciertos (los primeros). */
  async function play(
    slug: string,
    score: number,
  ): Promise<GrammarAttemptResultDto> {
    const attempt = await startOk(slug);
    const answers = await answersFor(attempt.id, (i) => i < score);
    return (await submit(attempt.id, answers).expect(200))
      .body as GrammarAttemptResultDto;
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
    await dataSource.query('TRUNCATE grammar_lessons CASCADE');
    await runSeed(dataSource, {
      contentDir: CONTENT,
      grammarDir: GRAMMAR,
      defaultUserId: userId,
    });
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE grammar_attempts, user_grammar_lessons, user_words, user_achievements',
    );
    await dataSource.query(
      `UPDATE user_stats SET total_points = 0, game_level = 1,
         current_streak = 2, longest_streak = 4, last_study_on = '2026-12-09'
       WHERE user_id = $1`,
      [userId],
    );
    clock.set(START);
  });

  afterAll(async () => {
    await app.close();
  });

  it('aplica la migración Grammar y el seed carga las lecciones', async () => {
    await expect(dataSource.showMigrations()).resolves.toBe(false);
    const applied = await dataSource.query<{ name: string }[]>(
      'SELECT name FROM migrations',
    );
    expect(applied.map((row) => row.name)).toContain('Grammar1796950000000');

    // El seed es idempotente.
    const summary = await runSeed(dataSource, {
      contentDir: CONTENT,
      grammarDir: GRAMMAR,
      defaultUserId: userId,
    });
    expect(summary).toMatchObject({
      grammarLessonsInFiles: 3,
      grammarLessonsInDatabase: 3,
    });
  });

  it('al empezar solo la primera lección está abierta', async () => {
    await expect(list()).resolves.toEqual([
      {
        slug: LESSON_1,
        order: 1,
        title: 'El verbo to be (prueba)',
        cefrLevel: 'A1',
        summaryEs: 'Resumen de la lección 1.',
        status: 'available',
        bestScore: null,
        total: 10,
      },
      expect.objectContaining({
        slug: LESSON_2,
        order: 2,
        status: 'locked',
        bestScore: null,
      }),
      expect.objectContaining({
        slug: LESSON_3,
        order: 3,
        cefrLevel: 'A2',
        status: 'locked',
      }),
    ]);
  });

  it('detalle: explicación, tabla y ejemplos con la marca; 403, 404 y 400', async () => {
    const lesson = (
      await http().get(`/api/v1/grammar/lessons/${LESSON_1}`).expect(200)
    ).body as GrammarLessonDto;
    expect(lesson).toEqual({
      slug: LESSON_1,
      order: 1,
      title: 'El verbo to be (prueba)',
      cefrLevel: 'A1',
      summaryEs: 'Resumen de la lección 1.',
      status: 'available',
      bestScore: null,
      total: 10,
      explanationEs: [
        'Primer párrafo de la lección 1.',
        'Segundo párrafo de la lección 1.',
      ],
      table: { headers: ['Sujeto', 'Verbo'], rows: [['I', 'am']] },
      examples: [1, 2, 3, 4].map((n) => ({
        en: `I {{am}} example ${n}.`,
        es: `Ejemplo ${n}.`,
      })),
    });
    expect(JSON.stringify(lesson)).not.toContain('exercises');

    const locked = await http()
      .get(`/api/v1/grammar/lessons/${LESSON_2}`)
      .expect(403);
    expect(locked.body).toMatchObject({
      statusCode: 403,
      code: 'GRAMMAR_LESSON_LOCKED',
    });
    const missing = await http()
      .get('/api/v1/grammar/lessons/no-such-lesson')
      .expect(404);
    expect(missing.body).toMatchObject({ code: 'GRAMMAR_LESSON_NOT_FOUND' });
    const invalid = await http()
      .get('/api/v1/grammar/lessons/Not_A_Slug')
      .expect(400);
    expect(invalid.body).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('la lección sin tabla devuelve table null', async () => {
    await dataSource.query(
      `INSERT INTO user_grammar_lessons (user_id, lesson_id, best_score, attempts, passed_at)
       SELECT $1, id, 10, 1, now() FROM grammar_lessons WHERE slug = $2`,
      [userId, LESSON_1],
    );
    const lesson = (
      await http().get(`/api/v1/grammar/lessons/${LESSON_2}`).expect(200)
    ).body as GrammarLessonDto;
    expect(lesson).toMatchObject({ status: 'available', table: null });
  });

  it('el intento trae los ejercicios sin respuestas, con ids opacos', async () => {
    const attempt = await startOk(LESSON_1);
    expect(attempt).toMatchObject({ lessonSlug: LESSON_1, total: 10 });
    expect(attempt.id).toMatch(UUID);
    expect(attempt.exercises.map((e) => e.type)).toEqual([
      'choice',
      'choice',
      'choice',
      'choice',
      'order',
      'choice',
      'choice',
      'choice',
      'choice',
      'order',
    ]);
    expect(attempt.exercises[0]).toEqual({
      exerciseId: expect.stringMatching(UUID) as unknown,
      type: 'choice',
      promptEn: 'I ___ near home.',
      options: ['am', 'is', 'are', 'be'].map((text) => ({
        id: expect.stringMatching(UUID) as unknown,
        text,
      })),
    });
    expect(attempt.exercises[4]).toEqual({
      exerciseId: expect.stringMatching(UUID) as unknown,
      type: 'order',
      promptEs: 'Ordena: Ella está cansada.',
      words: ['tired', 'is', 'she'].map((text) => ({
        id: expect.stringMatching(UUID) as unknown,
        text,
      })),
    });
    const body = JSON.stringify(attempt);
    for (const leak of [
      'answer',
      'isCorrect',
      'correct',
      'alsoAccepted',
      'explanationEs',
      'outcome',
      'She is tired',
    ]) {
      expect(body).not.toContain(leak);
    }

    // Cada llamada crea un intento nuevo, con ids nuevos.
    const again = await startOk(LESSON_1);
    expect(again.id).not.toBe(attempt.id);
    expect(again.exercises[0].exerciseId).not.toBe(
      attempt.exercises[0].exerciseId,
    );

    const locked = await start(LESSON_2).expect(403);
    expect(locked.body).toMatchObject({ code: 'GRAMMAR_LESSON_LOCKED' });
    await start('no-such-lesson').expect(404);
  });

  it('no aprobado: puntos por acierto, sin bono ni desbloqueo, y no toca la racha', async () => {
    const wordsBefore = await dataSource.query<unknown[]>(
      'SELECT * FROM user_words',
    );
    const result = await play(LESSON_1, 6);

    expect(result).toMatchObject({
      score: 6,
      total: 10,
      passed: false,
      pointsAwarded: 30,
      firstPass: false,
      bestScore: 6,
      unlockedLesson: null,
      stats: { totalPoints: 30, gameLevel: 1 },
    });
    expect(result.results).toHaveLength(10);
    expect(result.results[0]).toEqual({
      exerciseId: expect.stringMatching(UUID) as unknown,
      type: 'choice',
      correct: true,
      answerGiven: 'am',
      correctAnswer: 'am',
      explanationEs: 'Aquí va am.',
    });
    expect(result.results[6]).toMatchObject({
      type: 'choice',
      correct: false,
      answerGiven: 'is',
      correctAnswer: 'am',
    });
    expect(result.results[9]).toEqual({
      exerciseId: expect.stringMatching(UUID) as unknown,
      type: 'order',
      correct: false,
      answerGiven: 'study pass if will you you',
      correctAnswer: 'you will pass if you study',
      explanationEs: null,
    });

    await expect(statsRow()).resolves.toEqual({
      total_points: 30,
      game_level: 1,
      current_streak: 2,
      longest_streak: 4,
      last_study_on: '2026-12-09',
    });
    await expect(dataSource.query('SELECT * FROM user_words')).resolves.toEqual(
      wordsBefore,
    );

    const lessons = await list();
    expect(lessons.map((l) => [l.status, l.bestScore])).toEqual([
      ['available', 6],
      ['locked', null],
      ['locked', null],
    ]);
    await start(LESSON_2).expect(403);
  });

  it('aprobado por primera vez: bono, desbloqueo; después ya sin bono', async () => {
    await play(LESSON_1, 5);
    clock.set(new Date('2026-12-10T16:00:00Z'));
    const first = await play(LESSON_1, 7);
    expect(first).toMatchObject({
      score: 7,
      passed: true,
      firstPass: true,
      pointsAwarded: 7 * 5 + 20,
      bestScore: 7,
      unlockedLesson: { slug: LESSON_2, title: 'Artículos (prueba)' },
      stats: { totalPoints: 25 + 55, gameLevel: 1 },
    });

    clock.set(new Date('2026-12-10T17:00:00Z'));
    const second = await play(LESSON_1, 10);
    expect(second).toMatchObject({
      score: 10,
      passed: true,
      firstPass: false,
      pointsAwarded: 50,
      bestScore: 10,
      unlockedLesson: null,
      stats: { totalPoints: 130, gameLevel: 2 },
    });
    // Un intento peor no baja el mejor puntaje.
    const third = await play(LESSON_1, 2);
    expect(third).toMatchObject({ passed: false, bestScore: 10 });

    const [progress] = await dataSource.query<
      { best_score: number; attempts: number; passed_at: Date }[]
    >(
      `SELECT best_score, attempts, passed_at FROM user_grammar_lessons
       WHERE user_id = $1`,
      [userId],
    );
    expect(progress).toEqual({
      best_score: 10,
      attempts: 4,
      passed_at: new Date('2026-12-10T16:00:00Z'),
    });
    const attempts = await dataSource.query<
      { status: string; score: number; points_awarded: number }[]
    >(
      `SELECT status, score, points_awarded FROM grammar_attempts
       ORDER BY submitted_at`,
    );
    expect(attempts).toEqual([
      { status: 'submitted', score: 5, points_awarded: 25 },
      { status: 'submitted', score: 7, points_awarded: 55 },
      { status: 'submitted', score: 10, points_awarded: 50 },
      { status: 'submitted', score: 2, points_awarded: 10 },
    ]);

    const lessons = await list();
    expect(lessons.map((l) => [l.status, l.bestScore])).toEqual([
      ['passed', 10],
      ['available', null],
      ['locked', null],
    ]);
    await http().get(`/api/v1/grammar/lessons/${LESSON_2}`).expect(200);
    expect((await statsRow()).current_streak).toBe(2);
  });

  it('aprobar la última lección no desbloquea nada', async () => {
    await dataSource.query(
      `INSERT INTO user_grammar_lessons (user_id, lesson_id, best_score, attempts, passed_at)
       SELECT $1, id, 9, 1, now() FROM grammar_lessons WHERE slug IN ($2, $3)`,
      [userId, LESSON_1, LESSON_2],
    );
    const result = await play(LESSON_3, 9);
    expect(result).toMatchObject({
      passed: true,
      firstPass: true,
      unlockedLesson: null,
    });
    const lessons = await list();
    expect(lessons.every((l) => l.status === 'passed')).toBe(true);
  });

  it('order: se normaliza la frase y vale otro orden aceptado', async () => {
    const attempt = await startOk(LESSON_1);
    const answers = await answersFor(
      attempt.id,
      () => true,
      (exercise) => exercise.alsoAccepted[0] ?? exercise.answer,
    );
    const result = (await submit(attempt.id, answers).expect(200))
      .body as GrammarAttemptResultDto;
    expect(result.score).toBe(10);
    expect(result.results[4]).toMatchObject({
      correct: true,
      answerGiven: 'she is tired',
      correctAnswer: 'She is tired.',
      explanationEs: 'Sujeto, verbo y adjetivo.',
    });
    expect(result.results[9]).toMatchObject({
      correct: true,
      answerGiven: 'if you study you will pass',
      correctAnswer: 'you will pass if you study',
    });
  });

  it('409 al reenviar un intento; 404 si no existe', async () => {
    const attempt = await startOk(LESSON_1);
    const answers = await answersFor(attempt.id, () => true);
    await submit(attempt.id, answers).expect(200);
    const again = await submit(attempt.id, answers).expect(409);
    expect(again.body).toMatchObject({
      statusCode: 409,
      code: 'GRAMMAR_ATTEMPT_SUBMITTED',
    });
    expect((await statsRow()).total_points).toBe(70);

    const missing = await submit(
      '00000000-0000-4000-8000-000000000000',
      answers,
    ).expect(404);
    expect(missing.body).toMatchObject({ code: 'GRAMMAR_ATTEMPT_NOT_FOUND' });
    await submit('not-a-uuid', answers).expect(400);
  });

  it('400 por respuestas inválidas; el intento sigue abierto', async () => {
    const attempt = await startOk(LESSON_1);
    const answers = await answersFor(attempt.id, () => true);

    const missingOne = await submit(attempt.id, answers.slice(1)).expect(400);
    expect(missingOne.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [
        { field: 'answers', messages: [expect.any(String) as unknown] },
      ],
    });

    const order = answers[4];
    const shortOrder = await submit(attempt.id, [
      ...answers.slice(0, 4),
      { ...order, wordIds: order.wordIds!.slice(1) },
      ...answers.slice(5),
    ]).expect(400);
    expect(shortOrder.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'answers[4].wordIds' }],
    });

    const foreignOption = await submit(attempt.id, [
      { ...answers[0], optionId: '00000000-0000-4000-8000-000000000000' },
      ...answers.slice(1),
    ]).expect(400);
    expect(foreignOption.body).toMatchObject({
      details: [{ field: 'answers[0].optionId' }],
    });

    for (const body of [
      undefined,
      [],
      [{ exerciseId: 'x', optionId: answers[0].optionId }],
      [{ ...answers[0], extra: true }],
      [{ ...answers[4], wordIds: ['nope'] }],
    ]) {
      const response = await submit(attempt.id, body).expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    }

    const [{ status }] = await dataSource.query<{ status: string }[]>(
      'SELECT status FROM grammar_attempts WHERE id = $1',
      [attempt.id],
    );
    expect(status).toBe('open');
    await expect(statsRow()).resolves.toMatchObject({ total_points: 0 });
    await submit(attempt.id, answers).expect(200);
  });

  it('el panel muestra la próxima lección y las aprobadas', async () => {
    const dashboard = async () =>
      ((await http().get('/api/v1/dashboard').expect(200)).body as DashboardDto)
        .grammar;
    await expect(dashboard()).resolves.toEqual({
      nextLesson: {
        slug: LESSON_1,
        title: 'El verbo to be (prueba)',
        cefrLevel: 'A1',
        order: 1,
      },
      passed: 0,
      total: 3,
    });
    await play(LESSON_1, 8);
    await expect(dashboard()).resolves.toEqual({
      nextLesson: {
        slug: LESSON_2,
        title: 'Artículos (prueba)',
        cefrLevel: 'A1',
        order: 2,
      },
      passed: 1,
      total: 3,
    });
    await play(LESSON_2, 8);
    await play(LESSON_3, 8);
    await expect(dashboard()).resolves.toEqual({
      nextLesson: null,
      passed: 3,
      total: 3,
    });
  });

  it('Swagger describe las rutas y los esquemas', async () => {
    const response = await http().get('/api/docs-json').expect(200);
    const document = response.body as {
      paths: Record<string, Record<string, unknown>>;
      components: { schemas: Record<string, OpenApiSchema> };
    };
    const { paths, components } = document;
    const { schemas } = components;

    expect(Object.keys(paths)).toEqual(
      expect.arrayContaining([
        '/api/v1/grammar/lessons',
        '/api/v1/grammar/lessons/{slug}',
        '/api/v1/grammar/lessons/{slug}/attempts',
        '/api/v1/grammar/attempts/{id}/submit',
      ]),
    );
    expect(
      Object.keys(
        (
          paths['/api/v1/grammar/attempts/{id}/submit'].post as {
            responses: Record<string, unknown>;
          }
        ).responses,
      ).sort(),
    ).toEqual(['200', '400', '404', '409']);

    expect(schemas.GrammarAttemptDto.properties.exercises).toMatchObject({
      type: 'array',
      items: {
        oneOf: [
          { $ref: '#/components/schemas/GrammarChoiceExerciseDto' },
          { $ref: '#/components/schemas/GrammarOrderExerciseDto' },
        ],
        discriminator: { propertyName: 'type' },
      },
    });
    expect(schemas.GrammarChoiceExerciseDto.required?.sort()).toEqual(
      ['exerciseId', 'options', 'promptEn', 'type'].sort(),
    );
    expect(schemas.GrammarOrderExerciseDto.required?.sort()).toEqual(
      ['exerciseId', 'promptEs', 'type', 'words'].sort(),
    );
    expect(schemas.GrammarLessonSummaryDto.properties.bestScore).toMatchObject({
      type: 'integer',
      nullable: true,
    });
    expect(schemas.GrammarLessonSummaryDto.required).toContain('bestScore');
    expect(schemas.GrammarLessonDto.properties.table).toMatchObject({
      nullable: true,
    });
    expect(schemas.GrammarLessonDto.required).toEqual(
      expect.arrayContaining(['explanationEs', 'table', 'examples', 'status']),
    );
    expect(
      schemas.GrammarAttemptResultDto.properties.unlockedLesson,
    ).toMatchObject({ nullable: true });
    expect(schemas.GrammarAttemptResultDto.required?.sort()).toEqual(
      [
        'bestScore',
        'firstPass',
        'passed',
        'pointsAwarded',
        'results',
        'score',
        'stats',
        'total',
        'unlockedLesson',
        'newAchievements',
      ].sort(),
    );
    expect(
      schemas.GrammarExerciseResultDto.properties.explanationEs,
    ).toMatchObject({ type: 'string', nullable: true });
    expect(schemas.GrammarAnswerDto.required).toEqual(['exerciseId']);
    expect(schemas.DashboardDto.required).toContain('grammar');
    expect(schemas.DashboardGrammarDto.properties.nextLesson).toMatchObject({
      nullable: true,
    });
  });
});
