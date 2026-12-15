import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import type {
  AchievementDto,
  AchievementsDto,
} from '../src/achievements/dto/achievement.dto.js';
import { CLOCK } from '../src/common/clock/clock.js';
import { FakeClock } from '../src/common/clock/testing/fake-clock.js';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import { markerText } from '../src/content/example-text.js';
import type { GrammarAttemptResultDto } from '../src/grammar/dto/grammar.dto.js';
import type { GrammarAnswerDto } from '../src/grammar/dto/grammar-requests.dto.js';
import { normalizeSentence } from '../src/grammar/grammar.rules.js';
import type { AttemptExercise } from '../src/grammar/grammar.types.js';
import type { DashboardDto } from '../src/progress/dto/dashboard.dto.js';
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
import type {
  SurvivalAnswerResultDto,
  SurvivalRunDto,
} from '../src/survival/dto/survival.dto.js';
import { createTestApp } from './setup-e2e.js';

const CONTENT = join(import.meta.dirname, 'fixtures', 'content');
const GRAMMAR = join(import.meta.dirname, 'fixtures', 'grammar');
const DIALOGUES = join(import.meta.dirname, 'fixtures', 'dialogues');
const STORIES = join(import.meta.dirname, 'fixtures', 'stories');
/** 2026-12-10 10:00 en Bogotá (UTC-5). */
const START = new Date('2026-12-10T15:00:00Z');
/** Con este azar, `shuffle` no cambia el orden: todo es predecible. */
const IDENTITY: Random = () => 0.999999;
/**
 * Palabras del seed en un tema aparte (`extra`). Con 25, empezar 20 para
 * Supervivencia no completa el tema.
 */
const EXTRA_WORDS = 25;

/**
 * El catálogo, en su orden (corte 9: 20 logros; corte 10: 3 de diálogos;
 * corte 11: 3 de historias; corte 12: 3 de Escuchar; corte 13: 3 de
 * Pronunciar; corte 15: `account-created`).
 */
const CATALOG = [
  'first-session',
  'words-10',
  'words-50',
  'words-100',
  'words-250',
  'mastered-10',
  'mastered-50',
  'streak-3',
  'streak-7',
  'streak-30',
  'level-5',
  'level-10',
  'perfect-session',
  'survival-10',
  'survival-25',
  'own-words-5',
  'grammar-first',
  'grammar-a1',
  'grammar-all',
  'topic-complete',
  'dialogue-first',
  'dialogue-perfect',
  'dialogues-all',
  'story-first',
  'story-all-endings',
  'stories-all',
  'listening-first',
  'listening-perfect',
  'dictation-50',
  'pronunciation-first',
  'pronunciation-excellent-50',
  'pronunciation-sessions-10',
  'account-created',
];

/** Los códigos sin importar el orden, para comparar conjuntos. */
const sorted = (codes: readonly string[]): string[] => [...codes].sort();

interface WordRow {
  id: string;
  example_en: string;
}

interface StatsRow {
  total_points: number;
  game_level: number;
  longest_streak: number;
  best_survival_score: number;
}

const codes = (list: AchievementDto[]) => list.map((a) => a.code);

