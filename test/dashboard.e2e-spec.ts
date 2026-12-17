import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { ACHIEVEMENTS } from '../src/achievements/achievements.catalog.js';
import { CLOCK } from '../src/common/clock/clock.js';
import { FakeClock } from '../src/common/clock/testing/fake-clock.js';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import { markerText } from '../src/content/example-text.js';
import type { DashboardDto } from '../src/progress/dto/dashboard.dto.js';
import { runSeed } from '../src/seed/run-seed.js';
import type {
  ExerciseDto,
  StudySessionDto,
} from '../src/study/dto/study-session.dto.js';
import type { Random } from '../src/study/exercise.rules.js';
import { RANDOM } from '../src/study/random.js';
import type { PlanItem } from '../src/study/session-plan.js';
import { createTestApp } from './setup-e2e.js';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'content');
const GRAMMAR_FIXTURES = join(import.meta.dirname, 'fixtures', 'grammar');
const DIALOGUE_FIXTURES = join(import.meta.dirname, 'fixtures', 'dialogues');
const STORY_FIXTURES = join(import.meta.dirname, 'fixtures', 'stories');
/** 2026-12-10 10:00 en Bogotá (UTC-5). */
const START = new Date('2026-12-10T15:00:00Z');
/** Con este azar, `shuffle` no cambia el orden: el plan es predecible. */
const IDENTITY: Random = () => 0.999999;

interface WordRow {
  id: string;
  term: string;
  example_en: string;
}

interface OpenApiSchema {
  properties: Record<string, Record<string, unknown>>;
  required?: string[];
}

