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
import { markerText } from '../src/content/example-text.js';
import { runSeed } from '../src/seed/run-seed.js';
import type { ExerciseDto } from '../src/study/dto/study-session.dto.js';
import type { Random } from '../src/study/exercise.rules.js';
import { RANDOM } from '../src/study/random.js';
import type { PlanItem } from '../src/study/session-plan.js';
import type {
  SurvivalAbandonResultDto,
  SurvivalAnswerResultDto,
  SurvivalRunDto,
  SurvivalStatusDto,
} from '../src/survival/dto/survival.dto.js';
import { setUserLevel } from './level-helpers.js';
import { createTestApp } from './setup-e2e.js';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'content');
/** 2026-12-10 10:00 en Bogotá (UTC-5). */
const START = new Date('2026-12-10T15:00:00Z');
/** Con este azar, `shuffle` no cambia el orden: el juego es predecible. */
const IDENTITY: Random = () => 0.999999;
/** Palabras extra para pasar de las 7 del fixture a más de 20. */
const EXTRA_WORDS = 20;

interface StatsRow {
  total_points: number;
  game_level: number;
  current_streak: number;
  longest_streak: number;
  last_study_on: string | null;
  best_survival_score: number;
}

describe('Supervivencia (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let userId: string;
  const clock = new FakeClock(START);
  /** Ids de todas las palabras, ordenados. */
  let wordIds: string[];
  let examples: Map<string, string>;

  const http = () => request(app.getHttpServer());
  const status = async (): Promise<SurvivalStatusDto> =>
    (await http().get('/api/v1/survival').expect(200))
      .body as SurvivalStatusDto;
  const start = () => http().post('/api/v1/survival-runs');
  const getRun = (id: string) => http().get(`/api/v1/survival-runs/${id}`);
  const abandon = (id: string) =>
    http().post(`/api/v1/survival-runs/${id}/abandon`);
  const answer = (runId: string, exerciseId: string, value: string) =>
    http()
      .post(`/api/v1/survival-runs/${runId}/answers`)
      .send({ exerciseId, answer: value });

  const statsRow = async (): Promise<StatsRow> => {
    const [row] = await dataSource.query<StatsRow[]>(
      `SELECT total_points, game_level, current_streak, longest_streak,
         last_study_on::text AS last_study_on, best_survival_score
       FROM user_stats WHERE user_id = $1`,
      [userId],
    );
    return row;
  };
  const userWordsSnapshot = () =>
    dataSource.query<unknown[]>(
      `SELECT word_id, box, next_review_on::text, correct_count, wrong_count,
         first_seen_on::text, last_reviewed_at, updated_at
       FROM user_words WHERE user_id = $1 ORDER BY word_id`,
      [userId],
    );

  /** Nivel de inglés del usuario (fase 7). */
  const setLevel = (level: CefrLevel) =>
    setUserLevel(dataSource, userId, level);

  /** Empieza las primeras `count` palabras con la caja de `boxFor`. */
  async function startWords(
    count: number,
    boxFor: (index: number) => number = () => 1,
  ): Promise<void> {
    for (const [index, wordId] of wordIds.slice(0, count).entries()) {
      await dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on,
           correct_count, wrong_count, first_seen_on, last_reviewed_at)
         VALUES ($1, $2, $3, '2026-12-20', 2, 1, '2026-12-01',
           '2026-12-05T15:00:00Z')`,
        [userId, wordId, boxFor(index)],
      );
    }
  }

  /** El ejercicio vigente tal como se guardó (con la respuesta). */
  const storedExercise = async (runId: string): Promise<PlanItem> => {
    const [{ current_exercise }] = await dataSource.query<
      { current_exercise: PlanItem }[]
    >('SELECT current_exercise FROM survival_runs WHERE id = $1', [runId]);
    return current_exercise;
  };
  const rightAnswer = async (
    runId: string,
    exercise: ExerciseDto,
  ): Promise<string> => {
    const item = await storedExercise(runId);
    if (exercise.type === 'write') {
      return markerText(examples.get(item.wordId)!)!;
    }
    return item.options!.find((o) => o.wordId === item.wordId)!.optionId;
  };
  const wrongAnswer = async (
    runId: string,
    exercise: ExerciseDto,
  ): Promise<string> => {
    if (exercise.type === 'write') {
      return 'definitely wrong';
    }
    const item = await storedExercise(runId);
    return item.options!.find((o) => o.wordId !== item.wordId)!.optionId;
  };

  /** Responde el ejercicio vigente; `correct` decide si bien o mal. */
  async function play(
    runId: string,
    exercise: ExerciseDto,
    correct: boolean,
  ): Promise<SurvivalAnswerResultDto> {
    const value = correct
      ? await rightAnswer(runId, exercise)
      : await wrongAnswer(runId, exercise);
    const response = await answer(runId, exercise.exerciseId, value).expect(
      200,
    );
    return response.body as SurvivalAnswerResultDto;
  }

  /** Juega con la secuencia de aciertos y fallos dada; devuelve la última. */
  async function playSequence(
    run: SurvivalRunDto,
    sequence: boolean[],
  ): Promise<SurvivalAnswerResultDto[]> {
    const results: SurvivalAnswerResultDto[] = [];
    let exercise = run.exercise!;
    for (const correct of sequence) {
      const result = await play(run.id, exercise, correct);
      results.push(result);
      if (!result.nextExercise) break;
      exercise = result.nextExercise;
    }
    return results;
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
    const [{ id: topicId }] = await dataSource.query<{ id: string }[]>(
      'SELECT id FROM topics ORDER BY slug LIMIT 1',
    );
    for (let i = 1; i <= EXTRA_WORDS; i++) {
      await dataSource.query(
        `INSERT INTO words (term, meaning_es, example_en, example_es,
           part_of_speech, cefr_level, topic_id, source)
         VALUES ($1, $2, $3, $4, 'noun', 'B1', $5, 'seed')`,
        [
          `extra${i}`,
          `significado ${i}`,
          `I wrote {{extra${i}}} on the board.`,
          `Escribí extra${i} en el tablero.`,
          topicId,
        ],
      );
    }
    const rows = await dataSource.query<{ id: string; example_en: string }[]>(
      'SELECT id, example_en FROM words ORDER BY id',
    );
    wordIds = rows.map((row) => row.id);
    examples = new Map(rows.map((row) => [row.id, row.example_en]));
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE survival_runs, attempts, study_sessions, user_words, user_achievements',
    );
    await dataSource.query(`DELETE FROM users WHERE id <> $1`, [userId]);
    await dataSource.query(
      `UPDATE user_stats SET total_points = 0, game_level = 1,
         current_streak = 2, longest_streak = 4, last_study_on = '2026-12-10',
         best_survival_score = 0
       WHERE user_id = $1`,
      [userId],
    );
    // B2: todas las palabras de los fixtures (A2, B1, B2) están disponibles.
    await setLevel('B2');
    clock.set(START);
  });

  afterAll(async () => {
    await app.close();
  });

  it('aplica la migración SurvivalRuns', async () => {
    await expect(dataSource.showMigrations()).resolves.toBe(false);
    const applied = await dataSource.query<{ name: string }[]>(
      'SELECT name FROM migrations',
    );
    expect(applied.map((row) => row.name)).toContain(
      'SurvivalRuns1796930000000',
    );
    expect((await statsRow()).best_survival_score).toBe(0);
  });

  it('está bloqueada con menos de 20 palabras empezadas', async () => {
    await startWords(19);
    await expect(status()).resolves.toEqual({
      unlocked: false,
      startedWords: 19,
      requiredWords: 20,
      bestScore: 0,
      openRunId: null,
    });
    const response = await start().expect(409);
    expect(response.body).toMatchObject({
      statusCode: 409,
      code: 'SURVIVAL_LOCKED',
    });
    const [{ count }] = await dataSource.query<{ count: number }[]>(
      'SELECT COUNT(*)::int AS count FROM survival_runs',
    );
    expect(count).toBe(0);
  });

  it('se desbloquea con 20 y mantiene una sola partida abierta', async () => {
    await startWords(20);
    const created = (await start().expect(201)).body as SurvivalRunDto;
    expect(created).toMatchObject({
      status: 'open',
      finishedReason: null,
      lives: 5,
      maxLives: 5,
      score: 0,
      bestScore: 0,
      pointsAwarded: 0,
    });
    expect(created.exercise).toMatchObject({
      type: 'choice',
      isNew: false,
      isRetry: false,
      answered: false,
      presentation: null,
      result: null,
    });

    const again = (await start().expect(200)).body as SurvivalRunDto;
    expect(again).toEqual(created);
    expect((await getRun(created.id).expect(200)).body).toEqual(created);
    await expect(status()).resolves.toEqual({
      unlocked: true,
      startedWords: 20,
      requiredWords: 20,
      bestScore: 0,
      openRunId: created.id,
    });
    const [{ count }] = await dataSource.query<{ count: number }[]>(
      `SELECT COUNT(*)::int AS count FROM survival_runs WHERE status = 'open'`,
    );
    expect(count).toBe(1);
  });

  it('solo cuentan y salen las palabras disponibles o del nivel reto ya empezadas (las pausadas no)', async () => {
    // 20 palabras B1 de relleno y `follow up` (B2).
    const [{ id: followUp }] = await dataSource.query<{ id: string }[]>(
      `SELECT id FROM words WHERE term = 'follow up'`,
    );
    const extras = await dataSource.query<{ id: string }[]>(
      `SELECT id FROM words WHERE term LIKE 'extra%' ORDER BY id LIMIT 20`,
    );
    for (const id of [followUp, ...extras.map((row) => row.id)]) {
      await dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on,
           correct_count, wrong_count, first_seen_on, last_reviewed_at)
         VALUES ($1, $2, 3, '2026-12-20', 2, 1, '2026-12-01',
           '2026-12-05T15:00:00Z')`,
        [userId, id],
      );
    }

    // En B1, `follow up` (B2) es del nivel reto y ya está empezada: cuenta
    // (D2).
    await setLevel('B1');
    await expect(status()).resolves.toMatchObject({
      unlocked: true,
      startedWords: 21,
    });

    // En A2 las 20 B1 son del nivel reto (cuentan) y `follow up` queda en
    // pausa: ni cuenta ni sale.
    await setLevel('A2');
    await expect(status()).resolves.toMatchObject({
      unlocked: true,
      startedWords: 20,
    });
    const run = (await start().expect(201)).body as SurvivalRunDto;
    const results = await playSequence(run, Array<boolean>(21).fill(true));
    expect(results).toHaveLength(20);
    expect(results.at(-1)).toMatchObject({
      finished: true,
      finishedReason: 'cleared',
    });
    const [{ used_word_ids }] = await dataSource.query<
      { used_word_ids: string[] }[]
    >('SELECT used_word_ids FROM survival_runs WHERE id = $1', [run.id]);
    expect(used_word_ids).toHaveLength(20);
    expect(used_word_ids).not.toContain(followUp);

    // En A1 las 20 B1 quedan en pausa (dos niveles por encima): bloqueada
    // otra vez.
    await setLevel('A1');
    await expect(status()).resolves.toMatchObject({
      unlocked: false,
      startedWords: 0,
    });
    const locked = await start().expect(409);
    expect(locked.body).toMatchObject({ code: 'SURVIVAL_LOCKED' });
  });

  it('no filtra la respuesta del ejercicio', async () => {
    // Cajas 1–2 dan `choice`; 3–5 dan `write`.
    await startWords(20, (i) => (i % 2 === 0 ? 1 : 4));
    const run = (await start().expect(201)).body as SurvivalRunDto;
    const results = await playSequence(run, [true, true, true]);
    const exercises = [run.exercise!, ...results.map((r) => r.nextExercise!)];
    expect(new Set(exercises.map((e) => e.type))).toEqual(
      new Set(['choice', 'write']),
    );

    for (const exercise of exercises) {
      const json = JSON.stringify(exercise);
      expect(json).not.toContain('{{');
      if (exercise.type === 'choice') {
        // Las opciones solo llevan ids opacos, nunca ids de palabras.
        for (const option of exercise.options) {
          expect(wordIds).not.toContain(option.id);
        }
      } else {
        const item = { wordId: exercise.word.id };
        const expected = markerText(examples.get(item.wordId)!)!;
        expect(json).not.toContain(expected);
        expect(exercise.word).not.toHaveProperty('term');
      }
    }
    // El ejercicio vigente leído por GET tampoco la expone.
    const current = (await getRun(run.id).expect(200)).body as SurvivalRunDto;
    expect(JSON.stringify(current)).not.toContain('wordId');
  });

  it('trae la pista sin la respuesta y needsHint según wrongCount', async () => {
    // Cajas 1–2 dan `choice`; 3–5 dan `write`. Las impares fallaron 3 veces.
    await startWords(20, (i) => (i % 2 === 0 ? 1 : 4));
    await dataSource.query(
      'UPDATE user_words SET wrong_count = 3 WHERE user_id = $1 AND word_id = ANY($2)',
      [userId, wordIds.slice(0, 20).filter((_, i) => i % 2 === 1)],
    );
    const hard = new Set(wordIds.slice(0, 20).filter((_, i) => i % 2 === 1));

    const run = (await start().expect(201)).body as SurvivalRunDto;
    const reloaded = (await getRun(run.id).expect(200)).body as SurvivalRunDto;
    expect(reloaded.exercise!.hint).toEqual(run.exercise!.hint);

    const exercises: ExerciseDto[] = [run.exercise!];
    let current = run.exercise!;
    for (let i = 0; i < 4; i++) {
      const item = await storedExercise(run.id);
      expect(JSON.stringify(item)).not.toContain('hint');
      const correct =
        current.type === 'write'
          ? markerText(examples.get(item.wordId)!)!
          : item.options!.find((o) => o.wordId === item.wordId)!.optionId;
      const hint = JSON.stringify(current.hint).toLowerCase();
      if (current.type === 'choice') {
        expect(current.hint.eliminatedOptionIds).toHaveLength(2);
        expect(current.hint.eliminatedOptionIds).not.toContain(correct);
        const meaning = current.options.find((o) => o.id === correct)!.text;
        expect(hint).not.toContain(meaning.toLowerCase());
      } else {
        expect(hint).not.toContain(correct.toLowerCase());
        expect(current.hint).toMatchObject({
          firstLetter: correct[0],
          // La respuesta puede ser una expresión ("follow up"): el largo no cuenta los espacios.
          length: correct.replace(/\s+/g, '').length,
          wordCount: correct.trim().split(/\s+/).length,
        });
      }
      expect(current.needsHint).toBe(hard.has(current.word.id));
      const result = await play(run.id, current, true);
      current = result.nextExercise!;
      exercises.push(current);
    }
    expect(new Set(exercises.map((e) => e.type))).toEqual(
      new Set(['choice', 'write']),
    );
  });

  it('una partida hasta perder: vidas, puntos por acierto al instante, actividad y récord', async () => {
    // La última actividad fue ayer: la primera respuesta mueve la racha.
    await dataSource.query(
      `UPDATE user_stats SET last_study_on = '2026-12-09' WHERE user_id = $1`,
      [userId],
    );
    await startWords(20, (i) => (i < 10 ? 2 : 3));
    const before = await userWordsSnapshot();
    const run = (await start().expect(201)).body as SurvivalRunDto;

    const results = await playSequence(run, [
      true,
      false,
      true,
      false,
      true,
      false,
      false,
      false,
    ]);
    expect(results.map((r) => [r.correct, r.lives, r.score])).toEqual([
      [true, 5, 1],
      [false, 4, 1],
      [true, 4, 2],
      [false, 3, 2],
      [true, 3, 3],
      [false, 2, 3],
      [false, 1, 3],
      [false, 0, 3],
    ]);
    // Cada acierto acredita 5 al instante; `pointsAwarded` es lo acreditado
    // en la partida hasta ahora.
    expect(results.map((r) => r.progress.pointsAwarded)).toEqual([
      5, 0, 5, 0, 5, 0, 0, 0,
    ]);
    expect(results.map((r) => r.pointsAwarded)).toEqual([
      5, 5, 10, 10, 15, 15, 15, 15,
    ]);
    // La primera respuesta del día da el bono diario y mueve la racha; las
    // demás no.
    expect(results[0].progress).toMatchObject({
      dailyBonus: 30,
      totalPoints: 35,
      currentStreak: 3,
      streakExtended: true,
    });
    expect(results[1].progress).toMatchObject({
      pointsAwarded: 0,
      dailyBonus: 0,
      totalPoints: 35,
      streakExtended: false,
    });
    for (const result of results.slice(0, -1)) {
      expect(result).toMatchObject({
        finished: false,
        finishedReason: null,
        isNewRecord: false,
      });
      expect(result.newAchievements).toEqual(result.progress.newAchievements);
      expect(result.nextExercise).not.toBeNull();
    }
    const last = results.at(-1)!;
    expect(last).toMatchObject({
      finished: true,
      finishedReason: 'lost',
      lives: 0,
      score: 3,
      pointsAwarded: 15,
      isNewRecord: true,
      nextExercise: null,
    });
    expect(Object.keys(last.correctAnswer).sort()).toEqual([
      'meaningEs',
      'term',
      'text',
    ]);

    // Terminar no vuelve a sumar los aciertos: 15 de la partida + 30 de bono diario.
    expect(last.progress).toMatchObject({ pointsAwarded: 0, totalPoints: 45 });
    await expect(statsRow()).resolves.toEqual({
      total_points: 45,
      game_level: 1,
      current_streak: 3,
      longest_streak: 4,
      last_study_on: '2026-12-10',
      best_survival_score: 3,
    });
    // El repaso espaciado no cambia.
    await expect(userWordsSnapshot()).resolves.toEqual(before);

    const finished = (await getRun(run.id).expect(200)).body as SurvivalRunDto;
    expect(finished).toMatchObject({
      status: 'finished',
      finishedReason: 'lost',
      lives: 0,
      score: 3,
      bestScore: 3,
      exercise: null,
      pointsAwarded: 15,
    });
    expect((await status()).openRunId).toBeNull();

    const response = await answer(
      run.id,
      results.at(-2)!.nextExercise!.exerciseId,
      'x',
    ).expect(409);
    expect(response.body).toMatchObject({ code: 'SURVIVAL_RUN_FINISHED' });
  });

  it('termina como cleared al responder todas las palabras, sin repetir y con el tipo según la caja', async () => {
    await startWords(20, (i) => (i < 10 ? 1 : 5));
    const boxes = new Map(
      (
        await dataSource.query<{ word_id: string; box: number }[]>(
          'SELECT word_id, box FROM user_words WHERE user_id = $1',
          [userId],
        )
      ).map((row) => [row.word_id, row.box]),
    );
    const run = (await start().expect(201)).body as SurvivalRunDto;
    const seen: string[] = [];
    let exercise: ExerciseDto | null = run.exercise;
    let last: SurvivalAnswerResultDto | null = null;
    while (exercise) {
      seen.push(exercise.word.id);
      expect(exercise.type).toBe(
        boxes.get(exercise.word.id)! <= 2 ? 'choice' : 'write',
      );
      last = await play(run.id, exercise, true);
      exercise = last.nextExercise;
    }
    expect(seen).toHaveLength(20);
    expect(new Set(seen)).toEqual(new Set(boxes.keys()));
    expect(last).toMatchObject({
      finished: true,
      finishedReason: 'cleared',
      lives: 5,
      score: 20,
      pointsAwarded: 100,
      isNewRecord: true,
      progress: { pointsAwarded: 5, totalPoints: 100 },
    });
    // El récord se registra antes de evaluar los logros.
    expect(last!.newAchievements.map((a) => a.code)).toContain('survival-10');
    expect((await statsRow()).total_points).toBe(100);
  });

  it('empatar el récord no es récord nuevo', async () => {
    await dataSource.query(
      'UPDATE user_stats SET best_survival_score = 2 WHERE user_id = $1',
      [userId],
    );
    await startWords(20);
    const run = (await start().expect(201)).body as SurvivalRunDto;
    expect(run.bestScore).toBe(2);
    const results = await playSequence(run, [
      true,
      true,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(results.at(-1)).toMatchObject({
      finishedReason: 'lost',
      score: 2,
      pointsAwarded: 10,
      isNewRecord: false,
    });
    expect((await statsRow()).best_survival_score).toBe(2);
  });

  it('abandonar termina la partida; los puntos ya acreditados se conservan y no se suman otra vez', async () => {
    await startWords(20);
    const run = (await start().expect(201)).body as SurvivalRunDto;
    await playSequence(run, [true, false, true]);
    expect((await statsRow()).total_points).toBe(10);

    const abandoned = (await abandon(run.id).expect(200))
      .body as SurvivalAbandonResultDto;
    expect(abandoned).toMatchObject({
      id: run.id,
      status: 'finished',
      finishedReason: 'abandoned',
      lives: 4,
      score: 2,
      bestScore: 2,
      exercise: null,
      pointsAwarded: 10,
      progress: {
        pointsAwarded: 0,
        dailyBonus: 0,
        totalPoints: 10,
        streakExtended: false,
      },
    });
    expect(abandoned.newAchievements).toEqual(
      abandoned.progress.newAchievements,
    );
    expect(await statsRow()).toMatchObject({
      total_points: 10,
      best_survival_score: 2,
      current_streak: 2,
      last_study_on: '2026-12-10',
    });

    const again = await abandon(run.id).expect(409);
    expect(again.body).toMatchObject({ code: 'SURVIVAL_RUN_FINISHED' });

    // Ya no hay partida abierta: se puede empezar otra.
    const next = (await start().expect(201)).body as SurvivalRunDto;
    expect(next.id).not.toBe(run.id);
    expect(next.bestScore).toBe(2);
  });

  describe('errores', () => {
    beforeEach(() => startWords(20));

    it('404 SURVIVAL_RUN_NOT_FOUND con una partida inexistente', async () => {
      const id = '00000000-0000-4000-8000-000000000000';
      for (const response of [
        await getRun(id).expect(404),
        await abandon(id).expect(404),
        await answer(id, id, 'x').expect(404),
      ]) {
        expect(response.body).toMatchObject({
          statusCode: 404,
          code: 'SURVIVAL_RUN_NOT_FOUND',
        });
      }
    });

    it('400 VALIDATION_ERROR con un id inválido o una respuesta vacía', async () => {
      await getRun('no-es-uuid').expect(400);
      const run = (await start().expect(201)).body as SurvivalRunDto;
      const response = await answer(
        run.id,
        run.exercise!.exerciseId,
        '   ',
      ).expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('400 VALIDATION_ERROR en choice con un id que no es una opción', async () => {
      const run = (await start().expect(201)).body as SurvivalRunDto;
      expect(run.exercise!.type).toBe('choice');
      const response = await answer(
        run.id,
        run.exercise!.exerciseId,
        run.exercise!.word.id,
      ).expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      // No cuenta como respuesta.
      const current = (await getRun(run.id).expect(200)).body as SurvivalRunDto;
      expect(current).toMatchObject({ lives: 5, score: 0 });
      expect(current.exercise!.exerciseId).toBe(run.exercise!.exerciseId);
    });

    it('409 EXERCISE_ALREADY_ANSWERED si el ejercicio no es el vigente', async () => {
      const run = (await start().expect(201)).body as SurvivalRunDto;
      await play(run.id, run.exercise!, true);
      const repeated = await answer(
        run.id,
        run.exercise!.exerciseId,
        'x',
      ).expect(409);
      expect(repeated.body).toMatchObject({
        code: 'EXERCISE_ALREADY_ANSWERED',
      });
      const unknown = await answer(
        run.id,
        '00000000-0000-4000-8000-000000000000',
        'x',
      ).expect(409);
      expect(unknown.body).toMatchObject({
        code: 'EXERCISE_ALREADY_ANSWERED',
      });
    });

    it('la partida de otro usuario no existe para el usuario actual', async () => {
      const [{ id: other }] = await dataSource.query<{ id: string }[]>(
        `INSERT INTO users (name, timezone, cefr_level, new_words_per_day)
         VALUES ('Otra', 'America/Bogota', 'B1', 10) RETURNING id`,
      );
      const [{ id: runId }] = await dataSource.query<{ id: string }[]>(
        `INSERT INTO survival_runs (user_id, status, lives, started_at)
         VALUES ($1, 'open', 5, now()) RETURNING id`,
        [other],
      );
      await getRun(runId).expect(404);
      await abandon(runId).expect(404);
    });
  });

  it('documenta las rutas y los DTO en Swagger', async () => {
    const response = await http().get('/api/docs-json').expect(200);
    const document = response.body as {
      paths: Record<string, unknown>;
      components: { schemas: Record<string, unknown> };
    };
    expect(Object.keys(document.paths)).toEqual(
      expect.arrayContaining([
        '/api/v1/survival',
        '/api/v1/survival-runs',
        '/api/v1/survival-runs/{id}',
        '/api/v1/survival-runs/{id}/answers',
        '/api/v1/survival-runs/{id}/abandon',
      ]),
    );
    expect(Object.keys(document.components.schemas)).toEqual(
      expect.arrayContaining([
        'SurvivalStatusDto',
        'SurvivalRunDto',
        'SurvivalAnswerResultDto',
        'SurvivalCorrectAnswerDto',
      ]),
    );
    const required = (name: string) =>
      (document.components.schemas[name] as { required?: string[] }).required;
    expect(required('SurvivalAnswerResultDto')).toContain('progress');
    expect(required('SurvivalAbandonResultDto')).toContain('progress');
    expect(required('SurvivalStatusDto')).toContain('openRunId');
  });
});