describe('Logros (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let userId: string;
  const clock = new FakeClock(START);
  /** Ids de las palabras del tema `extra`, por term. */
  let extraIds: string[];
  let examples: Map<string, string>;

  const http = () => request(app.getHttpServer());
  const achievements = async (): Promise<AchievementsDto> =>
    (await http().get('/api/v1/achievements').expect(200))
      .body as AchievementsDto;
  const unlockedCodes = async (): Promise<string[]> =>
    (await achievements()).items
      .filter((item) => item.unlockedAt !== null)
      .map((item) => item.code);
  const dashboard = async (): Promise<DashboardDto> =>
    (await http().get('/api/v1/dashboard').expect(200)).body as DashboardDto;

  const statsRow = async (): Promise<StatsRow> => {
    const [row] = await dataSource.query<StatsRow[]>(
      `SELECT total_points, game_level, longest_streak, best_survival_score
       FROM user_stats WHERE user_id = $1`,
      [userId],
    );
    return row;
  };
  const achievementRows = () =>
    dataSource.query<{ code: string; unlocked_at: Date }[]>(
      `SELECT code, unlocked_at FROM user_achievements
       WHERE user_id = $1 ORDER BY code`,
      [userId],
    );
  const setStats = (values: Partial<StatsRow>) =>
    dataSource.query(
      `UPDATE user_stats SET
         total_points = COALESCE($2, total_points),
         game_level = COALESCE($3, game_level),
         longest_streak = COALESCE($4, longest_streak),
         best_survival_score = COALESCE($5, best_survival_score)
       WHERE user_id = $1`,
      [
        userId,
        values.total_points ?? null,
        values.game_level ?? null,
        values.longest_streak ?? null,
        values.best_survival_score ?? null,
      ],
    );

  /** Empieza las primeras `count` palabras del tema `extra` en la caja `box`. */
  async function startWords(count: number, box = 1): Promise<void> {
    for (const wordId of extraIds.slice(0, count)) {
      await dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on,
           correct_count, wrong_count, first_seen_on, last_reviewed_at)
         VALUES ($1, $2, $3, '2026-12-20', 1, 0, '2026-12-01',
           '2026-12-05T15:00:00Z')`,
        [userId, wordId, box],
      );
    }
  }

  // --- Sesión de estudio -----------------------------------------------------

  const startSession = () => http().post('/api/v1/study-sessions');
  const getSession = async (id: string): Promise<StudySessionDto> =>
    (await http().get(`/api/v1/study-sessions/${id}`).expect(200))
      .body as StudySessionDto;
  const complete = (id: string) =>
    http().post(`/api/v1/study-sessions/${id}/complete`);

  const sessionAnswer = async (
    sessionId: string,
    exercise: ExerciseDto,
    correct: boolean,
  ): Promise<string> => {
    const [{ plan }] = await dataSource.query<{ plan: PlanItem[] }[]>(
      'SELECT plan FROM study_sessions WHERE id = $1',
      [sessionId],
    );
    const item = plan.find((i) => i.exerciseId === exercise.exerciseId)!;
    if (exercise.type === 'write') {
      return correct ? markerText(examples.get(item.wordId)!)! : 'zzz';
    }
    return item.options!.find((o) => (o.wordId === item.wordId) === correct)!
      .optionId;
  };

  /**
   * Hace una sesión entera y la completa. Falla el primer intento de los
   * ejercicios cuyo índice está en `wrongAt`; los reintentos, bien.
   */
  async function studySession(wrongAt: number[] = []): Promise<
    CompleteSessionResponseDto & {
      sessionId: string;
      /** Logros desbloqueados al responder (corte 5.1), en orden. */
      answerAchievements: AchievementDto[];
    }
  > {
    let session = (await startSession().expect(201)).body as StudySessionDto;
    const answerAchievements: AchievementDto[] = [];
    for (;;) {
      const index = session.exercises.findIndex((e) => !e.answered);
      if (index === -1) break;
      const exercise = session.exercises[index];
      const correct = exercise.isRetry || !wrongAt.includes(index);
      const result = (
        await http()
          .post(`/api/v1/study-sessions/${session.id}/answers`)
          .send({
            exerciseId: exercise.exerciseId,
            answer: await sessionAnswer(session.id, exercise, correct),
          })
          .expect(201)
      ).body as AnswerResultDto;
      answerAchievements.push(...result.progress.newAchievements);
      session = await getSession(session.id);
    }
    const done = (await complete(session.id).expect(200))
      .body as CompleteSessionResponseDto;
    return { ...done, sessionId: session.id, answerAchievements };
  }

  /**
   * Marca que el usuario ya tuvo actividad hoy: así las acciones no suman el
   * bono diario (corte 5.1) y los totales son solo los de la acción.
   */
  const alreadyActiveToday = () =>
    dataSource.query(
      `UPDATE user_stats SET last_study_on = '2026-12-10', current_streak = 1
       WHERE user_id = $1`,
      [userId],
    );

  // --- Supervivencia ---------------------------------------------------------

  const startRun = async (): Promise<SurvivalRunDto> =>
    (await http().post('/api/v1/survival-runs').expect(201))
      .body as SurvivalRunDto;

  async function survivalAnswer(
    runId: string,
    exercise: ExerciseDto,
    correct: boolean,
  ): Promise<SurvivalAnswerResultDto> {
    const [{ current_exercise: item }] = await dataSource.query<
      { current_exercise: PlanItem }[]
    >('SELECT current_exercise FROM survival_runs WHERE id = $1', [runId]);
    const value =
      exercise.type === 'write'
        ? correct
          ? markerText(examples.get(item.wordId)!)!
          : 'definitely wrong'
        : item.options!.find((o) => (o.wordId === item.wordId) === correct)!
            .optionId;
    return (
      await http()
        .post(`/api/v1/survival-runs/${runId}/answers`)
        .send({ exerciseId: exercise.exerciseId, answer: value })
        .expect(200)
    ).body as SurvivalAnswerResultDto;
  }

  async function playSequence(
    run: SurvivalRunDto,
    sequence: boolean[],
  ): Promise<SurvivalAnswerResultDto[]> {
    const results: SurvivalAnswerResultDto[] = [];
    let exercise = run.exercise!;
    for (const correct of sequence) {
      const result = await survivalAnswer(run.id, exercise, correct);
      results.push(result);
      if (!result.nextExercise) break;
      exercise = result.nextExercise;
    }
    return results;
  }

  // --- Gramática -------------------------------------------------------------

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

  /** Empieza y envía un intento de `slug` con los primeros `score` bien. */
  async function grammar(
    slug: string,
    score: number,
  ): Promise<GrammarAttemptResultDto> {
    const attempt = (
      await http().post(`/api/v1/grammar/lessons/${slug}/attempts`).expect(201)
    ).body as { id: string };
    const [{ exercises }] = await dataSource.query<
      { exercises: AttemptExercise[] }[]
    >('SELECT exercises FROM grammar_attempts WHERE id = $1', [attempt.id]);
    const answers: GrammarAnswerDto[] = exercises.map((exercise, index) => {
      const right = index < score;
      if (exercise.type === 'choice') {
        const option = exercise.options.find(
          (o) => (o.text === exercise.answer) === right,
        )!;
        return { exerciseId: exercise.exerciseId, optionId: option.optionId };
      }
      return {
        exerciseId: exercise.exerciseId,
        wordIds: right
          ? wordIdsFor(exercise, exercise.answer)
          : exercise.words.map((w) => w.wordId),
      };
    });
    return (
      await http()
        .post(`/api/v1/grammar/attempts/${attempt.id}/submit`)
        .send({ answers })
        .expect(200)
    ).body as GrammarAttemptResultDto;
  }

  // --- Palabras propias ------------------------------------------------------

  const createMyWord = async (term: string): Promise<AchievementDto[]> =>
    (
      (
        await http()
          .post('/api/v1/my-words')
          .send({
            term,
            meaningEs: `significado de ${term}`,
            partOfSpeech: 'noun',
          })
          .expect(201)
      ).body as { newAchievements: AchievementDto[] }
    ).newAchievements;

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
    await dataSource.query('TRUNCATE dialogues CASCADE');
    await dataSource.query('TRUNCATE stories CASCADE');
    await runSeed(dataSource, {
      contentDir: CONTENT,
      grammarDir: GRAMMAR,
      dialoguesDir: DIALOGUES,
      storiesDir: STORIES,
      defaultUserId: userId,
    });
    const [{ id: topicId }] = await dataSource.query<{ id: string }[]>(
      `INSERT INTO topics (slug, name, category)
       VALUES ('extra', 'Extra', 'general') RETURNING id`,
    );
    for (let i = 1; i <= EXTRA_WORDS; i++) {
      await dataSource.query(
        `INSERT INTO words (term, meaning_es, example_en, example_es,
           part_of_speech, cefr_level, topic_id, source)
         VALUES ($1, $2, $3, $4, 'noun', 'B1', $5, 'seed')`,
        [
          `extra${String(i).padStart(2, '0')}`,
          `significado ${i}`,
          `I wrote {{extra${String(i).padStart(2, '0')}}} on the board.`,
          `Escribí extra${i} en el tablero.`,
          topicId,
        ],
      );
    }
    extraIds = (
      await dataSource.query<{ id: string }[]>(
        'SELECT id FROM words WHERE topic_id = $1 ORDER BY term',
        [topicId],
      )
    ).map((row) => row.id);
    const rows = await dataSource.query<WordRow[]>(
      'SELECT id, example_en FROM words',
    );
    examples = new Map(rows.map((row) => [row.id, row.example_en]));
  });

  beforeEach(async () => {
    await dataSource.query(
      `TRUNCATE user_achievements, survival_runs, attempts, study_sessions,
         user_words, grammar_attempts, user_grammar_lessons, dialogue_runs,
         user_dialogues, story_runs, user_story_endings, listening_sessions,
         pronunciation_sessions`,
    );
    await dataSource.query(`DELETE FROM words WHERE source = 'user'`);
    await dataSource.query(
      `UPDATE users SET new_words_per_day = 2, cefr_level = 'B1' WHERE id = $1`,
      [userId],
    );
    await dataSource.query(
      `UPDATE user_stats SET total_points = 0, game_level = 1,
         current_streak = 0, longest_streak = 0, last_study_on = NULL,
         best_survival_score = 0
       WHERE user_id = $1`,
      [userId],
    );
    clock.set(START);
  });

  afterAll(async () => {
    await dataSource.query(`DELETE FROM words WHERE source = 'user'`);
    await dataSource.query('TRUNCATE user_achievements');
    await app.close();
  });

  it('aplica la migración Achievements', async () => {
    await expect(dataSource.showMigrations()).resolves.toBe(false);
    const applied = await dataSource.query<{ name: string }[]>(
      'SELECT name FROM migrations',
    );
    expect(applied.map((row) => row.name)).toContain(
      'Achievements1796960000000',
    );
  });

  describe('GET /achievements', () => {
    it('usuario nuevo: todo el catálogo en orden, nada desbloqueado, con progreso en los de umbral', async () => {
      const body = await achievements();

      expect(body.unlocked).toBe(0);
      expect(CATALOG).toHaveLength(33);
      expect(body.total).toBe(CATALOG.length);
      expect(sorted(body.items.map((item) => item.code))).toEqual(
        sorted(CATALOG),
      );
      for (const item of body.items) {
        expect(Object.keys(item).sort()).toEqual(
          [
            'code',
            'description',
            'icon',
            'name',
            'progress',
            'unlockedAt',
          ].sort(),
        );
        expect(item.name).toEqual(expect.any(String));
        expect(item.description).toEqual(expect.any(String));
        expect(item.icon).toEqual(expect.any(String));
        expect(item.unlockedAt).toBeNull();
      }
      const byCode = new Map(body.items.map((item) => [item.code, item]));
      expect(byCode.get('first-session')).toEqual({
        code: 'first-session',
        name: 'Primer paso',
        description: 'Completa tu primera sesión de estudio.',
        icon: '👣',
        unlockedAt: null,
        progress: null,
      });
      expect(byCode.get('words-50')).toMatchObject({
        name: 'Coleccionista II',
        description: 'Empieza 50 palabras.',
        icon: '📚',
      });
      expect(
        Object.fromEntries(body.items.map((i) => [i.code, i.progress])),
      ).toEqual({
        'first-session': null,
        'words-10': { current: 0, target: 10 },
        'words-50': { current: 0, target: 50 },
        'words-100': { current: 0, target: 100 },
        'words-250': { current: 0, target: 250 },
        'mastered-10': { current: 0, target: 10 },
        'mastered-50': { current: 0, target: 50 },
        'streak-3': { current: 0, target: 3 },
        'streak-7': { current: 0, target: 7 },
        'streak-30': { current: 0, target: 30 },
        // El nivel de juego empieza en 1.
        'level-5': { current: 1, target: 5 },
        'level-10': { current: 1, target: 10 },
        'perfect-session': null,
        'survival-10': { current: 0, target: 10 },
        'survival-25': { current: 0, target: 25 },
        'own-words-5': { current: 0, target: 5 },
        'grammar-first': null,
        // Dos lecciones A1 y tres en total en los fixtures.
        'grammar-a1': { current: 0, target: 2 },
        'grammar-all': { current: 0, target: 3 },
        // Sin nada empezado, el tema más cercano es el más chico (travel, 3).
        'topic-complete': { current: 0, target: 3 },
        'dialogue-first': null,
        'dialogue-perfect': null,
        // Tres diálogos en los fixtures.
        'dialogues-all': { current: 0, target: 3 },
        'story-first': null,
        'story-all-endings': null,
        // Tres historias en los fixtures.
        'stories-all': { current: 0, target: 3 },
        'listening-first': null,
        'listening-perfect': null,
        'dictation-50': { current: 0, target: 50 },
        'pronunciation-first': null,
        'pronunciation-excellent-50': { current: 0, target: 50 },
        'pronunciation-sessions-10': { current: 0, target: 10 },
        // El usuario fijo es invitado.
        'account-created': null,
      });
      await expect(achievementRows()).resolves.toEqual([]);
    });

    it('umbral: 9 palabras no alcanzan words-10; la décima lo desbloquea', async () => {
      await startWords(9);
      const before = await achievements();
      const words10 = before.items.find((i) => i.code === 'words-10')!;
      expect(words10).toMatchObject({
        unlockedAt: null,
        progress: { current: 9, target: 10 },
      });
      expect(before.unlocked).toBe(0);

      await dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on, first_seen_on, last_reviewed_at)
         VALUES ($1, $2, 1, '2026-12-20', '2026-12-01', now())`,
        [userId, extraIds[9]],
      );
      const after = await achievements();
      expect(after.items.find((i) => i.code === 'words-10')).toMatchObject({
        unlockedAt: START.toISOString(),
        progress: { current: 10, target: 10 },
      });
      expect(after.items.find((i) => i.code === 'words-50')).toMatchObject({
        unlockedAt: null,
        progress: { current: 10, target: 50 },
      });
      expect(after.unlocked).toBe(1);
    });

    it('umbral de racha, nivel y caja 5: justo debajo y justo en el umbral', async () => {
      await setStats({ longest_streak: 2, game_level: 4 });
      await startWords(9, 5);
      expect(await unlockedCodes()).toEqual([]);

      await setStats({ longest_streak: 3, game_level: 5 });
      await dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on, first_seen_on, last_reviewed_at)
         VALUES ($1, $2, 5, '2026-12-20', '2026-12-01', now())`,
        [userId, extraIds[9]],
      );
      expect(await unlockedCodes()).toEqual([
        'words-10',
        'mastered-10',
        'streak-3',
        'level-5',
      ]);
    });

    it('retroactivos: desbloquea lo que el estado ya merecía, sin dar puntos', async () => {
      // 50 palabras empezadas: completa el tema `extra` y otro tema del seed.
      await startWords(EXTRA_WORDS, 5);
      await dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on, first_seen_on, last_reviewed_at)
         SELECT $1, id, 1, '2026-12-20', '2026-12-01', now() FROM words
         WHERE source = 'seed' AND topic_id <> (SELECT id FROM topics WHERE slug = 'extra')`,
        [userId],
      );
      await setStats({
        total_points: 1600,
        game_level: 5,
        longest_streak: 7,
        best_survival_score: 25,
      });
      await dataSource.query(
        `INSERT INTO study_sessions (user_id, status, plan, started_at,
           completed_at, correct_count, wrong_count)
         VALUES ($1, 'completed', '[]', $2, $2, 3, 0)`,
        [userId, '2026-12-01T15:00:00Z'],
      );
      await dataSource.query(
        `INSERT INTO user_grammar_lessons (user_id, lesson_id, best_score, attempts, passed_at)
         SELECT $1, id, 8, 1, now() FROM grammar_lessons WHERE cefr_level = 'A1'`,
        [userId],
      );
      const statsBefore = await statsRow();
      await expect(dashboard()).resolves.toMatchObject({
        achievements: { unlocked: 0, total: CATALOG.length },
      });

      const body = await achievements();

      const expected = [
        'first-session',
        'words-10',
        'mastered-10',
        'streak-3',
        'streak-7',
        'level-5',
        'perfect-session',
        'survival-10',
        'survival-25',
        'grammar-first',
        'grammar-a1',
        'topic-complete',
      ];
      expect(
        body.items.filter((i) => i.unlockedAt !== null).map((i) => i.code),
      ).toEqual(expected);
      for (const item of body.items) {
        if (item.unlockedAt !== null) {
          expect(item.unlockedAt).toBe(START.toISOString());
        }
      }
      expect(body.unlocked).toBe(expected.length);
      expect(body.items.find((i) => i.code === 'words-50')).toMatchObject({
        unlockedAt: null,
        progress: { current: 32, target: 50 },
      });
      expect(body.items.find((i) => i.code === 'grammar-all')).toMatchObject({
        unlockedAt: null,
        progress: { current: 2, target: 3 },
      });
      // Los de umbral alcanzados no pasan de target.
      expect(body.items.find((i) => i.code === 'survival-10')).toMatchObject({
        progress: { current: 10, target: 10 },
      });
      // Sin puntos por logro.
      await expect(statsRow()).resolves.toEqual(statsBefore);
      await expect(dashboard()).resolves.toMatchObject({
        achievements: { unlocked: expected.length, total: CATALOG.length },
      });
    });

    it('idempotente: la segunda lectura no duplica ni cambia la fecha', async () => {
      await startWords(10);
      await achievements();
      const rows = await achievementRows();
      expect(rows).toEqual([{ code: 'words-10', unlocked_at: START }]);

      clock.set(new Date('2026-12-11T15:00:00Z'));
      const again = await achievements();
      expect(again.unlocked).toBe(1);
      expect(again.items.find((i) => i.code === 'words-10')!.unlockedAt).toBe(
        START.toISOString(),
      );
      await expect(achievementRows()).resolves.toEqual(rows);

      // Dos lecturas simultáneas tampoco duplican.
      await dataSource.query(
        'UPDATE user_stats SET longest_streak = 3 WHERE user_id = $1',
        [userId],
      );
      const [a, b] = await Promise.all([achievements(), achievements()]);
      expect(a.unlocked).toBe(2);
      expect(b.unlocked).toBe(2);
      const [{ count }] = await dataSource.query<{ count: number }[]>(
        `SELECT COUNT(*)::int AS count FROM user_achievements WHERE user_id = $1`,
        [userId],
      );
      expect(count).toBe(2);
    });

    it('los logros de otro usuario no cuentan', async () => {
      const [{ id: other }] = await dataSource.query<{ id: string }[]>(
        `INSERT INTO users (name, timezone, cefr_level, new_words_per_day)
         VALUES ('Otra', 'America/Bogota', 'B1', 10) RETURNING id`,
      );
      await dataSource.query(
        `INSERT INTO user_achievements (user_id, code, unlocked_at)
         VALUES ($1, 'first-session', now())`,
        [other],
      );
      const body = await achievements();
      expect(body.unlocked).toBe(0);
      await expect(dashboard()).resolves.toMatchObject({
        achievements: { unlocked: 0, total: CATALOG.length },
      });
      await dataSource.query('DELETE FROM users WHERE id = $1', [other]);
    });
  });

  describe('newAchievements en las acciones', () => {
    it('completar la primera sesión sin fallos: first-session y perfect-session; completar otra vez: vacío', async () => {
      const done = await studySession();

      expect(codes(done.newAchievements)).toEqual([
        'first-session',
        'perfect-session',
      ]);
      expect(done.newAchievements[0]).toEqual({
        code: 'first-session',
        name: 'Primer paso',
        description: 'Completa tu primera sesión de estudio.',
        icon: '👣',
      });
      expect(done.progress.newAchievements).toEqual(done.newAchievements);
      expect(done.answerAchievements).toEqual([]);
      // Sin puntos por logro: los de las respuestas más el bono diario de la
      // primera respuesta.
      expect(done.summary.correctCount).toBe(2);
      expect(done.summary.totalPoints).toBe(2 * 10 + 30);
      await expect(statsRow()).resolves.toMatchObject({
        total_points: done.summary.totalPoints,
      });

      const again = (await complete(done.sessionId).expect(200))
        .body as CompleteSessionResponseDto;
      expect(again.newAchievements).toEqual([]);
      expect(again.summary).toEqual(done.summary);
      expect(await unlockedCodes()).toEqual([
        'first-session',
        'perfect-session',
      ]);
    });

    it('una sesión con un fallo en el primer intento no da perfect-session; una sin fallos después sí, y solo esa', async () => {
      const first = await studySession([0]);
      expect(first.summary.wrongCount).toBe(1);
      expect(codes(first.newAchievements)).toEqual(['first-session']);

      clock.set(new Date('2026-12-11T15:00:00Z'));
      const before = await unlockedCodes();
      const second = await studySession();
      expect(second.summary.wrongCount).toBe(0);
      const after = await unlockedCodes();
      expect(
        sorted(
          codes([...second.answerAchievements, ...second.newAchievements]),
        ),
      ).toEqual(sorted(after.filter((code) => !before.includes(code))));
      expect(codes(second.newAchievements)).toContain('perfect-session');
      expect(codes(second.newAchievements)).not.toContain('first-session');
    });

    it('completar una sesión sin nada nuevo devuelve []', async () => {
      await studySession();
      clock.set(new Date('2026-12-11T15:00:00Z'));
      // Nada más que estudiar de nuevo: solo repasos de palabras ya empezadas.
      await dataSource.query(
        `UPDATE users SET new_words_per_day = 0 WHERE id = $1`,
        [userId],
      );
      await dataSource.query(
        `UPDATE user_words SET next_review_on = '2026-12-11' WHERE user_id = $1`,
        [userId],
      );
      const done = await studySession();
      expect(done.newAchievements).toEqual([]);
      expect(done.answerAchievements).toEqual([]);
    });

    it('responder también evalúa logros: la décima palabra empezada da words-10 en esa respuesta', async () => {
      await startWords(9);
      await achievements();
      const session = (await startSession().expect(201))
        .body as StudySessionDto;
      const exercise = session.exercises.find((e) => e.isNew)!;
      const result = (
        await http()
          .post(`/api/v1/study-sessions/${session.id}/answers`)
          .send({
            exerciseId: exercise.exerciseId,
            answer: await sessionAnswer(session.id, exercise, true),
          })
          .expect(201)
      ).body as AnswerResultDto;
      expect(codes(result.progress.newAchievements)).toContain('words-10');
      expect(await unlockedCodes()).toContain('words-10');
    });

    it('terminar una partida de Supervivencia con 10 aciertos: survival-10, y [] mientras no termina', async () => {
      await alreadyActiveToday();
      await startWords(20);
      // Primero los que ya merecía (words-10), para aislar los de la partida.
      expect(await unlockedCodes()).toEqual(['words-10']);
      const run = await startRun();
      const results = await playSequence(run, [
        ...Array<boolean>(10).fill(true),
        ...Array<boolean>(5).fill(false),
      ]);

      expect(results).toHaveLength(15);
      for (const result of results.slice(0, -1)) {
        expect(result.finished).toBe(false);
        expect(result.newAchievements).toEqual([]);
      }
      const last = results.at(-1)!;
      expect(last).toMatchObject({
        finished: true,
        finishedReason: 'lost',
        score: 10,
        pointsAwarded: 50,
      });
      expect(codes(last.newAchievements)).toEqual(['survival-10']);
      // Sin puntos por logro.
      await expect(statsRow()).resolves.toMatchObject({
        total_points: 50,
        best_survival_score: 10,
      });

      // La siguiente partida con 10 aciertos ya no lo repite.
      const next = await startRun();
      const nextResults = await playSequence(next, [
        ...Array<boolean>(10).fill(true),
        ...Array<boolean>(5).fill(false),
      ]);
      expect(nextResults.at(-1)!.finished).toBe(true);
      expect(nextResults.at(-1)!.newAchievements).toEqual([]);
    });

    it('abandonar: [] con menos de 10 aciertos; survival-10 con 10', async () => {
      await startWords(20);
      await achievements();

      const short = await startRun();
      await playSequence(short, [true, true]);
      const abandoned = (
        await http()
          .post(`/api/v1/survival-runs/${short.id}/abandon`)
          .expect(200)
      ).body as SurvivalRunDto & { newAchievements: AchievementDto[] };
      expect(abandoned).toMatchObject({
        status: 'finished',
        finishedReason: 'abandoned',
        score: 2,
      });
      expect(abandoned.newAchievements).toEqual([]);

      const long = await startRun();
      await playSequence(long, Array<boolean>(10).fill(true));
      const done = (
        await http()
          .post(`/api/v1/survival-runs/${long.id}/abandon`)
          .expect(200)
      ).body as SurvivalRunDto & { newAchievements: AchievementDto[] };
      expect(done.score).toBe(10);
      expect(codes(done.newAchievements)).toEqual(['survival-10']);

      // GET y POST de la partida no traen el campo.
      const read = (
        await http().get(`/api/v1/survival-runs/${long.id}`).expect(200)
      ).body as Record<string, unknown>;
      expect(read).not.toHaveProperty('newAchievements');
    });

    it('gramática: grammar-first al aprobar la primera, [] al reprobar, grammar-a1 y grammar-all al completarlas', async () => {
      await alreadyActiveToday();
      const failed = await grammar('be-basics', 3);
      expect(failed.passed).toBe(false);
      expect(failed.newAchievements).toEqual([]);

      const first = await grammar('be-basics', 10);
      expect(first).toMatchObject({ passed: true, firstPass: true });
      expect(codes(first.newAchievements)).toEqual(['grammar-first']);
      expect(first.newAchievements[0]).toEqual({
        code: 'grammar-first',
        name: 'Gramático I',
        description: 'Aprueba tu primera lección de gramática.',
        icon: '📖',
      });

      const again = await grammar('be-basics', 10);
      expect(again.newAchievements).toEqual([]);

      const a1 = await grammar('articles-basics', 10);
      expect(codes(a1.newAchievements)).toEqual(['grammar-a1']);

      const all = await grammar('past-basics', 10);
      expect(codes(all.newAchievements)).toEqual(['grammar-all']);

      // Sin puntos por logro: el total es la suma de los intentos.
      const total = [failed, first, again, a1, all].reduce(
        (sum, result) => sum + result.pointsAwarded,
        0,
      );
      expect(all.stats.totalPoints).toBe(total);
      await expect(statsRow()).resolves.toMatchObject({ total_points: total });
    });

    it('gramática: los puntos de un intento pueden desbloquear level-5', async () => {
      // Nivel 4 a 10 puntos del 5 (que empieza en 1600).
      await setStats({ total_points: 1590, game_level: 4 });
      const result = await grammar('be-basics', 3);
      expect(result.passed).toBe(false);
      expect(result.stats.gameLevel).toBe(5);
      expect(codes(result.newAchievements)).toEqual(['level-5']);
    });

    it('palabras propias: la quinta da own-words-5; las demás []', async () => {
      for (const term of ['kettle', 'mug', 'spoon', 'fork']) {
        await expect(createMyWord(term)).resolves.toEqual([]);
      }
      const fifth = await createMyWord('plate');
      expect(fifth).toEqual([
        {
          code: 'own-words-5',
          name: 'Mi diccionario',
          description: 'Agrega 5 palabras propias.',
          icon: '✍️',
        },
      ]);
      await expect(createMyWord('bowl')).resolves.toEqual([]);
      expect(await unlockedCodes()).toEqual(['own-words-5']);
      await expect(statsRow()).resolves.toMatchObject({ total_points: 0 });
    });

    it('una acción también desbloquea lo que se merecía de antes', async () => {
      await startWords(10);
      await expect(createMyWord('kettle')).resolves.toEqual([
        expect.objectContaining({ code: 'words-10' }),
      ]);
    });
  });

  it('el panel cuenta los desbloqueados y no evalúa', async () => {
    await expect(dashboard()).resolves.toMatchObject({
      achievements: { unlocked: 0, total: CATALOG.length },
    });
    await startWords(10);
    // Merece words-10, pero el panel solo lee.
    await expect(dashboard()).resolves.toMatchObject({
      achievements: { unlocked: 0, total: CATALOG.length },
    });
    await expect(achievementRows()).resolves.toEqual([]);

    await achievements();
    expect((await dashboard()).achievements).toEqual({
      unlocked: 1,
      total: CATALOG.length,
    });
  });

  it('Swagger documenta /achievements, los DTO y newAchievements', async () => {
    const response = await http().get('/api/docs-json').expect(200);
    const document = response.body as {
      paths: Record<string, unknown>;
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
    const { schemas } = document.components;
    expect(Object.keys(document.paths)).toContain('/api/v1/achievements');
    expect(schemas.AchievementDto.required?.sort()).toEqual(
      ['code', 'description', 'icon', 'name'].sort(),
    );
    expect(
      sorted(schemas.AchievementDto.properties.code.enum as string[]),
    ).toEqual(sorted(CATALOG));
    expect(schemas.AchievementItemDto.properties.unlockedAt).toMatchObject({
      nullable: true,
    });
    expect(schemas.AchievementItemDto.properties.progress).toMatchObject({
      nullable: true,
    });
    expect(schemas.AchievementsDto.required?.sort()).toEqual(
      ['items', 'total', 'unlocked'].sort(),
    );
    expect(schemas.DashboardAchievementsDto.required?.sort()).toEqual(
      ['total', 'unlocked'].sort(),
    );
    expect(schemas.DashboardDto.required).toContain('achievements');
    for (const name of [
      'CompleteSessionResponseDto',
      'SurvivalAnswerResultDto',
      'SurvivalAbandonResultDto',
      'GrammarAttemptResultDto',
      'CreatedMyWordDto',
      'DialogueTurnResultDto',
    ]) {
      expect(schemas[name].required).toContain('newAchievements');
    }
  });
});
