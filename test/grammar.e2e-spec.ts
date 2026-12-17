import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import type { CefrLevel } from '../src/common/cefr-level.js';
import { CLOCK } from '../src/common/clock/clock.js';
import { FakeClock } from '../src/common/clock/testing/fake-clock.js';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import type {
  GrammarAnswerResultDto,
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
import { setUserLevel } from './level-helpers.js';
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
  const finish = (id: string) =>
    http().post(`/api/v1/grammar/attempts/${id}/submit`).send({});
  const answer = (id: string, body: unknown) =>
    http()
      .post(`/api/v1/grammar/attempts/${id}/answers`)
      .send(body as object);
  const answerOk = async (
    id: string,
    body: GrammarAnswerDto,
  ): Promise<GrammarAnswerResultDto> =>
    (await answer(id, body).expect(201)).body as GrammarAnswerResultDto;
  const getAttempt = (id: string) =>
    http().get(`/api/v1/grammar/attempts/${id}`);

  const setLevel = (level: CefrLevel) =>
    setUserLevel(dataSource, userId, level);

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

  /**
   * Empieza un intento, responde cada ejercicio con `/answers` (`score`
   * aciertos, los primeros) y lo termina sin cuerpo.
   */
  async function play(
    slug: string,
    score: number,
  ): Promise<GrammarAttemptResultDto> {
    const attempt = await startOk(slug);
    const answers = await answersFor(attempt.id, (i) => i < score);
    for (const body of answers) {
      await answerOk(attempt.id, body);
    }
    return (await finish(attempt.id).expect(200))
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
    // El camino depende del nivel: A1 conserva el camino secuencial completo
    // de los fixtures (A1, A1 y A2 como reto).
    await setLevel('A1');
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
    expect(applied.map((row) => row.name)).toEqual(
      expect.arrayContaining([
        'Grammar1796950000000',
        'GrammarAnswers1797020000000',
      ]),
    );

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
        levelState: 'available',
        review: false,
        bestScore: null,
        total: 10,
        openAttemptId: null,
      },
      expect.objectContaining({
        slug: LESSON_2,
        order: 2,
        status: 'locked',
        levelState: 'available',
        review: false,
        bestScore: null,
      }),
      expect.objectContaining({
        slug: LESSON_3,
        order: 3,
        cefrLevel: 'A2',
        status: 'locked',
        levelState: 'challenge',
        review: false,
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
      levelState: 'available',
      review: false,
      bestScore: null,
      total: 10,
      openAttemptId: null,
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
    expect(attempt).toMatchObject({
      lessonSlug: LESSON_1,
      total: 10,
      status: 'open',
      results: [],
      attemptPoints: 0,
    });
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
      'translationEs',
      'Estoy cerca de casa',
      'outcome',
      'She is tired',
    ]) {
      expect(body).not.toContain(leak);
    }

    // Con uno abierto, empezar devuelve ese (200), con los mismos ids.
    const again = (await start(LESSON_1).expect(200)).body as GrammarAttemptDto;
    expect(again).toEqual(attempt);

    const locked = await start(LESSON_2).expect(403);
    expect(locked.body).toMatchObject({ code: 'GRAMMAR_LESSON_LOCKED' });
    await start('no-such-lesson').expect(404);
  });

  it('no aprobado: puntos por acierto al responder, sin bono ni desbloqueo; la racha cuenta desde la primera respuesta', async () => {
    const wordsBefore = await dataSource.query<unknown[]>(
      'SELECT * FROM user_words',
    );
    const result = await play(LESSON_1, 6);

    // Los 30 por acierto y el bono diario (30) se sumaron al responder.
    expect(result).toMatchObject({
      score: 6,
      total: 10,
      passed: false,
      pointsAwarded: 0,
      attemptPoints: 30,
      firstPass: false,
      bestScore: 6,
      unlockedLesson: null,
      stats: { totalPoints: 60, gameLevel: 1 },
      progress: {
        pointsAwarded: 0,
        dailyBonus: 0,
        totalPoints: 60,
        gameLevel: 1,
        currentStreak: 3,
        streakExtended: false,
      },
    });
    expect(result.results).toHaveLength(10);
    expect(result.results[0]).toEqual({
      exerciseId: expect.stringMatching(UUID) as unknown,
      type: 'choice',
      correct: true,
      answerGiven: 'am',
      correctAnswer: 'am',
      explanationEs: 'Aquí va am.',
      translationEs: 'Estoy cerca de casa.',
    });
    expect(result.results[6]).toMatchObject({
      type: 'choice',
      correct: false,
      answerGiven: 'is',
      correctAnswer: 'am',
      translationEs: 'Estoy en el gimnasio.',
    });
    expect(result.results[9]).toEqual({
      exerciseId: expect.stringMatching(UUID) as unknown,
      type: 'order',
      correct: false,
      answerGiven: 'study pass if will you you',
      correctAnswer: 'you will pass if you study',
      explanationEs: null,
      translationEs: null,
    });

    await expect(statsRow()).resolves.toEqual({
      total_points: 60,
      game_level: 1,
      current_streak: 3,
      longest_streak: 4,
      last_study_on: '2026-12-10',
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
    // Al terminar solo se suma el bono; los aciertos ya estaban sumados.
    expect(first).toMatchObject({
      score: 7,
      passed: true,
      firstPass: true,
      pointsAwarded: 20,
      attemptPoints: 7 * 5 + 20,
      bestScore: 7,
      unlockedLesson: { slug: LESSON_2, title: 'Artículos (prueba)' },
      stats: { totalPoints: 30 + 25 + 55, gameLevel: 2 },
      progress: { pointsAwarded: 20, dailyBonus: 0, totalPoints: 110 },
    });

    clock.set(new Date('2026-12-10T17:00:00Z'));
    const second = await play(LESSON_1, 10);
    expect(second).toMatchObject({
      score: 10,
      passed: true,
      firstPass: false,
      pointsAwarded: 0,
      attemptPoints: 50,
      bestScore: 10,
      unlockedLesson: null,
      stats: { totalPoints: 160, gameLevel: 2 },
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
    expect((await statsRow()).current_streak).toBe(3);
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
    // Compatibilidad: 50 por aciertos + 20 de bono + 30 de bono diario.
    expect((await statsRow()).total_points).toBe(100);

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

  it('responder: guarda, corrige y otorga al momento; la racha y el bono diario solo la primera vez', async () => {
    const attempt = await startOk(LESSON_1);
    const right = await answersFor(attempt.id, () => true);
    const wrong = await answersFor(attempt.id, () => false);

    // Fallar también es practicar: mueve la racha y da el bono diario.
    const first = await answerOk(attempt.id, wrong[0]);
    expect(first).toMatchObject({
      result: {
        exerciseId: attempt.exercises[0].exerciseId,
        type: 'choice',
        correct: false,
        answerGiven: 'is',
        correctAnswer: 'am',
        explanationEs: 'Aquí va am.',
        translationEs: 'Estoy cerca de casa.',
      },
      pointsAwarded: 0,
      answered: 1,
      total: 10,
      attemptPoints: 0,
      progress: {
        pointsAwarded: 0,
        dailyBonus: 30,
        totalPoints: 30,
        gameLevel: 1,
        currentStreak: 3,
        streakExtended: true,
      },
    });
    // Los logros se evalúan en cada respuesta (la racha de 4 ya da streak-3).
    expect(first.progress.newAchievements).toEqual([
      expect.objectContaining({ code: 'streak-3' }) as unknown,
    ]);

    const second = await answerOk(attempt.id, right[4]);
    expect(second).toMatchObject({
      result: {
        type: 'order',
        correct: true,
        answerGiven: 'she is tired',
        correctAnswer: 'She is tired.',
        translationEs: null,
      },
      pointsAwarded: 5,
      answered: 2,
      attemptPoints: 5,
      progress: {
        pointsAwarded: 5,
        dailyBonus: 0,
        totalPoints: 35,
        currentStreak: 3,
        streakExtended: false,
      },
    });
    await expect(statsRow()).resolves.toEqual({
      total_points: 35,
      game_level: 1,
      current_streak: 3,
      longest_streak: 4,
      last_study_on: '2026-12-10',
    });

    // Queda guardado en el intento.
    const stored = await storedExercises(attempt.id);
    expect(stored[0].outcome).toEqual({ answerGiven: 'is', correct: false });
    expect(stored[4].outcome).toEqual({
      answerGiven: 'she is tired',
      correct: true,
    });
    expect(stored[1].outcome).toBeNull();
  });

  it('translationEs: se guarda en el intento y solo llega al responder (acierte o no); null en order; los intentos antiguos la toman de la lección', async () => {
    const attempt = await startOk(LESSON_1);
    const right = await answersFor(attempt.id, () => true);
    const wrong = await answersFor(attempt.id, () => false);

    // Copiada al intento al crearlo; el order no la lleva.
    const stored = await storedExercises(attempt.id);
    expect(stored[0]).toMatchObject({
      type: 'choice',
      translationEs: 'Estoy cerca de casa.',
    });
    expect(stored[4]).not.toHaveProperty('translationEs');
    // Antes de responder no se expone en ningún lado.
    expect(JSON.stringify(attempt)).not.toContain('translationEs');
    const fresh = (await getAttempt(attempt.id).expect(200))
      .body as GrammarAttemptDto;
    expect(JSON.stringify(fresh)).not.toContain('translationEs');

    const hit = await answerOk(attempt.id, right[0]);
    expect(hit.result).toMatchObject({
      correct: true,
      translationEs: 'Estoy cerca de casa.',
    });
    const miss = await answerOk(attempt.id, wrong[1]);
    expect(miss.result).toMatchObject({
      correct: false,
      translationEs: 'Estoy en el trabajo.',
    });

    // Al continuar: en results la de lo respondido; nada en exercises.
    const resumed = (await getAttempt(attempt.id).expect(200))
      .body as GrammarAttemptDto;
    expect(resumed.results.map((r) => r.translationEs)).toEqual([
      'Estoy cerca de casa.',
      'Estoy en el trabajo.',
    ]);
    expect(JSON.stringify(resumed.exercises)).not.toContain('translationEs');
    expect(JSON.stringify(resumed.exercises)).not.toContain(
      'Estoy cerca de la escuela',
    );

    // Intento guardado antes del campo: su JSON no lo trae → se toma de la
    // lección (mismo promptEn y answer) y queda guardada al responder.
    const stripTranslations = () =>
      dataSource.query(
        `UPDATE grammar_attempts
         SET exercises = (
           SELECT jsonb_agg(e - 'translationEs' ORDER BY i)
           FROM jsonb_array_elements(exercises) WITH ORDINALITY AS t(e, i)
         )
         WHERE id = $1`,
        [attempt.id],
      );
    await stripTranslations();
    const legacyResumed = (await getAttempt(attempt.id).expect(200))
      .body as GrammarAttemptDto;
    expect(legacyResumed.results.map((r) => r.translationEs)).toEqual([
      'Estoy cerca de casa.',
      'Estoy en el trabajo.',
    ]);
    expect(JSON.stringify(legacyResumed.exercises)).not.toContain(
      'translationEs',
    );
    // Leer no la guarda.
    expect(
      (await storedExercises(attempt.id)).some((e) => 'translationEs' in e),
    ).toBe(false);

    const legacy = await answerOk(attempt.id, right[2]);
    expect(legacy.result).toMatchObject({
      correct: true,
      translationEs: 'Estoy cerca de la escuela.',
    });
    const filled = await storedExercises(attempt.id);
    expect(filled[2]).toMatchObject({
      translationEs: 'Estoy cerca de la escuela.',
    });
    expect(filled[3]).toMatchObject({ translationEs: 'Estoy en la oficina.' });
    expect(filled[4]).not.toHaveProperty('translationEs');
    // Lo pendiente sigue sin exponerse.
    const afterLegacy = (await getAttempt(attempt.id).expect(200))
      .body as GrammarAttemptDto;
    expect(JSON.stringify(afterLegacy.exercises)).not.toContain(
      'translationEs',
    );
    expect(JSON.stringify(afterLegacy.exercises)).not.toContain(
      'Estoy en la oficina',
    );

    // La lección cambió la frase desde que se creó el intento: queda null.
    await stripTranslations();
    const [{ exercises: original }] = await dataSource.query<
      { exercises: unknown }[]
    >('SELECT exercises FROM grammar_lessons WHERE slug = $1', [LESSON_1]);
    await dataSource.query(
      `UPDATE grammar_lessons
       SET exercises = jsonb_set(exercises, '{3,promptEn}', '"I ___ at the bank."')
       WHERE slug = $1`,
      [LESSON_1],
    );
    try {
      const changed = await answerOk(attempt.id, right[3]);
      expect(changed.result).toMatchObject({
        correct: true,
        translationEs: null,
      });
      const resumedChanged = (await getAttempt(attempt.id).expect(200))
        .body as GrammarAttemptDto;
      expect(resumedChanged.results.map((r) => r.translationEs)).toEqual([
        'Estoy cerca de casa.',
        'Estoy en el trabajo.',
        'Estoy cerca de la escuela.',
        null,
      ]);
    } finally {
      await dataSource.query(
        'UPDATE grammar_lessons SET exercises = $1 WHERE slug = $2',
        [JSON.stringify(original), LESSON_1],
      );
    }
  });

  it('responder: 409 si se repite, 404 si el ejercicio o el intento no son, 400 si no corresponde', async () => {
    const attempt = await startOk(LESSON_1);
    const right = await answersFor(attempt.id, () => true);
    await answerOk(attempt.id, right[0]);

    const repeated = await answer(attempt.id, right[0]).expect(409);
    expect(repeated.body).toMatchObject({
      statusCode: 409,
      code: 'EXERCISE_ALREADY_ANSWERED',
    });
    const otherExercise = await answer(attempt.id, {
      ...right[1],
      exerciseId: '00000000-0000-4000-8000-000000000000',
    }).expect(404);
    expect(otherExercise.body).toMatchObject({ code: 'EXERCISE_NOT_FOUND' });
    const missing = await answer(
      '00000000-0000-4000-8000-000000000000',
      right[1],
    ).expect(404);
    expect(missing.body).toMatchObject({ code: 'GRAMMAR_ATTEMPT_NOT_FOUND' });

    const foreignOption = await answer(attempt.id, {
      ...right[1],
      optionId: '00000000-0000-4000-8000-000000000000',
    }).expect(400);
    expect(foreignOption.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'optionId' }],
    });
    const shortOrder = await answer(attempt.id, {
      ...right[4],
      wordIds: right[4].wordIds!.slice(1),
    }).expect(400);
    expect(shortOrder.body).toMatchObject({
      details: [{ field: 'wordIds' }],
    });
    for (const body of [
      {},
      { exerciseId: 'x', optionId: right[1].optionId },
      { ...right[1], extra: true },
      { exerciseId: right[1].exerciseId },
    ]) {
      const response = await answer(attempt.id, body).expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    await answer('not-a-uuid', right[1]).expect(400);

    // Solo sumó la primera respuesta (5) y el bono diario (30).
    expect((await statsRow()).total_points).toBe(35);

    // Ya terminado, no se responde más.
    for (const body of right.slice(1)) {
      await answerOk(attempt.id, body);
    }
    await finish(attempt.id).expect(200);
    const closed = await answer(attempt.id, right[1]).expect(409);
    expect(closed.body).toMatchObject({ code: 'GRAMMAR_ATTEMPT_SUBMITTED' });
  });

  it('continuar: GET del intento con lo respondido, openAttemptId en la lista y el detalle; 404 si es de otro', async () => {
    const attempt = await startOk(LESSON_1);
    const right = await answersFor(attempt.id, () => true);
    await answerOk(attempt.id, right[0]);
    await answerOk(attempt.id, right[1]);

    const resumed = (await getAttempt(attempt.id).expect(200))
      .body as GrammarAttemptDto;
    expect(resumed).toEqual({
      ...attempt,
      results: [
        expect.objectContaining({
          exerciseId: attempt.exercises[0].exerciseId,
          correct: true,
        }) as unknown,
        expect.objectContaining({
          exerciseId: attempt.exercises[1].exerciseId,
          correct: true,
        }) as unknown,
      ],
      attemptPoints: 10,
    });
    expect(JSON.stringify(resumed.exercises)).not.toContain('correct');
    // Empezar de nuevo devuelve el mismo, con lo respondido.
    const restarted = (await start(LESSON_1).expect(200))
      .body as GrammarAttemptDto;
    expect(restarted).toEqual(resumed);

    expect((await list())[0]).toMatchObject({ openAttemptId: attempt.id });
    const detail = (
      await http().get(`/api/v1/grammar/lessons/${LESSON_1}`).expect(200)
    ).body as GrammarLessonDto;
    expect(detail.openAttemptId).toBe(attempt.id);

    // Intento de otro usuario: 404.
    const [{ id: otherId }] = await dataSource.query<{ id: string }[]>(
      `INSERT INTO users (name, timezone, cefr_level, new_words_per_day)
       VALUES ('otro-gramatica', 'UTC', 'A1', 5) RETURNING id`,
    );
    const [{ id: foreignId }] = await dataSource.query<{ id: string }[]>(
      `INSERT INTO grammar_attempts (user_id, lesson_id, exercises, status, total, started_at)
       SELECT $1, lesson_id, exercises, 'open', total, started_at
       FROM grammar_attempts WHERE id = $2 RETURNING id`,
      [otherId, attempt.id],
    );
    const foreign = await getAttempt(foreignId).expect(404);
    expect(foreign.body).toMatchObject({ code: 'GRAMMAR_ATTEMPT_NOT_FOUND' });
    await answer(foreignId, right[2]).expect(404);
    await finish(foreignId).expect(404);
    await getAttempt('not-a-uuid').expect(400);
    await dataSource.query('DELETE FROM users WHERE id = $1', [otherId]);

    // Terminado: ya no hay intento abierto y el GET lo muestra enviado.
    for (const body of right.slice(2)) {
      await answerOk(attempt.id, body);
    }
    await finish(attempt.id).expect(200);
    expect((await list())[0].openAttemptId).toBeNull();
    const done = (await getAttempt(attempt.id).expect(200))
      .body as GrammarAttemptDto;
    expect(done).toMatchObject({ status: 'submitted', attemptPoints: 70 });
    expect(done.results).toHaveLength(10);
    // Y empezar crea uno nuevo.
    const fresh = (await start(LESSON_1).expect(201)).body as GrammarAttemptDto;
    expect(fresh.id).not.toBe(attempt.id);
  });

  it('terminar: 400 si falta responder; el cuerpo completa los que faltan sin contar dos veces', async () => {
    const attempt = await startOk(LESSON_1);
    const right = await answersFor(attempt.id, () => true);
    for (const body of right.slice(0, 3)) {
      await answerOk(attempt.id, body);
    }
    const incomplete = await finish(attempt.id).expect(400);
    expect(incomplete.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'answers' }],
    });
    expect((await statsRow()).total_points).toBe(15 + 30);

    // Mandar todas: las 3 ya guardadas se ignoran (aunque ahora vengan mal).
    const wrong = await answersFor(attempt.id, () => false);
    const result = (
      await submit(attempt.id, [
        ...wrong.slice(0, 3),
        ...right.slice(3),
      ]).expect(200)
    ).body as GrammarAttemptResultDto;
    expect(result).toMatchObject({
      score: 10,
      firstPass: true,
      pointsAwarded: 7 * 5 + 20,
      attemptPoints: 10 * 5 + 20,
      progress: { pointsAwarded: 55, dailyBonus: 0, totalPoints: 100 },
    });
    expect(result.results.every((r) => r.correct)).toBe(true);
    expect(result.progress.newAchievements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'grammar-first' }) as unknown,
      ]),
    );
    expect(result.newAchievements).toEqual(result.progress.newAchievements);
    expect((await statsRow()).total_points).toBe(100);
  });

  it('terminar sin respuestas nuevas no cuenta como actividad del día', async () => {
    const attempt = await startOk(LESSON_1);
    const right = await answersFor(attempt.id, () => true);
    for (const body of right) {
      await answerOk(attempt.id, body);
    }
    // Al día siguiente termina: no mueve la racha ni da el bono diario.
    clock.set(new Date('2026-12-11T15:00:00Z'));
    const result = (await finish(attempt.id).expect(200))
      .body as GrammarAttemptResultDto;
    expect(result.progress).toMatchObject({
      pointsAwarded: 20,
      dailyBonus: 0,
      streakExtended: false,
    });
    expect(await statsRow()).toMatchObject({
      total_points: 50 + 30 + 20,
      last_study_on: '2026-12-10',
    });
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

  describe('según el nivel del usuario', () => {
    const B1_LESSON = 'b1-basics';
    const lessonStates = async () =>
      (await list()).map(({ slug, status, levelState, review }) => ({
        slug,
        status,
        levelState,
        review,
      }));
    const nextLesson = async () =>
      ((await http().get('/api/v1/dashboard').expect(200)).body as DashboardDto)
        .grammar.nextLesson?.slug ?? null;

    beforeAll(async () => {
      // Una lección B1 (copia de la 3) para probar el bloqueo por nivel.
      await dataSource.query(
        `INSERT INTO grammar_lessons (slug, "order", title, cefr_level, summary_es, content, exercises)
         SELECT $2, 4, 'Lección B1 (prueba)', 'B1', summary_es, content, exercises
         FROM grammar_lessons WHERE slug = $1`,
        [LESSON_3, B1_LESSON],
      );
    });

    afterAll(async () => {
      await dataSource.query('DELETE FROM grammar_lessons WHERE slug = $1', [
        B1_LESSON,
      ]);
    });

    it('A1: camino A1 → A2 (reto) y B1 bloqueado por nivel con CONTENT_LEVEL_LOCKED', async () => {
      await expect(lessonStates()).resolves.toEqual([
        {
          slug: LESSON_1,
          status: 'available',
          levelState: 'available',
          review: false,
        },
        {
          slug: LESSON_2,
          status: 'locked',
          levelState: 'available',
          review: false,
        },
        {
          slug: LESSON_3,
          status: 'locked',
          levelState: 'challenge',
          review: false,
        },
        {
          slug: B1_LESSON,
          status: 'locked',
          levelState: 'locked',
          review: false,
        },
      ]);
      // Ver la lección sí (D7); empezar un intento nuevo no.
      const byLevel = await http()
        .get(`/api/v1/grammar/lessons/${B1_LESSON}`)
        .expect(200);
      expect(byLevel.body).toMatchObject({
        slug: B1_LESSON,
        status: 'locked',
        levelState: 'locked',
      });
      const startByLevel = await start(B1_LESSON).expect(403);
      expect(startByLevel.body).toMatchObject({
        code: 'CONTENT_LEVEL_LOCKED',
        details: { requiredLevel: 'A2' },
      });
      const sequential = await start(LESSON_3).expect(403);
      expect(sequential.body).toMatchObject({ code: 'GRAMMAR_LESSON_LOCKED' });

      // Aprobar la última de A1 abre la primera del reto, nunca la B1.
      await play(LESSON_1, 8);
      const result = await play(LESSON_2, 8);
      expect(result.unlockedLesson).toEqual({
        slug: LESSON_3,
        title: expect.any(String) as unknown,
      });
      const last = await play(LESSON_3, 8);
      expect(last.unlockedLesson).toBeNull();
      await expect(nextLesson()).resolves.toBeNull();
      await start(B1_LESSON).expect(403);
    });

    it('A2: A1 es repaso; el camino empieza en A2 y B1 es el reto', async () => {
      await setLevel('A2');
      await expect(lessonStates()).resolves.toEqual([
        {
          slug: LESSON_1,
          status: 'available',
          levelState: 'available',
          review: true,
        },
        {
          slug: LESSON_2,
          status: 'available',
          levelState: 'available',
          review: true,
        },
        {
          slug: LESSON_3,
          status: 'available',
          levelState: 'available',
          review: false,
        },
        {
          slug: B1_LESSON,
          status: 'locked',
          levelState: 'challenge',
          review: false,
        },
      ]);
      await expect(nextLesson()).resolves.toBe(LESSON_3);
      // El repaso se abre sin orden y aprobarlo no abre nada.
      const review = await play(LESSON_2, 8);
      expect(review).toMatchObject({ firstPass: true, unlockedLesson: null });
      await expect(nextLesson()).resolves.toBe(LESSON_3);

      const own = await play(LESSON_3, 8);
      expect(own.unlockedLesson).toEqual({
        slug: B1_LESSON,
        title: 'Lección B1 (prueba)',
      });
      await expect(nextLesson()).resolves.toBe(B1_LESSON);
    });

    it('B2: todo es repaso y el panel no propone lección', async () => {
      await setLevel('B2');
      const states = await lessonStates();
      expect(states.every((s) => s.review && s.status === 'available')).toBe(
        true,
      );
      await expect(nextLesson()).resolves.toBeNull();
      await http().get(`/api/v1/grammar/lessons/${B1_LESSON}`).expect(200);
    });

    it('un intento abierto de una lección que quedó bloqueada al bajar de nivel se puede terminar (D7)', async () => {
      await setLevel('B1');
      const attempt = await startOk(B1_LESSON);
      const right = await answersFor(attempt.id, () => true);
      await answerOk(attempt.id, right[0]);

      await setLevel('A1');
      expect(
        (await list()).find((lesson) => lesson.slug === B1_LESSON),
      ).toMatchObject({
        status: 'locked',
        levelState: 'locked',
        openAttemptId: attempt.id,
      });
      // Empezar devuelve el abierto para continuarlo, no uno nuevo.
      const resumed = (await start(B1_LESSON).expect(200))
        .body as GrammarAttemptDto;
      expect(resumed.id).toBe(attempt.id);
      await getAttempt(attempt.id).expect(200);
      for (const body of right.slice(1)) {
        await answerOk(attempt.id, body);
      }
      const result = (await finish(attempt.id).expect(200))
        .body as GrammarAttemptResultDto;
      expect(result).toMatchObject({ passed: true, unlockedLesson: null });
      // Terminado, ya no se puede empezar otro.
      await start(B1_LESSON).expect(403);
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
        '/api/v1/grammar/attempts/{id}/answers',
        '/api/v1/grammar/attempts/{id}',
      ]),
    );
    const responsesOf = (path: string, method: string) =>
      Object.keys(
        (paths[path][method] as { responses: Record<string, unknown> })
          .responses,
      ).sort();
    expect(
      responsesOf('/api/v1/grammar/attempts/{id}/answers', 'post'),
    ).toEqual(['201', '400', '404', '409']);
    expect(responsesOf('/api/v1/grammar/attempts/{id}', 'get')).toEqual([
      '200',
      '400',
      '404',
    ]);
    expect(
      responsesOf('/api/v1/grammar/lessons/{slug}/attempts', 'post'),
    ).toEqual(['200', '201', '400', '403', '404']);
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
        'attemptPoints',
        'progress',
      ].sort(),
    );
    expect(schemas.GrammarAnswerResultDto.required?.sort()).toEqual(
      [
        'answered',
        'attemptPoints',
        'pointsAwarded',
        'progress',
        'result',
        'total',
      ].sort(),
    );
    expect(schemas.GrammarAttemptDto.required).toEqual(
      expect.arrayContaining(['status', 'results', 'attemptPoints']),
    );
    expect(schemas.GrammarAttemptDto.properties.results).toMatchObject({
      type: 'array',
      items: { $ref: '#/components/schemas/GrammarExerciseResultDto' },
    });
    expect(
      schemas.GrammarLessonSummaryDto.properties.openAttemptId,
    ).toMatchObject({ type: 'string', nullable: true });
    expect(schemas.GrammarLessonSummaryDto.required).toContain('openAttemptId');
    expect(schemas.GrammarLessonSummaryDto.properties.levelState).toMatchObject(
      { enum: ['available', 'challenge', 'locked'] },
    );
    expect(schemas.GrammarLessonSummaryDto.properties.review).toMatchObject({
      type: 'boolean',
    });
    expect(schemas.GrammarLessonSummaryDto.required).toEqual(
      expect.arrayContaining(['levelState', 'review']),
    );
    expect(schemas.SubmitGrammarAttemptDto.required ?? []).not.toContain(
      'answers',
    );
    expect(
      schemas.GrammarExerciseResultDto.properties.explanationEs,
    ).toMatchObject({ type: 'string', nullable: true });
    expect(
      schemas.GrammarExerciseResultDto.properties.translationEs,
    ).toMatchObject({ type: 'string', nullable: true });
    expect(schemas.GrammarExerciseResultDto.required).toContain(
      'translationEs',
    );
    expect(
      schemas.GrammarChoiceExerciseDto.properties.translationEs,
    ).toBeUndefined();
    expect(schemas.GrammarAnswerDto.required).toEqual(['exerciseId']);
    expect(schemas.DashboardDto.required).toContain('grammar');
    expect(schemas.DashboardGrammarDto.properties.nextLesson).toMatchObject({
      nullable: true,
    });
  });
});
