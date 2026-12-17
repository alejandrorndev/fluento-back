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
import { ReviewService } from '../src/review/review.service.js';
import { runSeed } from '../src/seed/run-seed.js';
import type {
  AnswerResultDto,
  CompleteSessionResponseDto,
  ExerciseDto,
  StudySessionDto,
} from '../src/study/dto/study-session.dto.js';
import type { Random } from '../src/study/exercise.rules.js';
import { RANDOM } from '../src/study/random.js';
import type { PlanItem } from '../src/study/session-plan.js';
import { setUserLevel } from './level-helpers.js';
import { createTestApp } from './setup-e2e.js';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'content');
/** 2026-12-10 10:00 en Bogotá. */
const START = new Date('2026-12-10T15:00:00Z');
/** Con este azar, `shuffle` no cambia el orden: el plan es predecible. */
const IDENTITY: Random = () => 0.999999;
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

interface WordRow {
  id: string;
  term: string;
  meaning_es: string;
  example_en: string;
  topic_id: string;
}

describe('Sesiones de estudio (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let userId: string;
  const clock = new FakeClock(START);
  let random: Random = IDENTITY;
  let words: Map<string, WordRow>;
  let byId: Map<string, WordRow>;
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
  const complete = (sessionId: string) =>
    http().post(`/api/v1/study-sessions/${sessionId}/complete`);
  const getSession = (sessionId: string) =>
    http().get(`/api/v1/study-sessions/${sessionId}`);

  const termOf = (exercise: ExerciseDto) => byId.get(exercise.word.id)!.term;
  /**
   * Id opaco de la opción correcta. La API no lo revela, así que se lee del
   * plan guardado en la base.
   */
  const correctOptionId = async (
    sessionId: string,
    exerciseId: string,
  ): Promise<string> => {
    const [{ plan }] = await dataSource.query<{ plan: PlanItem[] }[]>(
      'SELECT plan FROM study_sessions WHERE id = $1',
      [sessionId],
    );
    const item = plan.find((i) => i.exerciseId === exerciseId)!;
    return item.options!.find((o) => o.wordId === item.wordId)!.optionId;
  };
  const rightAnswer = async (
    sessionId: string,
    exercise: ExerciseDto,
  ): Promise<string> =>
    exercise.type === 'choice'
      ? correctOptionId(sessionId, exercise.exerciseId)
      : markerText(byId.get(exercise.word.id)!.example_en)!;
  const wrongAnswer = async (
    sessionId: string,
    exercise: ExerciseDto,
  ): Promise<string> => {
    if (exercise.type === 'write') return 'zzz';
    const correct = await correctOptionId(sessionId, exercise.exerciseId);
    return exercise.options.find((o) => o.id !== correct)!.id;
  };

  /** Fila de `user_words` para una palabra ya empezada. */
  const setProgress = (
    term: string,
    box: number,
    nextReviewOn: string,
    firstSeenOn = '2026-12-01',
  ) =>
    dataSource.query(
      `INSERT INTO user_words (user_id, word_id, box, next_review_on, first_seen_on, last_reviewed_at)
       VALUES ($1, $2, $3, $4, $5, now())`,
      [userId, words.get(term)!.id, box, nextReviewOn, firstSeenOn],
    );
  const setNewWordsPerDay = (count: number) =>
    dataSource.query('UPDATE users SET new_words_per_day = $1 WHERE id = $2', [
      count,
      userId,
    ]);
  /** Nivel de inglés del usuario (fase 7). */
  const setLevel = (level: CefrLevel) =>
    setUserLevel(dataSource, userId, level);
  const userWord = async (term: string) => {
    const rows = await dataSource.query<
      {
        box: number;
        next_review_on: string;
        correct_count: number;
        wrong_count: number;
        first_seen_on: string;
      }[]
    >(
      `SELECT box, next_review_on::text, correct_count, wrong_count, first_seen_on::text
       FROM user_words WHERE user_id = $1 AND word_id = $2`,
      [userId, words.get(term)!.id],
    );
    return rows[0];
  };

  /** Responde todos los ejercicios sin responder, bien o mal según `wrong`. */
  async function answerAll(
    session: StudySessionDto,
    wrong: (term: string) => boolean = () => false,
  ): Promise<void> {
    let current = session;
    for (;;) {
      const next = current.exercises.find((e) => !e.answered);
      if (!next) return;
      const value = wrong(termOf(next))
        ? await wrongAnswer(current.id, next)
        : await rightAnswer(current.id, next);
      await answer(current.id, next.exerciseId, value).expect(201);
      current = (await getSession(current.id).expect(200))
        .body as StudySessionDto;
    }
  }

  beforeAll(async () => {
    app = await createTestApp((builder) =>
      builder
        .overrideProvider(CLOCK)
        .useValue(clock)
        .overrideProvider(RANDOM)
        .useValue(() => random()),
    );
    dataSource = app.get(DataSource);
    userId = app.get<AppConfigType>(appConfig.KEY).defaultUserId;
    await dataSource.query('TRUNCATE words, topics, users CASCADE');
    await runSeed(dataSource, { contentDir: FIXTURES, defaultUserId: userId });
    const rows = await dataSource.query<WordRow[]>(
      'SELECT id, term, meaning_es, example_en, topic_id FROM words',
    );
    words = new Map(rows.map((row) => [row.term, row]));
    byId = new Map(rows.map((row) => [row.id, row]));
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
    await dataSource.query(
      `UPDATE user_stats SET total_points = 0, game_level = 1, current_streak = 0,
         longest_streak = 0, last_study_on = NULL`,
    );
    await dataSource.query(`DELETE FROM words WHERE source = 'user'`);
    await setNewWordsPerDay(10);
    // B2: todas las palabras de los fixtures (A2, B1, B2) están disponibles.
    await setLevel('B2');
    clock.set(START);
    random = IDENTITY;
  });

  afterAll(async () => {
    await app.close();
  });

  it('aplica la migración StudySessions', async () => {
    await expect(dataSource.showMigrations()).resolves.toBe(false);
    const applied = await dataSource.query<{ name: string }[]>(
      'SELECT name FROM migrations',
    );
    expect(applied.map((row) => row.name)).toContain(
      'StudySessions1796920542160',
    );
  });

  describe('recorrido completo', () => {
    it('crear, retomar, responder, reintentar, completar y leer el resumen', async () => {
      await setProgress('agenda', 3, '2026-12-10');

      // Crear: un repaso `write` y 6 palabras nuevas `choice`.
      const created = await start().expect(201);
      const session = created.body as StudySessionDto;
      expect(session).toMatchObject({
        status: 'open',
        topicId: null,
        startedAt: START.toISOString(),
        completedAt: null,
        progress: {
          answered: 0,
          total: 7,
          consecutiveCorrect: 0,
          pointsEarned: 0,
        },
        summary: null,
      });
      const [write, ...news] = session.exercises;
      expect(write).toMatchObject({
        type: 'write',
        isNew: false,
        isRetry: false,
      });
      expect(termOf(write)).toBe('agenda');
      expect(news).toHaveLength(6);
      for (const exercise of news) {
        expect(exercise).toMatchObject({
          type: 'choice',
          isNew: true,
          isRetry: false,
        });
        expect(exercise.presentation).not.toBeNull();
      }

      // Volver a crear devuelve la misma, aunque se envíe otro tema.
      const again = await start({ topicId: topics.travel }).expect(200);
      expect(again.body).toEqual(session);

      // Choice correcto.
      const first = news[0];
      const firstWord = byId.get(first.word.id)!;
      const firstOption = await correctOptionId(session.id, first.exerciseId);
      const correct = await answer(
        session.id,
        first.exerciseId,
        firstOption,
      ).expect(201);
      expect(correct.body).toEqual({
        exerciseId: first.exerciseId,
        isCorrect: true,
        answerGiven: firstOption,
        correctAnswer: firstWord.meaning_es,
        word: expect.objectContaining({
          id: first.word.id,
          term: firstWord.term,
          meaningEs: firstWord.meaning_es,
          exampleEn: firstWord.example_en.replace(/\{\{|\}\}/g, ''),
        }) as unknown,
        points: { base: 10, streakBonus: 0, total: 10 },
        review: { previousBox: null, newBox: 2, nextReviewOn: '2026-12-12' },
        retryExercise: null,
        sessionProgress: {
          answered: 1,
          total: 7,
          consecutiveCorrect: 1,
          pointsEarned: 10,
        },
        // Primera respuesta del día: 10 más el bono diario (corte 5.1).
        stats: { totalPoints: 40, gameLevel: 1 },
        progress: {
          pointsAwarded: 10,
          dailyBonus: 30,
          totalPoints: 40,
          gameLevel: 1,
          currentStreak: 1,
          streakExtended: true,
          newAchievements: [],
        },
      });
      await expect(userWord(firstWord.term)).resolves.toMatchObject({
        box: 2,
        next_review_on: '2026-12-12',
        first_seen_on: '2026-12-10',
        correct_count: 1,
        wrong_count: 0,
      });

      // Write incorrecto: aparece el reintento al final.
      const wrong = await answer(
        session.id,
        write.exerciseId,
        '  Agendas ',
      ).expect(201);
      const wrongBody = wrong.body as AnswerResultDto;
      expect(wrongBody.progress).toMatchObject({
        pointsAwarded: 0,
        dailyBonus: 0,
        totalPoints: 40,
        streakExtended: false,
      });
      expect(wrongBody).toMatchObject({
        isCorrect: false,
        answerGiven: '  Agendas ',
        correctAnswer: 'agenda',
        points: { base: 0, streakBonus: 0, total: 0 },
        review: { previousBox: 3, newBox: 1, nextReviewOn: '2026-12-11' },
        sessionProgress: {
          answered: 2,
          total: 8,
          consecutiveCorrect: 0,
          pointsEarned: 10,
        },
      });
      const retry = wrongBody.retryExercise!;
      expect(retry).toMatchObject({
        type: 'write',
        isRetry: true,
        isNew: false,
        answered: false,
        presentation: null,
        options: null,
        result: null,
        word: { id: write.word.id },
      });
      expect(retry.exerciseId).not.toBe(write.exerciseId);

      const midway = (await getSession(session.id).expect(200))
        .body as StudySessionDto;
      expect(midway.exercises).toHaveLength(8);
      expect(midway.exercises[7]).toEqual(retry);
      const {
        retryExercise: _r,
        sessionProgress: _p,
        stats: _s,
        progress: _pr,
        ...firstResult
      } = correct.body as AnswerResultDto;
      expect(midway.exercises[1]).toMatchObject({
        answered: true,
        result: firstResult,
      });

      // Las otras 5 nuevas, bien: el quinto acierto seguido da el bono.
      const results: AnswerResultDto[] = [];
      for (const exercise of news.slice(1)) {
        const res = await answer(
          session.id,
          exercise.exerciseId,
          await correctOptionId(session.id, exercise.exerciseId),
        ).expect(201);
        results.push(res.body as AnswerResultDto);
      }
      expect(results.map((r) => r.points.total)).toEqual([10, 10, 10, 10, 30]);
      expect(results.map((r) => r.progress.pointsAwarded)).toEqual([
        10, 10, 10, 10, 30,
      ]);
      // Con agenda, luggage, book y delay empezadas, el tema travel queda
      // completo al responder (los logros se evalúan en cada respuesta).
      expect(
        results.flatMap((r) => r.progress.newAchievements.map((a) => a.code)),
      ).toEqual(['topic-complete']);
      expect(results[4].points).toEqual({
        base: 10,
        streakBonus: 20,
        total: 30,
      });

      // Falta el reintento: no se puede completar.
      const notFinished = await complete(session.id).expect(409);
      expect(notFinished.body).toMatchObject({ code: 'SESSION_NOT_FINISHED' });

      // Reintento correcto: 0 puntos, caja y contadores sin cambio, racha intacta.
      const retried = await answer(
        session.id,
        retry.exerciseId,
        'agenda',
      ).expect(201);
      expect(retried.body).toMatchObject({
        isCorrect: true,
        points: { base: 0, streakBonus: 0, total: 0 },
        review: null,
        retryExercise: null,
        sessionProgress: {
          answered: 8,
          total: 8,
          consecutiveCorrect: 5,
          pointsEarned: 80,
        },
      });
      await expect(userWord('agenda')).resolves.toMatchObject({
        box: 1,
        next_review_on: '2026-12-11',
        correct_count: 0,
        wrong_count: 1,
      });

      // Completar y leer.
      clock.set(new Date('2026-12-10T15:30:00Z'));
      const done = await complete(session.id).expect(200);
      // 80 de las respuestas; el bono diario lo dio la primera respuesta y
      // completar no da bono ni mueve la racha (corte 5.1).
      const summary = {
        pointsEarned: 80,
        dailyBonus: 0,
        correctCount: 6,
        wrongCount: 1,
        newWords: 6,
        levelBefore: 1,
        levelAfter: 2,
        streakBefore: 1,
        streakAfter: 1,
        isNewStreakRecord: false,
        totalPoints: 110,
        missedWords: [{ term: 'agenda', meaningEs: 'orden del día' }],
      };
      const firstSession = [expect.objectContaining({ code: 'first-session' })];
      expect(done.body).toEqual({
        summary,
        newAchievements: firstSession,
        progress: {
          pointsAwarded: 0,
          dailyBonus: 0,
          totalPoints: 110,
          gameLevel: 2,
          currentStreak: 1,
          streakExtended: false,
          newAchievements: firstSession,
        },
      });

      const read = (await getSession(session.id).expect(200))
        .body as StudySessionDto;
      expect(read).toMatchObject({
        status: 'completed',
        completedAt: '2026-12-10T15:30:00.000Z',
        summary,
      });
      expect(read.exercises.every((e) => e.answered && e.result)).toBe(true);
    });

    it('sin cuerpo también crea la sesión', async () => {
      await start().expect(201);
    });

    it('dos creaciones simultáneas devuelven la misma sesión', async () => {
      const [a, b] = await Promise.all([start(), start()]);

      expect([a.status, b.status].sort()).toEqual([200, 201]);
      expect((a.body as StudySessionDto).id).toBe(
        (b.body as StudySessionDto).id,
      );
      const [{ count }] = await dataSource.query<{ count: string }[]>(
        'SELECT count(*) FROM study_sessions',
      );
      expect(Number(count)).toBe(1);
    });
  });

  describe('nunca revela la respuesta antes de responder', () => {
    it('los ejercicios sin responder no traen la respuesta correcta', async () => {
      await setProgress('agenda', 3, '2026-12-10');
      await setProgress('delay', 1, '2026-12-10');
      await setNewWordsPerDay(1);

      const session = (await start().expect(201)).body as StudySessionDto;

      const [writeEx, reviewChoice, newChoice] = session.exercises;
      for (const exercise of session.exercises) {
        expect(exercise.result).toBeNull();
        expect(JSON.stringify(exercise)).not.toContain('correctAnswer');
      }
      // choice: los ids de las opciones son opacos. Ninguno coincide con el id
      // de la palabra del ejercicio ni con el de ninguna palabra, así que la
      // opción correcta no se puede deducir del payload.
      const wordIds = new Set(byId.keys());
      const optionIds: string[] = [];
      for (const exercise of session.exercises) {
        if (exercise.type !== 'choice') continue;
        expect(exercise.options).toHaveLength(4);
        for (const option of exercise.options) {
          expect(option.id).not.toBe(exercise.word.id);
          expect(wordIds.has(option.id)).toBe(false);
          optionIds.push(option.id);
        }
      }
      expect(optionIds.length).toBeGreaterThan(0);
      expect(new Set(optionIds).size).toBe(optionIds.length);
      // write: sin `term`, sin la frase completa ni la palabra.
      expect(writeEx.type).toBe('write');
      expect(writeEx.word).not.toHaveProperty('term');
      expect(writeEx).toMatchObject({
        prompt: {
          exampleEnWithBlank: 'Please send the ____ before the call.',
          meaningEs: 'orden del día',
        },
        presentation: null,
        options: null,
      });
      expect(JSON.stringify(writeEx).toLowerCase()).not.toContain('agenda');
      // choice de repaso: sin tarjeta de presentación (que mostraría el significado).
      expect(reviewChoice).toMatchObject({
        type: 'choice',
        isNew: false,
        presentation: null,
      });
      expect(
        reviewChoice.type === 'choice' && reviewChoice.options,
      ).toHaveLength(4);
      // Solo una palabra nueva trae la tarjeta, a propósito.
      expect(newChoice).toMatchObject({ isNew: true });
      expect(newChoice.presentation).not.toBeNull();
    });
  });

  describe('pista (hint) y needsHint', () => {
    /** La respuesta correcta de un ejercicio, como texto visible. */
    const correctText = async (sessionId: string, exercise: ExerciseDto) => {
      if (exercise.type === 'write') {
        return markerText(byId.get(exercise.word.id)!.example_en)!;
      }
      const correct = await correctOptionId(sessionId, exercise.exerciseId);
      return exercise.options.find((o) => o.id === correct)!.text;
    };

    it('trae el material de la pista sin la respuesta correcta', async () => {
      await setProgress('agenda', 3, '2026-12-10');
      await setProgress('follow up', 4, '2026-12-10');
      await setProgress('delay', 1, '2026-12-10');
      await setNewWordsPerDay(2);

      const session = (await start().expect(201)).body as StudySessionDto;
      expect(session.exercises.map((e) => e.type)).toEqual(
        expect.arrayContaining(['write', 'choice']),
      );
      for (const exercise of session.exercises) {
        const answer = await correctText(session.id, exercise);
        expect(JSON.stringify(exercise.hint).toLowerCase()).not.toContain(
          answer.toLowerCase(),
        );
        if (exercise.type === 'choice') {
          const correct = await correctOptionId(
            session.id,
            exercise.exerciseId,
          );
          expect(exercise.hint.eliminatedOptionIds).toHaveLength(2);
          expect(exercise.hint.eliminatedOptionIds).not.toContain(correct);
          const optionIds = exercise.options.map((o) => o.id);
          for (const id of exercise.hint.eliminatedOptionIds) {
            expect(optionIds).toContain(id);
          }
        }
      }

      const writes = Object.fromEntries(
        session.exercises
          .filter((e) => e.type === 'write')
          .map((e) => [termOf(e), e.hint]),
      );
      expect(writes.agenda).toEqual({
        firstLetter: 'a',
        length: 6,
        wordCount: 1,
        wordLengths: [6],
        exampleEs: 'Por favor envía el orden del día antes de la llamada.',
      });
      expect(writes['follow up']).toEqual({
        firstLetter: 'f',
        length: 8,
        wordCount: 2,
        wordLengths: [6, 2],
        exampleEs: 'Haré seguimiento con el cliente mañana.',
      });

      // El plan guardado no tiene pistas: se calculan al leer (también en
      // sesiones abiertas antes de existir), y son las mismas al recargar.
      const [{ plan }] = await dataSource.query<{ plan: PlanItem[] }[]>(
        'SELECT plan FROM study_sessions WHERE id = $1',
        [session.id],
      );
      expect(JSON.stringify(plan)).not.toContain('hint');
      const reloaded = (await getSession(session.id).expect(200))
        .body as StudySessionDto;
      expect(reloaded.exercises.map((e) => e.hint)).toEqual(
        session.exercises.map((e) => e.hint),
      );
    });

    it('el reintento tacha las mismas opciones', async () => {
      await setProgress('delay', 1, '2026-12-10');
      await setNewWordsPerDay(0);

      const session = (await start().expect(201)).body as StudySessionDto;
      const [exercise] = session.exercises;
      expect(exercise.type).toBe('choice');
      const result = (
        await answer(
          session.id,
          exercise.exerciseId,
          await wrongAnswer(session.id, exercise),
        ).expect(201)
      ).body as AnswerResultDto;
      const retry = result.retryExercise!;
      expect(retry).toMatchObject({ type: 'choice', isRetry: true });
      if (retry.type !== 'choice' || exercise.type !== 'choice') return;
      expect([...retry.hint.eliminatedOptionIds].sort()).toEqual(
        [...exercise.hint.eliminatedOptionIds].sort(),
      );
    });

    it('needsHint según user_words.wrongCount de la palabra', async () => {
      await setProgress('agenda', 3, '2026-12-10');
      await setProgress('delay', 1, '2026-12-10');
      await setNewWordsPerDay(1);
      await dataSource.query(
        'UPDATE user_words SET wrong_count = $1 WHERE user_id = $2 AND word_id = $3',
        [3, userId, words.get('agenda')!.id],
      );
      await dataSource.query(
        'UPDATE user_words SET wrong_count = $1 WHERE user_id = $2 AND word_id = $3',
        [2, userId, words.get('delay')!.id],
      );

      const session = (await start().expect(201)).body as StudySessionDto;
      const flags = Object.fromEntries(
        session.exercises.map((e) => [termOf(e), e.needsHint]),
      );
      expect(flags.agenda).toBe(true);
      expect(flags.delay).toBe(false);
      // La palabra nueva no tiene fila.
      const fresh = session.exercises.find((e) => e.isNew)!;
      expect(fresh.needsHint).toBe(false);

      // Al fallar `delay` llega a 3: el reintento ya lo indica.
      const delay = session.exercises.find((e) => termOf(e) === 'delay')!;
      const result = (
        await answer(
          session.id,
          delay.exerciseId,
          await wrongAnswer(session.id, delay),
        ).expect(201)
      ).body as AnswerResultDto;
      expect(result.retryExercise?.needsHint).toBe(true);
    });
  });

  describe('reglas de repaso con reloj controlado', () => {
    it('una palabra acertada no vuelve hasta su fecha', async () => {
      const first = (await start({ topicId: topics.travel }).expect(201))
        .body as StudySessionDto;
      expect(first.exercises.map(termOf).sort()).toEqual([
        'book',
        'delay',
        'luggage',
      ]);
      await answerAll(first);
      await complete(first.id).expect(200);
      await setNewWordsPerDay(0);

      clock.advanceDays(1);
      const tomorrow = await start().expect(409);
      expect(tomorrow.body).toMatchObject({ code: 'NOTHING_TO_STUDY' });

      clock.advanceDays(1);
      const due = (await start().expect(201)).body as StudySessionDto;
      expect(due.exercises.map(termOf).sort()).toEqual([
        'book',
        'delay',
        'luggage',
      ]);
      for (const exercise of due.exercises) {
        expect(exercise).toMatchObject({
          type: 'choice',
          isNew: false,
          presentation: null,
        });
      }
    });

    it('una palabra fallada vuelve mañana', async () => {
      const first = (await start({ topicId: topics.travel }).expect(201))
        .body as StudySessionDto;
      await answerAll(first, (term) => term === 'book');
      const done = (await complete(first.id).expect(200))
        .body as CompleteSessionResponseDto;
      expect(done.summary.missedWords).toEqual([
        { term: 'book', meaningEs: 'reservar' },
      ]);
      await setNewWordsPerDay(0);

      clock.advanceDays(1);
      const next = (await start().expect(201)).body as StudySessionDto;
      expect(next.exercises.map(termOf)).toEqual(['book']);
      expect(next.exercises[0]).toMatchObject({ type: 'choice', isNew: false });
    });

    it('agotado el cupo diario de nuevas no hay sesión hasta el día siguiente', async () => {
      await setNewWordsPerDay(2);

      const first = (await start().expect(201)).body as StudySessionDto;
      expect(first.exercises).toHaveLength(2);
      await answerAll(first);
      await complete(first.id).expect(200);

      const again = await start().expect(409);
      expect(again.body).toEqual({
        statusCode: 409,
        code: 'NOTHING_TO_STUDY',
        message: expect.any(String) as unknown,
        details: { reason: 'up-to-date' },
      });

      clock.advanceDays(1);
      const next = (await start().expect(201)).body as StudySessionDto;
      expect(next.exercises).toHaveLength(2);
      expect(next.exercises.every((e) => e.isNew)).toBe(true);
    });

    it('un tema con menos palabras nuevas que cupos da solo las del tema', async () => {
      const session = (await start({ topicId: topics.travel }).expect(201))
        .body as StudySessionDto;

      expect(session.topicId).toBe(topics.travel);
      expect(session.exercises).toHaveLength(3);
      for (const exercise of session.exercises) {
        expect(byId.get(exercise.word.id)!.topic_id).toBe(topics.travel);
      }
    });

    it('los repasos van por atraso y las nuevas por nivel', async () => {
      await setProgress('luggage', 1, '2026-12-09');
      await setProgress('book', 2, '2026-12-05');
      await setProgress('delay', 1, '2026-12-10');
      await setProgress('postpone', 2, '2026-12-11');

      const session = (await start().expect(201)).body as StudySessionDto;

      // Con el azar identidad, el plan queda en el orden en que se arma.
      expect(session.exercises.map(termOf)).toEqual([
        'book',
        'luggage',
        'delay',
        'follow up', // B2, el nivel del usuario
        'agenda', // B1, inmediatamente inferior
        'late', // A2, dos niveles por debajo
      ]);
      expect(session.exercises.map((e) => e.isNew)).toEqual([
        false,
        false,
        false,
        true,
        true,
        true,
      ]);

      const due = await app
        .get(ReviewService)
        .findDue(dataSource.manager, userId, '2026-12-10', 2, 'B2');
      expect(due.map((row) => byId.get(row.wordId)!.term)).toEqual([
        'book',
        'luggage',
      ]);
    });
  });

  describe('nivel del usuario (fase 7)', () => {
    const review = () => app.get(ReviewService);
    /** Palabra propia del usuario (`source = 'user'`) del nivel dado. */
    const insertOwnWord = async (term: string, level: string) => {
      const [{ id }] = await dataSource.query<{ id: string }[]>(
        `INSERT INTO words (term, meaning_es, example_en, example_es,
           part_of_speech, cefr_level, topic_id, source, created_by)
         VALUES ($1, $2, $3, $4, 'noun', $5, $6, 'user', $7) RETURNING id`,
        [
          term,
          `propia ${term}`,
          `I like {{${term}}}.`,
          `Me gusta ${term}.`,
          level,
          topics.travel,
          userId,
        ],
      );
      byId.set(id, {
        id,
        term,
        meaning_es: `propia ${term}`,
        example_en: `I like {{${term}}}.`,
        topic_id: topics.travel,
      });
      return id;
    };

    it('un A1 no ve palabras A2 ni superiores: level-exhausted', async () => {
      await setLevel('A1');
      const response = await start().expect(409);
      expect(response.body).toMatchObject({
        code: 'NOTHING_TO_STUDY',
        details: { reason: 'level-exhausted' },
      });
      await expect(
        review().countUnseenAvailable(dataSource.manager, userId, 'A1'),
      ).resolves.toBe(0);
    });

    it('las palabras propias siempre están disponibles, aunque sean C1', async () => {
      await setLevel('A1');
      await insertOwnWord('serendipity', 'C1');

      const session = (await start().expect(201)).body as StudySessionDto;
      expect(session.exercises.map(termOf)).toEqual(['serendipity']);
      await expect(
        review().countUnseenAvailable(dataSource.manager, userId, 'A1'),
      ).resolves.toBe(1);
    });

    it('un B1 recibe B1 y A2, nunca B2', async () => {
      await setLevel('B1');
      const session = (await start().expect(201)).body as StudySessionDto;
      const terms = session.exercises.map(termOf);
      expect(terms).toHaveLength(6);
      expect(terms).not.toContain('follow up');
      await expect(
        review().countUnseenAvailable(dataSource.manager, userId, 'B1'),
      ).resolves.toBe(6);
    });

    it('un A2 con un tema que solo tiene B1 pendientes: level-exhausted', async () => {
      await setLevel('A2');
      await setProgress('luggage', 1, '2026-12-20');
      const response = await start({ topicId: topics.travel }).expect(409);
      expect(response.body).toMatchObject({
        details: { reason: 'level-exhausted' },
      });
    });

    it('bajar a A1 pausa las palabras B1 en el repaso (paused > 0); las A2 empezadas (reto) siguen; subir las devuelve', async () => {
      await setProgress('agenda', 2, '2026-12-08'); // B1
      await setProgress('book', 5, '2026-12-30'); // B1, dominada
      await setProgress('late', 1, '2026-12-09'); // A2 (nivel reto de un A1)
      await setNewWordsPerDay(0);
      await setLevel('A1');

      // B1 está dos niveles por encima de A1: en pausa. `late` (A2) es del
      // nivel reto y ya está empezada: sigue en el repaso (D2).
      await expect(
        review().counts(dataSource.manager, userId, '2026-12-10', 'A1'),
      ).resolves.toEqual({
        started: 3,
        mastered: 1,
        due: 1,
        firstSeenToday: 0,
        nextReviewOn: null,
        paused: 2,
      });
      await expect(
        review().countStartedAvailable(dataSource.manager, userId, 'A1'),
      ).resolves.toBe(1);
      await expect(
        review().startedWordBoxes(dataSource.manager, userId, 'A1'),
      ).resolves.toEqual([{ wordId: words.get('late')!.id, box: 1 }]);

      const session = (await start().expect(201)).body as StudySessionDto;
      expect(session.exercises.map(termOf)).toEqual(['late']);
      await answerAll(session);
      await complete(session.id).expect(200);

      // En A2, B1 es el nivel reto: las B1 empezadas vuelven al repaso.
      await setLevel('A2');
      await expect(
        review().counts(dataSource.manager, userId, '2026-12-10', 'A2'),
      ).resolves.toMatchObject({ started: 3, due: 1, paused: 0 });

      // De vuelta en B1, `agenda` vuelve al repaso.
      await setLevel('B1');
      await expect(
        review().counts(dataSource.manager, userId, '2026-12-10', 'B1'),
      ).resolves.toMatchObject({ due: 1, paused: 0 });
      // Sin nivel, el comportamiento previo (lo usa el panel hasta B9).
      await expect(
        review().counts(dataSource.manager, userId, '2026-12-10'),
      ).resolves.toMatchObject({ started: 3, due: 1, paused: 0 });
    });

    it('sesión reto: palabras nuevas del nivel siguiente, sin repasos y fuera del cupo', async () => {
      await setLevel('B1');
      await setProgress('agenda', 1, '2026-12-10'); // repaso pendiente

      const challenge = (await start({ mode: 'challenge' }).expect(201))
        .body as StudySessionDto;
      // Solo `follow up` es B2 en los fixtures; el repaso no entra.
      expect(challenge.exercises.map(termOf)).toEqual(['follow up']);
      expect(challenge.exercises.every((e) => e.isNew)).toBe(true);
      await answerAll(challenge);
      await complete(challenge.id).expect(200);

      // No gastó el cupo: daily sigue trayendo 10 - 0 nuevas disponibles.
      await expect(
        review().countFirstSeenOn(
          dataSource.manager,
          userId,
          '2026-12-10',
          'B1',
        ),
      ).resolves.toBe(0);
      // La palabra del reto no queda en pausa: ya empezada, entra en el
      // repaso (D2), aunque no gasta cupo.
      const afterChallenge = await review().counts(
        dataSource.manager,
        userId,
        '2026-12-10',
        'B1',
      );
      expect(afterChallenge).toMatchObject({
        started: 2,
        paused: 0,
        firstSeenToday: 0,
      });
      const followUp = await userWord('follow up');
      expect(afterChallenge.nextReviewOn).toBe(followUp.next_review_on);

      // Ya no quedan palabras B2 sin empezar.
      const none = await start({ mode: 'challenge' }).expect(409);
      expect(none.body).toMatchObject({
        code: 'NOTHING_TO_STUDY',
        details: { reason: 'no-challenge' },
      });

      const daily = (await start().expect(201)).body as StudySessionDto;
      const terms = daily.exercises.map(termOf);
      expect(terms).toContain('agenda');
      // Hoy no le toca repaso a `follow up` y, como nueva, no entraría.
      expect(terms).not.toContain('follow up');
      expect(daily.exercises.filter((e) => e.isNew)).toHaveLength(5);
      await answerAll(daily);
      await complete(daily.id).expect(200);

      // El día de su repaso, la palabra del reto vuelve en la sesión diaria.
      clock.set(new Date(`${followUp.next_review_on}T15:00:00Z`));
      await expect(
        review().findDue(
          dataSource.manager,
          userId,
          followUp.next_review_on,
          20,
          'B1',
        ),
      ).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ wordId: words.get('follow up')!.id }),
        ]),
      );
      const later = (await start().expect(201)).body as StudySessionDto;
      const followUpExercise = later.exercises.find(
        (e) => termOf(e) === 'follow up',
      );
      expect(followUpExercise).toBeDefined();
      expect(followUpExercise!.isNew).toBe(false);
    });

    it('sesión reto de un A2: hasta 5 palabras B1', async () => {
      await setLevel('A2');
      const all = (await start({ mode: 'challenge' }).expect(201))
        .body as StudySessionDto;
      expect(all.exercises.map(termOf).sort()).toEqual([
        'agenda',
        'book',
        'delay',
        'postpone',
      ]);
    });

    it('sesión reto con tope diario (D2): 5 palabras reto por día; la segunda del día da 409 challenge-limit y al día siguiente vuelve a haber', async () => {
      await setLevel('A2');
      // Los fixtures tienen 4 palabras B1: se añaden 3 del seed para pasar
      // del tope (7 B1 en total).
      const extraTerms = ['reschedule', 'deadline', 'itinerary'];
      const extraIds: string[] = [];
      for (const term of extraTerms) {
        const [{ id }] = await dataSource.query<{ id: string }[]>(
          `INSERT INTO words (term, meaning_es, example_en, example_es,
             part_of_speech, cefr_level, topic_id, source)
           VALUES ($1, $2, $3, $4, 'noun', 'B1', $5, 'seed') RETURNING id`,
          [
            term,
            `reto ${term}`,
            `I like the {{${term}}}.`,
            `Me gusta ${term}.`,
            topics.travel,
          ],
        );
        extraIds.push(id);
        byId.set(id, {
          id,
          term,
          meaning_es: `reto ${term}`,
          example_en: `I like the {{${term}}}.`,
          topic_id: topics.travel,
        });
      }
      try {
        const first = (await start({ mode: 'challenge' }).expect(201))
          .body as StudySessionDto;
        expect(first.exercises).toHaveLength(5);
        await answerAll(first);
        await complete(first.id).expect(200);
        await expect(
          review().countChallengeFirstSeenOn(
            dataSource.manager,
            userId,
            '2026-12-10',
            'A2',
          ),
        ).resolves.toBe(5);

        // Quedan 2 palabras B1 sin empezar, pero el tope del día ya se cumplió.
        const second = await start({ mode: 'challenge' }).expect(409);
        expect(second.body).toMatchObject({
          code: 'NOTHING_TO_STUDY',
          details: { reason: 'challenge-limit' },
        });

        // Al día siguiente (día local del usuario) vuelve a haber reto.
        clock.advanceDays(1);
        const next = (await start({ mode: 'challenge' }).expect(201))
          .body as StudySessionDto;
        expect(next.exercises).toHaveLength(2);
        expect(next.exercises.every((e) => e.isNew)).toBe(true);
        await answerAll(next);
        await complete(next.id).expect(200);

        // Agotadas las B1 con cupo aún libre: no-challenge.
        const none = await start({ mode: 'challenge' }).expect(409);
        expect(none.body).toMatchObject({
          details: { reason: 'no-challenge' },
        });
      } finally {
        await dataSource.query(
          'TRUNCATE attempts, study_sessions, user_words, user_achievements',
        );
        await dataSource.query('DELETE FROM words WHERE id = ANY($1)', [
          extraIds,
        ]);
        extraIds.forEach((id) => byId.delete(id));
      }
    });

    it('un B2 no tiene reto con los fixtures (no hay palabras C1)', async () => {
      const response = await start({ mode: 'challenge' }).expect(409);
      expect(response.body).toMatchObject({
        details: { reason: 'no-challenge' },
      });
    });
  });

  describe('errores', () => {
    let session: StudySessionDto;
    let choice: ExerciseDto & { type: 'choice' };
    /** Id opaco de la opción correcta de `choice`. */
    let choiceAnswer: string;

    beforeEach(async () => {
      session = (await start({ topicId: topics.travel }).expect(201))
        .body as StudySessionDto;
      choice = session.exercises[0] as ExerciseDto & { type: 'choice' };
      choiceAnswer = await correctOptionId(session.id, choice.exerciseId);
    });

    it('topicId inexistente: 404 TOPIC_NOT_FOUND', async () => {
      await dataSource.query('TRUNCATE study_sessions CASCADE');
      const response = await start({ topicId: MISSING_ID }).expect(404);
      expect(response.body).toEqual({
        statusCode: 404,
        code: 'TOPIC_NOT_FOUND',
        message: 'El tema no existe.',
      });
    });

    it.each([
      [{ topicId: 'no-es-uuid' }, 'topicId'],
      [{ otro: 1 }, 'otro'],
    ])(
      'cuerpo inválido %p al crear: 400 VALIDATION_ERROR',
      async (body, field) => {
        const response = await start(body).expect(400);
        expect(response.body).toMatchObject({
          code: 'VALIDATION_ERROR',
          details: [{ field }],
        });
      },
    );

    it('sin repasos ni nuevas: 409 NOTHING_TO_STUDY', async () => {
      await dataSource.query('TRUNCATE study_sessions CASCADE');
      await setNewWordsPerDay(0);
      const response = await start().expect(409);
      expect(response.body).toMatchObject({
        code: 'NOTHING_TO_STUDY',
        details: { reason: 'up-to-date' },
      });
    });

    it('sesión inexistente o de otro usuario: 404 SESSION_NOT_FOUND', async () => {
      const [{ id: otherUser }] = await dataSource.query<{ id: string }[]>(
        `INSERT INTO users (name, timezone, cefr_level, new_words_per_day)
         VALUES ('Otra', 'UTC', 'B1', 10) RETURNING id`,
      );
      const [{ id: otherSession }] = await dataSource.query<{ id: string }[]>(
        `INSERT INTO study_sessions (user_id, status, plan, started_at)
         VALUES ($1, 'open', '[]', now()) RETURNING id`,
        [otherUser],
      );

      for (const id of [MISSING_ID, otherSession]) {
        for (const req of [
          getSession(id),
          answer(id, choice.exerciseId, choiceAnswer),
          complete(id),
        ]) {
          const response = await req.expect(404);
          expect(response.body).toEqual({
            statusCode: 404,
            code: 'SESSION_NOT_FOUND',
            message: 'La sesión de estudio no existe.',
          });
        }
      }
    });

    it('id de sesión que no es uuid: 400 VALIDATION_ERROR', async () => {
      const response = await getSession('abc').expect(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ field: 'id' }],
      });
    });

    it('ejercicio que no es de la sesión: 404 EXERCISE_NOT_FOUND', async () => {
      const response = await answer(session.id, MISSING_ID, 'x').expect(404);
      expect(response.body).toMatchObject({ code: 'EXERCISE_NOT_FOUND' });
    });

    it.each([
      [{ answer: '' }, 'answer'],
      [{ answer: '   ' }, 'answer'],
      [{ answer: 5 }, 'answer'],
      [{ answer: 'x'.repeat(201) }, 'answer'],
      [{ exerciseId: 'no-es-uuid' }, 'exerciseId'],
      [{ otro: 1 }, 'otro'],
    ])('respuesta inválida %p: 400 VALIDATION_ERROR', async (patch, field) => {
      const response = await http()
        .post(`/api/v1/study-sessions/${session.id}/answers`)
        .send({
          exerciseId: choice.exerciseId,
          answer: choiceAnswer,
          ...patch,
        })
        .expect(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: expect.arrayContaining([
          expect.objectContaining({ field }),
        ]) as unknown,
      });
    });

    it.each([MISSING_ID, 'reservar'])(
      'en choice, una respuesta que no es una opción (%s): 400 VALIDATION_ERROR',
      async (value) => {
        const response = await answer(
          session.id,
          choice.exerciseId,
          value,
        ).expect(400);
        expect(response.body).toMatchObject({
          code: 'VALIDATION_ERROR',
          details: [{ field: 'answer' }],
        });
        const [{ count }] = await dataSource.query<{ count: string }[]>(
          'SELECT count(*) FROM attempts',
        );
        expect(Number(count)).toBe(0);
      },
    );

    it('en choice, el id de la palabra correcta no es una opción: 400 VALIDATION_ERROR', async () => {
      const response = await answer(
        session.id,
        choice.exerciseId,
        choice.word.id,
      ).expect(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ field: 'answer' }],
      });
    });

    it('responder dos veces: 409 EXERCISE_ALREADY_ANSWERED', async () => {
      await answer(session.id, choice.exerciseId, choiceAnswer).expect(201);
      const response = await answer(
        session.id,
        choice.exerciseId,
        choiceAnswer,
      ).expect(409);
      expect(response.body).toEqual({
        statusCode: 409,
        code: 'EXERCISE_ALREADY_ANSWERED',
        message: 'Este ejercicio ya fue respondido.',
      });
    });

    it('dos envíos simultáneos de la misma respuesta cuentan una sola vez', async () => {
      const responses = await Promise.all([
        answer(session.id, choice.exerciseId, choiceAnswer),
        answer(session.id, choice.exerciseId, choiceAnswer),
      ]);

      expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
      const conflict = responses.find((r) => r.status === 409)!;
      expect(conflict.body).toMatchObject({
        code: 'EXERCISE_ALREADY_ANSWERED',
      });
      const [row] = await dataSource.query<
        { attempts: string; points_earned: number; correct_count: number }[]
      >(
        `SELECT (SELECT count(*) FROM attempts) AS attempts, points_earned, correct_count
         FROM study_sessions WHERE id = $1`,
        [session.id],
      );
      expect(row).toEqual({
        attempts: '1',
        points_earned: 10,
        correct_count: 1,
      });
      await expect(userWord(termOf(choice))).resolves.toMatchObject({
        correct_count: 1,
      });
    });

    it('completar con pendientes: 409 SESSION_NOT_FINISHED', async () => {
      const response = await complete(session.id).expect(409);
      expect(response.body).toMatchObject({ code: 'SESSION_NOT_FINISHED' });
    });

    it('completar dos veces devuelve el mismo resumen sin cambiar nada', async () => {
      await answerAll(session);
      const first = await complete(session.id).expect(200);
      const [before] = await dataSource.query<unknown[]>(
        'SELECT completed_at, updated_at FROM study_sessions WHERE id = $1',
        [session.id],
      );

      clock.advanceDays(1);
      const second = await complete(session.id).expect(200);

      // El mismo resumen; los logros ya se dieron la primera vez.
      const { newAchievements: firstNew, ...firstRest } =
        first.body as CompleteSessionResponseDto;
      expect(firstNew.length).toBeGreaterThan(0);
      expect(firstRest.progress.newAchievements).toEqual(firstNew);
      expect(second.body).toEqual({
        ...firstRest,
        newAchievements: [],
        progress: { ...firstRest.progress, newAchievements: [] },
      });
      await expect(
        dataSource.query(
          'SELECT completed_at, updated_at FROM study_sessions WHERE id = $1',
          [session.id],
        ),
      ).resolves.toEqual([before]);
    });

    it('responder en una sesión completada: 409 SESSION_ALREADY_COMPLETED', async () => {
      await answerAll(session);
      await complete(session.id).expect(200);

      const response = await answer(
        session.id,
        choice.exerciseId,
        choiceAnswer,
      ).expect(409);
      expect(response.body).toMatchObject({
        code: 'SESSION_ALREADY_COMPLETED',
      });
    });
  });

  it('Swagger documenta los endpoints y la unión de ejercicios', async () => {
    const response = await http().get('/api/docs-json').expect(200);
    const document = response.body as {
      paths: Record<string, unknown>;
      components: {
        schemas: Record<string, { properties: Record<string, unknown> }>;
      };
    };

    expect(Object.keys(document.paths)).toEqual(
      expect.arrayContaining([
        '/api/v1/study-sessions',
        '/api/v1/study-sessions/{id}',
        '/api/v1/study-sessions/{id}/answers',
        '/api/v1/study-sessions/{id}/complete',
      ]),
    );
    const { schemas } = document.components;
    expect(schemas.StudySessionDto.properties.exercises).toMatchObject({
      type: 'array',
      items: {
        oneOf: [
          { $ref: '#/components/schemas/ChoiceExerciseDto' },
          { $ref: '#/components/schemas/WriteExerciseDto' },
        ],
        discriminator: { propertyName: 'type' },
      },
    });
    expect(schemas.AnswerResultDto.properties.retryExercise).toMatchObject({
      nullable: true,
      discriminator: { propertyName: 'type' },
    });
    expect(schemas.ChoiceExerciseDto.properties.type).toMatchObject({
      enum: ['choice'],
    });
    expect(schemas.WriteExerciseDto.properties.type).toMatchObject({
      enum: ['write'],
    });
    expect(schemas.ChoiceExerciseDto.properties.hint).toMatchObject({
      allOf: [{ $ref: '#/components/schemas/ChoiceHintDto' }],
    });
    expect(schemas.WriteExerciseDto.properties.hint).toMatchObject({
      allOf: [{ $ref: '#/components/schemas/WriteHintDto' }],
    });
    expect(schemas.ChoiceExerciseDto.properties.needsHint).toMatchObject({
      type: 'boolean',
    });
    expect(Object.keys(schemas.WriteHintDto.properties).sort()).toEqual([
      'exampleEs',
      'firstLetter',
      'length',
      'wordCount',
      'wordLengths',
    ]);
    expect(Object.keys(schemas.ChoiceHintDto.properties)).toEqual([
      'eliminatedOptionIds',
    ]);
    // `details`: errores por campo (array) u objeto libre (fase 7).
    expect(schemas.ErrorResponseDto.properties.details).toEqual(
      expect.objectContaining({
        oneOf: [
          {
            type: 'array',
            items: { $ref: '#/components/schemas/ErrorDetailDto' },
          },
          { type: 'object', additionalProperties: true },
        ],
      }),
    );
    expect(schemas.ErrorResponseDto.properties.details).not.toHaveProperty(
      'type',
    );
  });
});