describe('Panel (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let userId: string;
  const clock = new FakeClock(START);
  let byId: Map<string, WordRow>;
  let byTerm: Map<string, WordRow>;

  const http = () => request(app.getHttpServer());
  const dashboard = async (): Promise<DashboardDto> =>
    (await http().get('/api/v1/dashboard').expect(200)).body as DashboardDto;
  const start = async (): Promise<StudySessionDto> =>
    (await http().post('/api/v1/study-sessions').expect(201))
      .body as StudySessionDto;
  /** Nivel de inglés del usuario, elegido a mano. */
  const setLevel = (level: string) =>
    dataSource.query(
      `UPDATE users SET cefr_level = $1, level_source = 'manual',
         level_chosen_at = now() WHERE id = $2`,
      [level, userId],
    );
  /** Fila de `user_words` del usuario actual para `term`. */
  const startWord = (term: string, box: number) =>
    dataSource.query(
      `INSERT INTO user_words (user_id, word_id, box, next_review_on, first_seen_on, last_reviewed_at)
       VALUES ($1, $2, $3, '2026-12-20', '2026-12-01', now())`,
      [userId, byTerm.get(term)!.id, box],
    );
  const setNewWordsPerDay = (count: number) =>
    dataSource.query('UPDATE users SET new_words_per_day = $1 WHERE id = $2', [
      count,
      userId,
    ]);

  /** Opción correcta y una incorrecta, leídas del plan guardado. */
  const options = async (sessionId: string, exerciseId: string) => {
    const [{ plan }] = await dataSource.query<{ plan: PlanItem[] }[]>(
      'SELECT plan FROM study_sessions WHERE id = $1',
      [sessionId],
    );
    const item = plan.find((i) => i.exerciseId === exerciseId)!;
    return {
      right: item.options!.find((o) => o.wordId === item.wordId)!.optionId,
      wrong: item.options!.find((o) => o.wordId !== item.wordId)!.optionId,
    };
  };
  const answerValue = async (
    sessionId: string,
    exercise: ExerciseDto,
    wrong: boolean,
  ): Promise<string> => {
    if (exercise.type === 'write') {
      return wrong
        ? 'zzz'
        : markerText(byId.get(exercise.word.id)!.example_en)!;
    }
    const { right, wrong: other } = await options(
      sessionId,
      exercise.exerciseId,
    );
    return wrong ? other : right;
  };

  /**
   * Responde todos los ejercicios (también los reintentos que aparezcan):
   * mal el primer intento de las palabras de `wrongTerms`, bien el resto.
   */
  async function answerAll(
    session: StudySessionDto,
    wrongTerms: string[] = [],
  ): Promise<void> {
    let current = session;
    for (;;) {
      const next = current.exercises.find((e) => !e.answered);
      if (!next) return;
      const term = byId.get(next.word.id)!.term;
      const wrong = !next.isRetry && wrongTerms.includes(term);
      await http()
        .post(`/api/v1/study-sessions/${current.id}/answers`)
        .send({
          exerciseId: next.exerciseId,
          answer: await answerValue(current.id, next, wrong),
        })
        .expect(201);
      current = (
        await http().get(`/api/v1/study-sessions/${current.id}`).expect(200)
      ).body as StudySessionDto;
    }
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
    await dataSource.query('TRUNCATE dialogues CASCADE');
    await dataSource.query('TRUNCATE stories CASCADE');
    await runSeed(dataSource, {
      contentDir: FIXTURES,
      grammarDir: GRAMMAR_FIXTURES,
      dialoguesDir: DIALOGUE_FIXTURES,
      storiesDir: STORY_FIXTURES,
      defaultUserId: userId,
    });
    const rows = await dataSource.query<WordRow[]>(
      'SELECT id, term, example_en FROM words',
    );
    byId = new Map(rows.map((row) => [row.id, row]));
    byTerm = new Map(rows.map((row) => [row.term, row]));
  });

  beforeEach(async () => {
    await dataSource.query(
      `TRUNCATE attempts, study_sessions, user_words, user_achievements,
         dialogue_runs, user_dialogues, story_runs, user_story_endings,
         listening_sessions, pronunciation_sessions, user_grammar_lessons,
         grammar_attempts`,
    );
    // Los fixtures de palabras no tienen A1: B2 conserva el comportamiento
    // previo (las 7 palabras disponibles) y nunca sugiere subir.
    await setLevel('B2');
    await dataSource.query(
      'UPDATE users SET level_up_dismissed_at = NULL WHERE id = $1',
      [userId],
    );
    await dataSource.query(
      `UPDATE user_stats SET total_points = 0, game_level = 1,
         current_streak = 0, longest_streak = 0, last_study_on = NULL
       WHERE user_id = $1`,
      [userId],
    );
    await setNewWordsPerDay(10);
    clock.set(START);
  });

  afterAll(async () => {
    await app.close();
  });

  it('usuario nuevo: sin repasos, nuevas según el cupo, sin sesión ni próximo repaso', async () => {
    await setNewWordsPerDay(5);

    await expect(dashboard()).resolves.toEqual({
      user: {
        name: 'Estudiante',
        cefrLevel: 'B2',
        levelChosen: true,
        levelSource: 'manual',
      },
      stats: {
        totalPoints: 0,
        gameLevel: 1,
        pointsForCurrentLevel: 0,
        pointsForNextLevel: 100,
        currentStreak: 0,
        longestStreak: 0,
        studiedToday: false,
      },
      today: {
        dueReviews: 0,
        newWordsAvailable: 5,
        unseenWords: 7,
        pausedWords: 0,
        levelExhausted: false,
        openSessionId: null,
        nextReviewOn: null,
      },
      vocabulary: { total: 7, started: 0, mastered: 0 },
      levelUp: null,
      // B2: las lecciones de gramática (A1, A2) son de repaso; no hay siguiente.
      grammar: {
        nextLesson: null,
        passed: 0,
        total: 3,
      },
      // Sin diálogos B2: el primero `available` sin completar, por `order`.
      dialogues: {
        next: {
          slug: 'coffee-order',
          title: 'Pide un café (prueba)',
          cefrLevel: 'A1',
          isChallenge: false,
        },
        completed: 0,
        total: 3,
      },
      // Sin historias B2: la `available` con menos finales (la primera por
      // `order`); 3 + 2 + 2 finales en los fixtures.
      stories: {
        endingsFound: 0,
        endingsTotal: 7,
        next: {
          slug: 'lost-keys',
          title: 'Las llaves perdidas (prueba)',
          isChallenge: false,
        },
      },
      listening: {
        sessionsCompleted: 0,
        bestScore: null,
        activeSessionId: null,
      },
      pronunciation: {
        sessionsCompleted: 0,
        excellentTotal: 0,
        activeSessionId: null,
      },
      achievements: { unlocked: 0, total: ACHIEVEMENTS.length },
    });

    // Con un cupo mayor que el contenido, el límite son las nunca vistas.
    await setNewWordsPerDay(10);
    await expect(dashboard()).resolves.toMatchObject({
      today: { newWordsAvailable: 7 },
    });
  });

  it('stats es lo mismo que GET /me/stats', async () => {
    await dataSource.query(
      `UPDATE user_stats SET total_points = 420, game_level = 3,
         current_streak = 4, longest_streak = 9, last_study_on = '2026-12-09'
       WHERE user_id = $1`,
      [userId],
    );
    const me = await http().get('/api/v1/me/stats').expect(200);

    const { stats } = await dashboard();

    expect(stats).toEqual(me.body);
    expect(stats).toMatchObject({ totalPoints: 420, currentStreak: 4 });
  });

  it('con una sesión abierta devuelve su id', async () => {
    const session = await start();

    await expect(dashboard()).resolves.toMatchObject({
      today: {
        dueReviews: 0,
        newWordsAvailable: 7,
        openSessionId: session.id,
        nextReviewOn: null,
      },
    });
  });

  it('una sola respuesta ya cuenta como estudio del día (corte 5.1)', async () => {
    const session = await start();
    const [first] = session.exercises;
    // Una respuesta fallada: 0 puntos, pero cuenta (bono diario de 30).
    await http()
      .post(`/api/v1/study-sessions/${session.id}/answers`)
      .send({
        exerciseId: first.exerciseId,
        answer: await answerValue(session.id, first, true),
      })
      .expect(201);
    await expect(dashboard()).resolves.toMatchObject({
      stats: { studiedToday: true, currentStreak: 1, totalPoints: 30 },
      today: { openSessionId: session.id },
    });
  });

  it('tras completar la sesión del día está al día con la fecha del primer repaso; al día siguiente vuelven las falladas', async () => {
    const session = await start();
    expect(session.exercises).toHaveLength(7);
    await answerAll(session, ['agenda', 'luggage']);
    await http()
      .post(`/api/v1/study-sessions/${session.id}/complete`)
      .expect(200);

    // Las acertadas vuelven en 2 días; las falladas, mañana.
    await expect(dashboard()).resolves.toMatchObject({
      stats: { studiedToday: true, currentStreak: 1 },
      today: {
        dueReviews: 0,
        newWordsAvailable: 0,
        unseenWords: 0,
        openSessionId: null,
        nextReviewOn: '2026-12-11',
      },
      vocabulary: { total: 7, started: 7, mastered: 0 },
    });

    clock.advanceDays(1);
    await expect(dashboard()).resolves.toMatchObject({
      stats: { studiedToday: false, currentStreak: 1 },
      today: {
        dueReviews: 2,
        newWordsAvailable: 0,
        openSessionId: null,
        nextReviewOn: null,
      },
    });
  });

  it('el cupo usado hoy descuenta las nuevas aunque queden palabras sin ver', async () => {
    await setNewWordsPerDay(3);
    const session = await start();
    await answerAll(session);
    await http()
      .post(`/api/v1/study-sessions/${session.id}/complete`)
      .expect(200);

    // Agotado el cupo, quedan palabras nunca vistas para una sesión extra.
    await expect(dashboard()).resolves.toMatchObject({
      today: {
        newWordsAvailable: 0,
        unseenWords: 4,
        nextReviewOn: '2026-12-12',
      },
      vocabulary: { started: 3 },
    });

    clock.advanceDays(1);
    await expect(dashboard()).resolves.toMatchObject({
      today: { dueReviews: 0, newWordsAvailable: 3 },
    });
  });

  it('cuenta empezadas y dominadas (caja 5) del usuario actual', async () => {
    const insert = (user: string, term: string, box: number) =>
      dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on, first_seen_on, last_reviewed_at)
         VALUES ($1, $2, $3, '2026-12-20', '2026-12-01', now())`,
        [user, byTerm.get(term)!.id, box],
      );
    await insert(userId, 'postpone', 5);
    await insert(userId, 'agenda', 5);
    await insert(userId, 'book', 3);
    const [{ id: other }] = await dataSource.query<{ id: string }[]>(
      `INSERT INTO users (name, timezone, cefr_level, new_words_per_day)
       VALUES ('Otra', 'America/Bogota', 'B1', 10) RETURNING id`,
    );
    try {
      await insert(other, 'late', 5);

      await expect(dashboard()).resolves.toMatchObject({
        today: {
          dueReviews: 0,
          newWordsAvailable: 4,
          nextReviewOn: '2026-12-20',
        },
        vocabulary: { total: 7, started: 3, mastered: 2 },
      });
    } finally {
      await dataSource.query('DELETE FROM users WHERE id = $1', [other]);
    }
  });

  it('al bajar de nivel las palabras dos niveles por encima quedan en pausa; las del reto no', async () => {
    await startWord('follow up', 2); // B2
    await startWord('book', 2); // B1
    await setLevel('A2');

    await expect(dashboard()).resolves.toMatchObject({
      user: { cefrLevel: 'A2' },
      today: {
        // A2 ve las 2 del seed A2, sin empezar.
        unseenWords: 2,
        newWordsAvailable: 2,
        // B2 queda en pausa; "book" (B1, nivel reto) sigue en el repaso.
        pausedWords: 1,
        levelExhausted: false,
      },
      vocabulary: { total: 7, started: 2 },
      levelUp: null,
    });

    // Al volver a B2 la pausada vuelve a estar disponible.
    await setLevel('B2');
    await expect(dashboard()).resolves.toMatchObject({
      today: { unseenWords: 5, pausedWords: 0 },
    });
  });

  it('nivel agotado: vio todas las palabras disponibles de su nivel', async () => {
    await setLevel('A2');
    await startWord('late', 1);
    await startWord('luggage', 1);

    await expect(dashboard()).resolves.toMatchObject({
      today: {
        unseenWords: 0,
        newWordsAvailable: 0,
        pausedWords: 0,
        levelExhausted: true,
      },
      // Haberlo visto todo no basta para sugerir subir.
      levelUp: null,
    });
  });

  it('sugiere subir con el 80 % consolidado y la gramática aprobada; "Ahora no" la oculta 7 días', async () => {
    await setLevel('A2');
    await startWord('late', 3);
    await startWord('luggage', 4);

    // Falta aprobar la gramática A2 de los fixtures.
    await expect(dashboard()).resolves.toMatchObject({ levelUp: null });

    await dataSource.query(
      `INSERT INTO user_grammar_lessons (user_id, lesson_id, best_score, attempts, passed_at)
       SELECT $1, id, 5, 1, now() FROM grammar_lessons WHERE cefr_level = 'A2'`,
      [userId],
    );
    await expect(dashboard()).resolves.toMatchObject({
      levelUp: { nextLevel: 'B1', reason: 'mastery' },
    });

    await http().post('/api/v1/me/level-up/dismiss').expect(204);
    await expect(dashboard()).resolves.toMatchObject({ levelUp: null });

    clock.advanceDays(6);
    await expect(dashboard()).resolves.toMatchObject({ levelUp: null });

    clock.advanceDays(1);
    await expect(dashboard()).resolves.toMatchObject({
      levelUp: { nextLevel: 'B1', reason: 'mastery' },
    });
  });

  it('"Ahora no" se reinicia al cambiar de nivel (PATCH /me), no al repetir el mismo', async () => {
    await setLevel('A2');
    await startWord('late', 3);
    await startWord('luggage', 4);
    await dataSource.query(
      `INSERT INTO user_grammar_lessons (user_id, lesson_id, best_score, attempts, passed_at)
       SELECT $1, id, 5, 1, now() FROM grammar_lessons WHERE cefr_level = 'A2'`,
      [userId],
    );
    const dismissedAt = async () =>
      (
        await dataSource.query<{ level_up_dismissed_at: Date | null }[]>(
          'SELECT level_up_dismissed_at FROM users WHERE id = $1',
          [userId],
        )
      )[0].level_up_dismissed_at;

    await http().post('/api/v1/me/level-up/dismiss').expect(204);
    await expect(dashboard()).resolves.toMatchObject({ levelUp: null });

    // El mismo nivel no reinicia el "Ahora no".
    await http().patch('/api/v1/me').send({ cefrLevel: 'A2' }).expect(200);
    await expect(dismissedAt()).resolves.toEqual(START);
    await expect(dashboard()).resolves.toMatchObject({ levelUp: null });

    // Cambiar de nivel sí: al volver a A2 la sugerencia reaparece sin
    // esperar los 7 días.
    await http().patch('/api/v1/me').send({ cefrLevel: 'A1' }).expect(200);
    await expect(dismissedAt()).resolves.toBeNull();
    await http().post('/api/v1/me/level-up/dismiss').expect(204);
    await http().patch('/api/v1/me').send({ cefrLevel: 'A2' }).expect(200);
    await expect(dismissedAt()).resolves.toBeNull();
    await expect(dashboard()).resolves.toMatchObject({
      levelUp: { nextLevel: 'B1', reason: 'mastery' },
    });
  });

  it('Swagger documenta /dashboard y los campos nuevos con su nulabilidad', async () => {
    const response = await http().get('/api/docs-json').expect(200);
    const document = response.body as {
      paths: Record<
        string,
        { get?: { parameters?: { name: string; schema: unknown }[] } }
      >;
      components: { schemas: Record<string, OpenApiSchema> };
    };
    const { schemas } = document.components;

    expect(Object.keys(document.paths)).toContain('/api/v1/dashboard');
    expect(schemas.DashboardDto.required?.sort()).toEqual(
      [
        'achievements',
        'dialogues',
        'grammar',
        'levelUp',
        'listening',
        'pronunciation',
        'stats',
        'stories',
        'today',
        'user',
        'vocabulary',
      ].sort(),
    );
    expect(schemas.DashboardGrammarDto.required?.sort()).toEqual(
      ['nextLesson', 'passed', 'total'].sort(),
    );
    expect(schemas.DashboardDialoguesDto.required?.sort()).toEqual(
      ['completed', 'next', 'total'].sort(),
    );
    expect(schemas.DashboardStoriesDto.required?.sort()).toEqual(
      ['endingsFound', 'endingsTotal', 'next'].sort(),
    );
    expect(schemas.DashboardListeningDto.required?.sort()).toEqual(
      ['activeSessionId', 'bestScore', 'sessionsCompleted'].sort(),
    );
    expect(schemas.DashboardListeningDto.properties.bestScore).toMatchObject({
      nullable: true,
    });
    expect(schemas.DashboardPronunciationDto.required?.sort()).toEqual(
      ['activeSessionId', 'excellentTotal', 'sessionsCompleted'].sort(),
    );
    expect(schemas.DashboardStoriesDto.properties.next).toMatchObject({
      nullable: true,
    });
    expect(schemas.DashboardDto.properties.stats).toMatchObject({
      allOf: [{ $ref: '#/components/schemas/MeStatsDto' }],
    });
    expect(schemas.DashboardTodayDto.required?.sort()).toEqual(
      [
        'dueReviews',
        'levelExhausted',
        'newWordsAvailable',
        'nextReviewOn',
        'openSessionId',
        'pausedWords',
        'unseenWords',
      ].sort(),
    );
    expect(schemas.DashboardTodayDto.properties.pausedWords).toMatchObject({
      type: 'integer',
      minimum: 0,
    });
    expect(schemas.DashboardTodayDto.properties.levelExhausted).toMatchObject({
      type: 'boolean',
    });
    expect(schemas.DashboardDto.properties.levelUp).toMatchObject({
      nullable: true,
      allOf: [{ $ref: '#/components/schemas/DashboardLevelUpDto' }],
    });
    expect(schemas.DashboardLevelUpDto.required?.sort()).toEqual(
      ['nextLevel', 'reason'].sort(),
    );
    expect(schemas.DashboardLevelUpDto.properties.reason).toMatchObject({
      enum: ['mastery'],
    });
    expect(schemas.DashboardUserDto.required).toContain('levelSource');
    expect(schemas.DashboardUserDto.properties.levelSource).toMatchObject({
      nullable: true,
    });
    expect(schemas.DashboardDialogueNextDto.required).toContain('isChallenge');
    expect(schemas.DashboardStoryNextDto.required).toContain('isChallenge');
    expect(schemas.DashboardTodayDto.properties.unseenWords).toMatchObject({
      type: 'integer',
      minimum: 0,
    });
    expect(schemas.DashboardTodayDto.properties.unseenWords).not.toHaveProperty(
      'nullable',
    );
    expect(schemas.DashboardTodayDto.properties.openSessionId).toMatchObject({
      type: 'string',
      format: 'uuid',
      nullable: true,
    });
    expect(schemas.DashboardTodayDto.properties.nextReviewOn).toMatchObject({
      type: 'string',
      format: 'date',
      nullable: true,
    });
    expect(schemas.DashboardVocabularyDto.required?.sort()).toEqual(
      ['mastered', 'started', 'total'].sort(),
    );

    expect(schemas.TopicDto.required).toContain('startedWords');
    expect(schemas.WordDto.required).toContain('progress');
    expect(schemas.WordDto.properties.progress).toMatchObject({
      nullable: true,
      allOf: [{ $ref: '#/components/schemas/WordProgressDto' }],
    });
    expect(schemas.WordProgressDto.required?.sort()).toEqual(
      ['box', 'correctCount', 'nextReviewOn', 'wrongCount'].sort(),
    );
    const box = document.paths['/api/v1/words'].get?.parameters?.find(
      (parameter) => parameter.name === 'box',
    );
    expect(box?.schema).toMatchObject({
      enum: ['1', '2', '3', '4', '5', 'new'],
    });

    expect(schemas.SessionSummaryDto.required).toContain('isNewStreakRecord');
    expect(
      schemas.SessionSummaryDto.properties.isNewStreakRecord,
    ).toMatchObject({ type: 'boolean' });
  });
});
