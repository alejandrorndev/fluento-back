import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import type { AchievementDto } from '../src/achievements/dto/achievement.dto.js';
import { CLOCK } from '../src/common/clock/clock.js';
import { FakeClock } from '../src/common/clock/testing/fake-clock.js';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import { ContentValidationError } from '../src/content/seed/content-validation.js';
import type { DashboardDto } from '../src/progress/dto/dashboard.dto.js';
import { runSeed } from '../src/seed/run-seed.js';
import type { Random } from '../src/study/exercise.rules.js';
import type { StoryEndingType } from '../src/stories/stories.enums.js';
import type {
  DashboardStoriesDto,
  StoryAnswerResultDto,
  StoryDecisionResultDto,
  StoryDetailDto,
  StoryNodeDto,
  StoryRunDto,
  StorySummaryDto,
} from '../src/stories/dto/stories.dto.js';
import { RANDOM } from '../src/study/random.js';
import { createTestApp } from './setup-e2e.js';

const CONTENT = join(import.meta.dirname, 'fixtures', 'content');
const DIALOGUES = join(import.meta.dirname, 'fixtures', 'dialogues');
const STORIES = join(import.meta.dirname, 'fixtures', 'stories');
/** 2026-12-10 10:00 en Bogotá (UTC-5). */
const START = new Date('2026-12-10T15:00:00Z');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

/** A1: 3 finales; s2-call (sin pregunta), s3 y end-neutral son compartidos. */
const KEYS = 'lost-keys';
/** B1: 2 finales, misma forma que KEYS. */
const TEAM = 'team-meeting';
/** B1: 2 finales; las dos opciones de s1 y de s2 llevan al mismo nodo. */
const RAINY = 'rainy-day';

/** Los caminos de cada final, como textos de las decisiones. */
const PATHS = {
  keysHome: ['Look in his bag.', 'Go to the café.', 'Say thank you.'],
  keysLongDay: ['Call his sister.', 'Wait at the door.', 'Say nothing.'],
  keysCold: ['Call his sister.', 'Wait in the park.', 'Stay in the park.'],
  teamSuccess: [
    'Prepare slides.',
    'Ask a teammate for help.',
    'Show the demo.',
  ],
  teamFail: ['Write notes.', 'Start the meeting.', 'Skip the demo.'],
  rainySun: ['Take an umbrella.', 'Read a book.', 'Go out.'],
  rainyBooks: ['Run to the bus.', 'Watch a film.', 'Stay inside.'],
};

// --- Fixtures ----------------------------------------------------------------

interface FixtureQuestion {
  promptEn: string;
  options: string[];
  answer: string;
  explanationEs: string;
}

interface FixtureNode {
  paragraphsEn: string[];
  question?: FixtureQuestion;
  decision?: {
    promptEn: string;
    options: { textEn: string; next: string }[];
  };
  ending?: { id: string; titleEs: string; type: StoryEndingType };
}

interface FixtureStory {
  slug: string;
  order: number;
  start: string;
  nodes: Record<string, FixtureNode>;
  [key: string]: unknown;
}

/** Los fixtures por slug: el test sabe qué opción es cuál por su texto. */
const FIXTURES = new Map(
  readdirSync(STORIES)
    .filter((file) => file.endsWith('.json'))
    .map((file) => {
      const story = JSON.parse(
        readFileSync(join(STORIES, file), 'utf8'),
      ) as FixtureStory;
      return [story.slug, { file, story }] as const;
    }),
);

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

const codes = (list: AchievementDto[]) => list.map((a) => a.code);

/** Todas las claves de un JSON, a cualquier profundidad. */
function keysDeep(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, i) => keysDeep(item, `${path}[${i}]`));
  }
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, item]) => [
      `${path}.${key}`,
      ...keysDeep(item, `${path}.${key}`),
    ]);
  }
  return [];
}

/** El nodo de un `StoryRunDto` no filtra respuestas ni destinos. */
function expectNoLeak(body: unknown, node: FixtureNode): void {
  const keys = keysDeep(body).map((key) => key.split('.').at(-1)!);
  for (const leak of [
    'explanationEs',
    'next',
    'correctAnswer',
    'correctOptionId',
    'correct',
  ]) {
    expect(keys).not.toContain(leak);
  }
  const json = JSON.stringify(body);
  if (node.question) {
    expect(json).not.toContain(node.question.explanationEs);
  }
  for (const option of node.decision?.options ?? []) {
    expect(json).not.toContain(`"${option.next}"`);
  }
}

describe('Historias (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let userId: string;
  const clock = new FakeClock(START);
  /** Con 0.999999, `shuffle` no cambia el orden; cada prueba puede cambiarlo. */
  let randomValue = 0.999999;
  const random: Random = () => randomValue;

  const http = () => request(app.getHttpServer());
  const list = async (): Promise<StorySummaryDto[]> =>
    (await http().get('/api/v1/stories').expect(200)).body as StorySummaryDto[];
  const bySlug = async () => new Map((await list()).map((s) => [s.slug, s]));
  const detail = async (slug: string): Promise<StoryDetailDto> =>
    (await http().get(`/api/v1/stories/${slug}`).expect(200))
      .body as StoryDetailDto;
  const start = (slug: string) => http().post(`/api/v1/stories/${slug}/runs`);
  const startOk = async (slug: string): Promise<StoryRunDto> =>
    (await start(slug).expect(201)).body as StoryRunDto;
  const getRun = (id: string) => http().get(`/api/v1/story-runs/${id}`);
  const getRunOk = async (id: string): Promise<StoryRunDto> =>
    (await getRun(id).expect(200)).body as StoryRunDto;
  const answer = (id: string, optionId: unknown) =>
    http().post(`/api/v1/story-runs/${id}/answer`).send({ optionId });
  const decide = (id: string, optionId: unknown) =>
    http().post(`/api/v1/story-runs/${id}/decide`).send({ optionId });
  const abandon = (id: string) =>
    http().post(`/api/v1/story-runs/${id}/abandon`);
  const dashboard = async (): Promise<DashboardStoriesDto> =>
    ((await http().get('/api/v1/dashboard').expect(200)).body as DashboardDto)
      .stories;

  const statsRow = async (): Promise<StatsRow> => {
    const [row] = await dataSource.query<StatsRow[]>(
      `SELECT total_points, game_level, current_streak, longest_streak,
         last_study_on::text AS last_study_on
       FROM user_stats WHERE user_id = $1`,
      [userId],
    );
    return row;
  };
  const setLevel = (level: string) =>
    dataSource.query('UPDATE users SET cefr_level = $1 WHERE id = $2', [
      level,
      userId,
    ]);

  /** El contenido del nodo, tomado del fixture. */
  const contentOf = (slug: string, nodeId: string): FixtureNode =>
    FIXTURES.get(slug)!.story.nodes[nodeId];

  /** El id opaco de la opción correcta (o de una incorrecta) de la pregunta. */
  function questionOptionId(
    slug: string,
    node: StoryNodeDto,
    correct: boolean,
  ): string {
    const { answer: right } = contentOf(slug, node.nodeId).question!;
    return node.question!.options.find((o) => (o.text === right) === correct)!
      .id;
  }

  /** El id opaco de la opción de la decisión con ese texto. */
  function decisionOptionId(node: StoryNodeDto, textEn: string): string {
    const option = node.decision!.options.find((o) => o.textEn === textEn);
    if (!option) {
      throw new Error(`${node.nodeId} no tiene la opción "${textEn}"`);
    }
    return option.id;
  }

  /**
   * Lee una historia nueva tomando las decisiones `path`. Cada pregunta que
   * aparece se responde bien, salvo que `answers` diga otra cosa (en orden).
   */
  async function play(
    slug: string,
    path: string[],
    answers: boolean[] = [],
  ): Promise<{
    run: StoryRunDto;
    answers: StoryAnswerResultDto[];
    decisions: StoryDecisionResultDto[];
  }> {
    const run = await startOk(slug);
    let node = run.node;
    const answered: StoryAnswerResultDto[] = [];
    const decisions: StoryDecisionResultDto[] = [];
    for (const textEn of path) {
      if (node.question) {
        const correct = answers[answered.length] ?? true;
        answered.push(
          (
            await answer(run.id, questionOptionId(slug, node, correct)).expect(
              200,
            )
          ).body as StoryAnswerResultDto,
        );
      }
      const result = (
        await decide(run.id, decisionOptionId(node, textEn)).expect(200)
      ).body as StoryDecisionResultDto;
      decisions.push(result);
      node = result.node;
    }
    return { run, answers: answered, decisions };
  }

  /** Lee una historia hasta un final y devuelve la última decisión. */
  async function finish(
    slug: string,
    path: string[],
    answers: boolean[] = [],
  ): Promise<StoryDecisionResultDto> {
    const { decisions } = await play(slug, path, answers);
    const last = decisions.at(-1)!;
    expect(last.finished).toBe(true);
    return last;
  }

  beforeAll(async () => {
    app = await createTestApp((builder) =>
      builder
        .overrideProvider(CLOCK)
        .useValue(clock)
        .overrideProvider(RANDOM)
        .useValue(random),
    );
    dataSource = app.get(DataSource);
    userId = app.get<AppConfigType>(appConfig.KEY).defaultUserId;
    await dataSource.query('TRUNCATE words, topics, users CASCADE');
    await dataSource.query('TRUNCATE grammar_lessons CASCADE');
    await dataSource.query('TRUNCATE dialogues CASCADE');
    await dataSource.query('TRUNCATE stories CASCADE');
    await runSeed(dataSource, {
      contentDir: CONTENT,
      dialoguesDir: DIALOGUES,
      storiesDir: STORIES,
      defaultUserId: userId,
    });
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE story_runs, user_story_endings, user_words, user_achievements',
    );
    // Nivel fijado (fase 7): los fixtures 02 y 03 son B1, available para un B1.
    await dataSource.query(
      `UPDATE users SET cefr_level = 'B1', level_chosen_at = now() WHERE id = $1`,
      [userId],
    );
    // Una racha de 2 que ya cuenta hoy (2026-12-10): las respuestas no dan
    // bono diario ni la mueven. La prueba de la racha la pone en ayer.
    await dataSource.query(
      `UPDATE user_stats SET total_points = 0, game_level = 1,
         current_streak = 2, longest_streak = 2, last_study_on = '2026-12-10'
       WHERE user_id = $1`,
      [userId],
    );
    randomValue = 0.999999;
    clock.set(START);
  });

  afterAll(async () => {
    await dataSource.query('TRUNCATE user_achievements');
    await app.close();
  });

  it('aplica la migración Stories y el seed es idempotente', async () => {
    await expect(dataSource.showMigrations()).resolves.toBe(false);
    const applied = await dataSource.query<{ name: string }[]>(
      'SELECT name FROM migrations',
    );
    expect(applied.map((row) => row.name)).toContain('Stories1796980000000');

    const before = await dataSource.query<unknown[]>(
      'SELECT * FROM stories ORDER BY "order"',
    );
    expect(before).toHaveLength(3);
    const summary = await runSeed(dataSource, {
      contentDir: CONTENT,
      dialoguesDir: DIALOGUES,
      storiesDir: STORIES,
      defaultUserId: userId,
    });
    expect(summary).toMatchObject({
      storiesInFiles: 3,
      storiesInDatabase: 3,
    });
    await expect(
      dataSource.query('SELECT * FROM stories ORDER BY "order"'),
    ).resolves.toEqual(before);

    const [keys] = await dataSource.query<
      { start_node: string; cover: string; nodes: Record<string, unknown> }[]
    >('SELECT start_node, cover, nodes FROM stories WHERE slug = $1', [KEYS]);
    expect(keys.start_node).toBe('s1');
    expect(keys.cover).toBe('🔑');
    expect(Object.keys(keys.nodes).sort()).toEqual(
      [
        'end-bad',
        'end-good',
        'end-neutral',
        's1',
        's2-bag',
        's2-call',
        's3',
        's3-park',
      ].sort(),
    );
  });

  describe('seed: rechaza contenido inválido', () => {
    let dir: string;

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'fluento-stories-'));
    });

    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    /** Copia los fixtures a `dir`, con `mutate` aplicado a la historia `slug`. */
    async function writeFixtures(
      slug: string,
      mutate: (story: FixtureStory) => void,
    ): Promise<void> {
      for (const { file, story } of FIXTURES.values()) {
        const copy = structuredClone(story);
        if (copy.slug === slug) mutate(copy);
        await writeFile(join(dir, file), JSON.stringify(copy));
      }
    }

    const cases: [string, string, (story: FixtureStory) => void, RegExp][] = [
      [
        'un ciclo',
        KEYS,
        (s) => {
          s.nodes['s3-park'].decision!.options[0].next = 's2-call';
        },
        /nodo s2-call, campo next: hay un ciclo: s2-call → s3-park → s2-call/,
      ],
      [
        'un marcador sin tipo',
        KEYS,
        (s) => {
          s.nodes.s1.paragraphsEn[0] = 'Leo is {{tired|cansado}}.';
        },
        /nodo s1, campo paragraphsEn\[0\]: el marcador \{\{tired\|cansado\}\} debe ser \{\{palabra\|traducción\|tipo\}\}/,
      ],
      [
        'un marcador con un tipo inválido',
        KEYS,
        (s) => {
          s.nodes.s3.paragraphsEn[0] = 'A {{woman|mujer|person}} helps.';
        },
        /nodo s3, campo paragraphsEn\[0\]: el tipo del marcador \{\{woman\|mujer\|person\}\} debe ser uno de: noun, verb/,
      ],
      [
        'llaves sueltas',
        RAINY,
        (s) => {
          s.nodes.s3.paragraphsEn[0] = 'Later, the rain {stops}.';
        },
        /nodo s3, campo paragraphsEn\[0\]: tiene llaves sueltas/,
      ],
      [
        'un solo final',
        TEAM,
        (s) => {
          s.nodes.s3.decision!.options[1].next = 'end-success';
          s.nodes['s3-late'].decision!.options[1].next = 'end-success';
          delete s.nodes['end-fail'];
        },
        /campo nodes: tiene 1 final\(es\): debe tener de 2 a 4/,
      ],
      [
        'un camino con una sola pregunta',
        RAINY,
        (s) => {
          delete s.nodes.s2.question;
        },
        /campo nodes: hay un camino con 1 pregunta\(s\): cada camino debe tener al menos 2/,
      ],
      [
        'un camino de 2 decisiones',
        KEYS,
        (s) => {
          s.nodes['s2-call'].decision!.options[0].next = 'end-good';
        },
        /campo nodes: hay un camino de 2 decisión\(es\)/,
      ],
    ];

    it.each(cases)(
      '%s: no escribe nada',
      async (_name, slug, mutate, message) => {
        const before = await dataSource.query<unknown[]>(
          'SELECT * FROM stories ORDER BY "order"',
        );
        await writeFixtures(slug, mutate);
        const result = runSeed(dataSource, {
          contentDir: CONTENT,
          dialoguesDir: DIALOGUES,
          storiesDir: dir,
          defaultUserId: userId,
        });
        await expect(result).rejects.toBeInstanceOf(ContentValidationError);
        await expect(result).rejects.toThrow(message);
        await expect(
          dataSource.query('SELECT * FROM stories ORDER BY "order"'),
        ).resolves.toEqual(before);
      },
    );

    it('los fixtures sin cambios son válidos', async () => {
      await writeFixtures(KEYS, () => undefined);
      await expect(
        runSeed(dataSource, {
          contentDir: CONTENT,
          dialoguesDir: DIALOGUES,
          storiesDir: dir,
          defaultUserId: userId,
        }),
      ).resolves.toMatchObject({ storiesInFiles: 3 });
    });
  });

  it('lista: todas en orden, recomendadas por nivel, con finales n/m', async () => {
    const stories = await list();
    expect(stories[0]).toEqual({
      slug: KEYS,
      order: 1,
      title: 'Las llaves perdidas (prueba)',
      cefrLevel: 'A1',
      summaryEs: 'Leo no encuentra sus llaves al volver a casa.',
      cover: '🔑',
      recommended: false,
      levelState: 'available',
      endingsFound: 0,
      endingsTotal: 3,
      activeRunId: null,
    });
    expect(
      stories.map((s) => [s.slug, s.order, s.cefrLevel, s.endingsTotal]),
    ).toEqual([
      [KEYS, 1, 'A1', 3],
      [TEAM, 2, 'B1', 2],
      [RAINY, 3, 'B1', 2],
    ]);
    expect(stories.map((s) => s.recommended)).toEqual([false, true, true]);
    expect(stories.map((s) => s.levelState)).toEqual([
      'available',
      'available',
      'available',
    ]);
    for (const story of stories) {
      expect(JSON.stringify(story)).not.toMatch(/nodes|paragraphsEn|endings"/);
    }

    await setLevel('A1');
    expect((await list()).map((s) => s.recommended)).toEqual([
      true,
      false,
      false,
    ]);
    expect((await list()).map((s) => s.levelState)).toEqual([
      'available',
      'locked',
      'locked',
    ]);
    await setLevel('A2');
    expect((await list()).map((s) => s.levelState)).toEqual([
      'available',
      'challenge',
      'challenge',
    ]);
    await setLevel('C1');
    expect((await list()).map((s) => s.recommended)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('detalle: solo los finales descubiertos; 404 y 400', async () => {
    await expect(detail(KEYS)).resolves.toEqual({
      slug: KEYS,
      order: 1,
      title: 'Las llaves perdidas (prueba)',
      cefrLevel: 'A1',
      summaryEs: 'Leo no encuentra sus llaves al volver a casa.',
      cover: '🔑',
      recommended: false,
      levelState: 'available',
      endingsFound: 0,
      endingsTotal: 3,
      activeRunId: null,
      endings: [],
    });

    await finish(KEYS, PATHS.keysCold);
    clock.set(new Date('2026-12-10T16:00:00Z'));
    await finish(KEYS, PATHS.keysHome);
    const found = await detail(KEYS);
    expect(found).toMatchObject({ endingsFound: 2, endingsTotal: 3 });
    // Por fecha de descubrimiento; el tercero solo se cuenta.
    expect(found.endings).toEqual([
      { id: 'cold', titleEs: 'Un resfriado', type: 'bad' },
      { id: 'home', titleEs: 'En casa', type: 'good' },
    ]);
    expect(JSON.stringify(found)).not.toContain('Un día largo');
    expect(JSON.stringify(found)).not.toContain('long-day');

    const missing = await http()
      .get('/api/v1/stories/no-such-story')
      .expect(404);
    expect(missing.body).toMatchObject({
      statusCode: 404,
      code: 'STORY_NOT_FOUND',
    });
    const invalid = await http().get('/api/v1/stories/Not_A_Slug').expect(400);
    expect(invalid.body).toMatchObject({ code: 'VALIDATION_ERROR' });

    const startMissing = await start('no-such-story').expect(404);
    expect(startMissing.body).toMatchObject({ code: 'STORY_NOT_FOUND' });
    await start('Not_A_Slug').expect(400);
  });

  it('la lectura empieza con opciones barajadas, ids opacos y sin respuesta ni destinos', async () => {
    // Con 0, `shuffle` deja 4 opciones en el orden [1, 2, 3, 0] y 2 en [1, 0].
    randomValue = 0;
    const run = await startOk(KEYS);
    const s1 = contentOf(KEYS, 's1');
    expect(run).toEqual({
      id: expect.stringMatching(UUID) as unknown,
      storySlug: KEYS,
      status: 'active',
      answer: null,
      correctAnswers: 0,
      questions: 0,
      node: {
        nodeId: 's1',
        // Crudos, con los marcadores.
        paragraphsEn: [
          'Leo comes home at 6 p.m. He is {{tired|cansado|adjective}}.',
          'He cannot find his {{keys|llaves|noun}}.',
        ],
        question: {
          promptEn: s1.question!.promptEn,
          options: [1, 2, 3, 0].map((index) => ({
            id: expect.stringMatching(UUID) as unknown,
            text: s1.question!.options[index],
          })),
        },
        decision: {
          promptEn: s1.decision!.promptEn,
          options: [1, 0].map((index) => ({
            id: expect.stringMatching(UUID) as unknown,
            textEn: s1.decision!.options[index].textEn,
          })),
        },
        ending: null,
      },
    });
    const ids = [
      ...run.node.question!.options.map((o) => o.id),
      ...run.node.decision!.options.map((o) => o.id),
    ];
    expect(new Set(ids).size).toBe(6);
    expectNoLeak(run, s1);

    // El GET antes de responder tampoco filtra nada.
    const resumed = await getRunOk(run.id);
    expect(resumed).toEqual(run);
    expectNoLeak(resumed, s1);

    // Lo guardado: los ids en el orden mostrado y la posición en el contenido.
    const [stored] = await dataSource.query<
      {
        current_node: string;
        options: {
          question: { id: string; optionIndex: number }[];
          decision: { id: string; optionIndex: number }[];
        };
      }[]
    >('SELECT current_node, options FROM story_runs WHERE id = $1', [run.id]);
    expect(stored).toEqual({
      current_node: 's1',
      options: {
        question: run.node.question!.options.map((o, i) => ({
          id: o.id,
          optionIndex: [1, 2, 3, 0][i],
        })),
        decision: run.node.decision!.options.map((o, i) => ({
          id: o.id,
          optionIndex: [1, 0][i],
        })),
      },
    });

    // El siguiente nodo tampoco filtra y trae ids nuevos.
    await answer(run.id, questionOptionId(KEYS, run.node, true)).expect(200);
    const next = (
      await decide(
        run.id,
        decisionOptionId(run.node, 'Look in his bag.'),
      ).expect(200)
    ).body as StoryDecisionResultDto;
    expect(next.node.nodeId).toBe('s2-bag');
    expectNoLeak(next.node, contentOf(KEYS, 's2-bag'));
    for (const option of next.node.question!.options) {
      expect(Object.keys(option).sort()).toEqual(['id', 'text']);
      expect(ids).not.toContain(option.id);
    }
    for (const option of next.node.decision!.options) {
      expect(Object.keys(option).sort()).toEqual(['id', 'textEn']);
      expect(ids).not.toContain(option.id);
    }
  });

  it('responder: correcta y equivocada, acreditadas al instante; 409 la segunda vez', async () => {
    const run = await startOk(KEYS);
    const s1 = contentOf(KEYS, 's1');
    const correctId = questionOptionId(KEYS, run.node, true);
    const right = (await answer(run.id, correctId).expect(200))
      .body as StoryAnswerResultDto;
    expect(right).toEqual({
      correct: true,
      correctOptionId: correctId,
      correctAnswer: 'His keys',
      explanationEs: s1.question!.explanationEs,
      pointsAwarded: 5,
      // Los puntos se acreditan al responder.
      stats: { totalPoints: 5, gameLevel: 1 },
      progress: {
        pointsAwarded: 5,
        dailyBonus: 0,
        totalPoints: 5,
        gameLevel: 1,
        currentStreak: 2,
        streakExtended: false,
        newAchievements: [],
      },
    });

    const again = await answer(run.id, correctId).expect(409);
    expect(again.body).toMatchObject({
      statusCode: 409,
      code: 'STORY_QUESTION_ALREADY_ANSWERED',
    });
    // Tampoco con otra opción.
    await answer(run.id, questionOptionId(KEYS, run.node, false)).expect(409);

    // Retomar muestra la respuesta ya dada.
    await expect(getRunOk(run.id)).resolves.toMatchObject({
      status: 'active',
      correctAnswers: 1,
      questions: 1,
      answer: {
        optionId: correctId,
        correct: true,
        correctOptionId: correctId,
        correctAnswer: 'His keys',
        explanationEs: s1.question!.explanationEs,
      },
      node: { nodeId: 's1' },
    });

    // Una equivocada en el siguiente nodo.
    const s2 = (
      await decide(
        run.id,
        decisionOptionId(run.node, 'Look in his bag.'),
      ).expect(200)
    ).body as StoryDecisionResultDto;
    const wrongId = questionOptionId(KEYS, s2.node, false);
    const wrong = (await answer(run.id, wrongId).expect(200))
      .body as StoryAnswerResultDto;
    expect(wrong).toEqual({
      correct: false,
      correctOptionId: questionOptionId(KEYS, s2.node, true),
      correctAnswer: 'Nothing',
      explanationEs: 'El texto dice: The bag is empty.',
      pointsAwarded: 0,
      stats: { totalPoints: 5, gameLevel: 1 },
      progress: {
        pointsAwarded: 0,
        dailyBonus: 0,
        totalPoints: 5,
        gameLevel: 1,
        currentStreak: 2,
        streakExtended: false,
        newAchievements: [],
      },
    });
    await expect(getRunOk(run.id)).resolves.toMatchObject({
      correctAnswers: 1,
      questions: 2,
      answer: { optionId: wrongId, correct: false },
    });
    expect((await statsRow()).total_points).toBe(5);
    expect((await bySlug()).get(KEYS)!.activeRunId).toBe(run.id);
  });

  it('responder: 400 con una opción ajena; 404 y 400 por el id', async () => {
    const run = await startOk(KEYS);
    // Una opción de la decisión no es de la pregunta.
    const notQuestion = await answer(
      run.id,
      run.node.decision!.options[0].id,
    ).expect(400);
    expect(notQuestion.body).toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: [{ field: 'optionId' }],
    });
    // Ni una de otra lectura.
    const other = await startOk(TEAM);
    await answer(run.id, other.node.question!.options[0].id).expect(400);
    await answer(run.id, MISSING_ID).expect(400);
    for (const bad of [undefined, 'nope', 42]) {
      const response = await answer(run.id, bad).expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    // La pregunta sigue sin responder.
    await expect(getRunOk(run.id)).resolves.toMatchObject({
      answer: null,
      questions: 0,
    });

    // Un nodo sin pregunta (s2-call) no acepta respuestas.
    await answer(run.id, questionOptionId(KEYS, run.node, true)).expect(200);
    const call = (
      await decide(
        run.id,
        decisionOptionId(run.node, 'Call his sister.'),
      ).expect(200)
    ).body as StoryDecisionResultDto;
    expect(call.node).toMatchObject({ nodeId: 's2-call', question: null });
    await answer(run.id, run.node.question!.options[0].id).expect(400);

    const missing = await answer(
      MISSING_ID,
      run.node.question!.options[0].id,
    ).expect(404);
    expect(missing.body).toMatchObject({ code: 'STORY_RUN_NOT_FOUND' });
    await answer('not-a-uuid', run.node.question!.options[0].id).expect(400);
  });

  it('decidir: 400 STORY_QUESTION_PENDING antes de responder; 400 con una opción ajena', async () => {
    const run = await startOk(KEYS);
    const bagId = decisionOptionId(run.node, 'Look in his bag.');
    const pending = await decide(run.id, bagId).expect(400);
    expect(pending.body).toMatchObject({
      statusCode: 400,
      code: 'STORY_QUESTION_PENDING',
    });
    // Se comprueba antes que la opción.
    await expect(decide(run.id, MISSING_ID).expect(400)).resolves.toMatchObject(
      { body: { code: 'STORY_QUESTION_PENDING' } },
    );
    await expect(getRunOk(run.id)).resolves.toMatchObject({
      node: { nodeId: 's1' },
    });

    await answer(run.id, questionOptionId(KEYS, run.node, true)).expect(200);
    // Una opción de la pregunta no es de la decisión.
    const notDecision = await decide(
      run.id,
      run.node.question!.options[0].id,
    ).expect(400);
    expect(notDecision.body).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'optionId' }],
    });
    const other = await startOk(TEAM);
    await decide(run.id, other.node.decision!.options[0].id).expect(400);
    await decide(run.id, MISSING_ID).expect(400);
    for (const bad of [undefined, 'nope', 42]) {
      const response = await decide(run.id, bad).expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    }

    // Decide y avanza; la decisión anterior ya no vale.
    const next = (await decide(run.id, bagId).expect(200))
      .body as StoryDecisionResultDto;
    expect(next).toMatchObject({
      finished: false,
      summary: null,
      stats: { totalPoints: 5, gameLevel: 1 },
      newAchievements: [],
      // Una decisión intermedia no se puntúa: el progreso actual.
      progress: {
        pointsAwarded: 0,
        dailyBonus: 0,
        totalPoints: 5,
        gameLevel: 1,
        currentStreak: 2,
        streakExtended: false,
        newAchievements: [],
      },
      node: { nodeId: 's2-bag', ending: null },
    });
    // s2-bag tiene pregunta: otra vez bloqueado.
    await expect(
      decide(run.id, decisionOptionId(next.node, 'Go to the café.')).expect(
        400,
      ),
    ).resolves.toMatchObject({ body: { code: 'STORY_QUESTION_PENDING' } });
    await answer(run.id, questionOptionId(KEYS, next.node, true)).expect(200);
    await decide(run.id, bagId).expect(400);

    // Un nodo sin pregunta se decide directamente.
    const call = (
      await decide(
        run.id,
        decisionOptionId(next.node, 'Call his sister.'),
      ).expect(200)
    ).body as StoryDecisionResultDto;
    expect(call.node).toMatchObject({ nodeId: 's2-call', question: null });
    const s3 = (
      await decide(
        run.id,
        decisionOptionId(call.node, 'Wait at the door.'),
      ).expect(200)
    ).body as StoryDecisionResultDto;
    expect(s3.node.nodeId).toBe('s3');

    const missing = await decide(MISSING_ID, bagId).expect(404);
    expect(missing.body).toMatchObject({ code: 'STORY_RUN_NOT_FOUND' });
    await decide('not-a-uuid', bagId).expect(400);
  });

  it('llegar a un final: aciertos acreditados al responder; +10 solo la primera vez', async () => {
    const wordsBefore = await dataSource.query<unknown[]>(
      'SELECT * FROM user_words',
    );
    const { run, answers, decisions } = await play(KEYS, PATHS.keysHome);
    expect(answers.map((a) => a.pointsAwarded)).toEqual([5, 5, 5]);
    expect(answers.map((a) => a.stats.totalPoints)).toEqual([5, 10, 15]);
    decisions.slice(0, -1).forEach((result, index) => {
      expect(result).toMatchObject({
        finished: false,
        summary: null,
        stats: { totalPoints: 5 * (index + 1) },
        newAchievements: [],
        progress: { pointsAwarded: 0, totalPoints: 5 * (index + 1) },
      });
    });

    const last = decisions.at(-1)!;
    expect(last).toMatchObject({
      finished: true,
      node: {
        nodeId: 'end-good',
        paragraphsEn: ['Leo is home and {{happy|feliz|adjective}}.'],
        question: null,
        decision: null,
        ending: { id: 'home', titleEs: 'En casa', type: 'good' },
      },
      summary: {
        endingId: 'home',
        endingTitleEs: 'En casa',
        endingType: 'good',
        newEnding: true,
        points: 15,
        bonus: 10,
        correctAnswers: 3,
        questions: 3,
        endingsFound: 1,
        endingsTotal: 3,
      },
      stats: { totalPoints: 25, gameLevel: 1 },
      // Solo el bono: los 15 de las respuestas ya se dieron.
      progress: { pointsAwarded: 10, dailyBonus: 0, totalPoints: 25 },
    });

    // La racha ya contaba hoy; user_words no se toca.
    await expect(statsRow()).resolves.toEqual({
      total_points: 25,
      game_level: 1,
      current_streak: 2,
      longest_streak: 2,
      last_study_on: '2026-12-10',
    });
    await expect(dataSource.query('SELECT * FROM user_words')).resolves.toEqual(
      wordsBefore,
    );

    const [stored] = await dataSource.query<
      {
        status: string;
        current_node: string;
        correct_answers: number;
        questions: number;
        points: number;
        ending_id: string;
        finished_at: Date;
      }[]
    >(
      `SELECT status, current_node, correct_answers, questions, points,
         ending_id, finished_at
       FROM story_runs WHERE id = $1`,
      [run.id],
    );
    expect(stored).toEqual({
      status: 'completed',
      current_node: 'end-good',
      correct_answers: 3,
      questions: 3,
      points: 15,
      ending_id: 'home',
      finished_at: START,
    });

    // El mismo final otra vez, con un error: sin bono.
    clock.set(new Date('2026-12-10T16:00:00Z'));
    const again = await finish(KEYS, PATHS.keysHome, [true, false, true]);
    expect(again.summary).toEqual({
      endingId: 'home',
      endingTitleEs: 'En casa',
      endingType: 'good',
      newEnding: false,
      points: 10,
      bonus: 0,
      correctAnswers: 2,
      questions: 3,
      endingsFound: 1,
      endingsTotal: 3,
    });
    expect(again.stats).toEqual({ totalPoints: 35, gameLevel: 1 });
    expect(again.progress).toMatchObject({ pointsAwarded: 0, totalPoints: 35 });

    // Otro final (por un nodo compartido y otro sin pregunta): bono otra vez.
    const other = await finish(KEYS, PATHS.keysLongDay, [false, false]);
    expect(other.node).toMatchObject({
      nodeId: 'end-neutral',
      ending: { id: 'long-day', type: 'neutral' },
    });
    expect(other.summary).toMatchObject({
      endingId: 'long-day',
      endingType: 'neutral',
      newEnding: true,
      points: 0,
      bonus: 10,
      correctAnswers: 0,
      questions: 2,
      endingsFound: 2,
      endingsTotal: 3,
    });
    expect(other.stats.totalPoints).toBe(45);

    const endings = await dataSource.query<
      { ending_id: string; found_at: Date }[]
    >(
      `SELECT ending_id, found_at FROM user_story_endings
       WHERE user_id = $1 ORDER BY found_at, ending_id`,
      [userId],
    );
    expect(endings).toEqual([
      { ending_id: 'home', found_at: START },
      { ending_id: 'long-day', found_at: new Date('2026-12-10T16:00:00Z') },
    ]);
    expect((await bySlug()).get(KEYS)).toMatchObject({
      endingsFound: 2,
      endingsTotal: 3,
    });
    expect((await detail(KEYS)).endings.map((e) => e.id)).toEqual([
      'home',
      'long-day',
    ]);
    await expect(statsRow()).resolves.toMatchObject({
      current_streak: 2,
      last_study_on: '2026-12-10',
    });
  });

  it('GET de la lectura para retomarla', async () => {
    const { run, decisions } = await play(TEAM, PATHS.teamSuccess.slice(0, 2));
    const current = decisions[1].node;
    const resumed = await getRunOk(run.id);
    expect(resumed).toEqual({
      id: run.id,
      storySlug: TEAM,
      status: 'active',
      node: current,
      answer: null,
      correctAnswers: 2,
      questions: 2,
    });
    expect(resumed.node.nodeId).toBe('s3');
    // Los mismos ids que se mostraron sirven para seguir.
    await answer(run.id, questionOptionId(TEAM, resumed.node, true)).expect(
      200,
    );
    const last = (
      await decide(
        run.id,
        decisionOptionId(resumed.node, 'Show the demo.'),
      ).expect(200)
    ).body as StoryDecisionResultDto;
    expect(last.finished).toBe(true);

    await expect(getRunOk(run.id)).resolves.toEqual({
      id: run.id,
      storySlug: TEAM,
      status: 'completed',
      node: last.node,
      answer: null,
      correctAnswers: 3,
      questions: 3,
    });
    // Una lectura terminada no se puede seguir.
    const finished = await decide(
      run.id,
      resumed.node.decision!.options[0].id,
    ).expect(409);
    expect(finished.body).toMatchObject({
      statusCode: 409,
      code: 'STORY_RUN_FINISHED',
    });
    await answer(run.id, resumed.node.question!.options[0].id).expect(409);
    await abandon(run.id).expect(409);

    const missing = await getRun(MISSING_ID).expect(404);
    expect(missing.body).toMatchObject({ code: 'STORY_RUN_NOT_FOUND' });
    await getRun('not-a-uuid').expect(400);
  });

  it('abandonar conserva los puntos ya ganados, sin finales; empezar de nuevo abandona la abierta', async () => {
    const { run, decisions } = await play(KEYS, PATHS.keysHome.slice(0, 2));
    const s3 = decisions[1].node;
    await answer(run.id, questionOptionId(KEYS, s3, true)).expect(200);
    const abandoned = (await abandon(run.id).expect(200)).body as StoryRunDto;
    expect(abandoned).toMatchObject({
      id: run.id,
      status: 'abandoned',
      correctAnswers: 3,
      questions: 3,
      node: {
        nodeId: 's3',
        question: { promptEn: s3.question!.promptEn },
        decision: null,
        ending: null,
      },
    });
    await decide(run.id, decisionOptionId(s3, 'Say thank you.')).expect(409);
    await abandon(run.id).expect(409);
    await expect(getRunOk(run.id)).resolves.toMatchObject({
      status: 'abandoned',
      node: { decision: null },
    });

    // Empezar otra vez abandona la abierta.
    const second = await play(TEAM, PATHS.teamFail.slice(0, 1));
    const third = await startOk(TEAM);
    expect(third).toMatchObject({
      status: 'active',
      correctAnswers: 0,
      questions: 0,
      node: { nodeId: 's1' },
    });
    expect(third.id).not.toBe(second.run.id);
    const old = await decide(
      second.run.id,
      second.decisions[0].node.decision!.options[0].id,
    ).expect(409);
    expect(old.body).toMatchObject({ code: 'STORY_RUN_FINISHED' });
    await expect(getRunOk(second.run.id)).resolves.toMatchObject({
      status: 'abandoned',
      node: { nodeId: 's2b', decision: null },
    });

    const runs = await dataSource.query<
      { status: string; ending_id: string | null }[]
    >('SELECT status, ending_id FROM story_runs');
    expect(runs.every((r) => r.ending_id === null)).toBe(true);
    expect(runs.map((r) => r.status).sort()).toEqual([
      'abandoned',
      'abandoned',
      'active',
    ]);
    // 3 aciertos de KEYS y 1 de TEAM ya acreditados; ningún bono.
    await expect(statsRow()).resolves.toMatchObject({
      total_points: 20,
      current_streak: 2,
    });
    await expect(
      dataSource.query('SELECT * FROM user_story_endings'),
    ).resolves.toEqual([]);
    expect((await list()).map((s) => [s.endingsFound, s.activeRunId])).toEqual([
      [0, null],
      [0, third.id],
      [0, null],
    ]);

    // Una lectura de otra historia no abandona esta.
    await startOk(RAINY);
    await expect(getRunOk(third.id)).resolves.toMatchObject({
      status: 'active',
    });
  });

  it('la primera respuesta del día da la racha y el bono diario, aunque sea incorrecta', async () => {
    await dataSource.query(
      `UPDATE user_stats SET last_study_on = '2026-12-09' WHERE user_id = $1`,
      [userId],
    );
    const run = await startOk(KEYS);
    const wrong = (
      await answer(run.id, questionOptionId(KEYS, run.node, false)).expect(200)
    ).body as StoryAnswerResultDto;
    expect(wrong).toMatchObject({
      correct: false,
      pointsAwarded: 0,
      stats: { totalPoints: 30 },
      progress: {
        pointsAwarded: 0,
        dailyBonus: 30,
        totalPoints: 30,
        currentStreak: 3,
        streakExtended: true,
      },
    });
    expect(codes(wrong.progress.newAchievements)).toEqual(['streak-3']);

    // La decisión no otorga nada; la racha ya se movió hoy.
    const next = (
      await decide(
        run.id,
        decisionOptionId(run.node, 'Look in his bag.'),
      ).expect(200)
    ).body as StoryDecisionResultDto;
    expect(next.progress).toEqual({
      pointsAwarded: 0,
      dailyBonus: 0,
      totalPoints: 30,
      gameLevel: 1,
      currentStreak: 3,
      streakExtended: false,
      newAchievements: [],
    });
    const right = (
      await answer(run.id, questionOptionId(KEYS, next.node, true)).expect(200)
    ).body as StoryAnswerResultDto;
    expect(right.progress).toMatchObject({
      pointsAwarded: 5,
      dailyBonus: 0,
      totalPoints: 35,
      streakExtended: false,
    });
    await expect(statsRow()).resolves.toEqual({
      total_points: 35,
      game_level: 1,
      current_streak: 3,
      longest_streak: 3,
      last_study_on: '2026-12-10',
    });
  });

  it('newAchievements: lector, explorador y cuentacuentos; vacío en lo demás', async () => {
    const first = await play(KEYS, PATHS.keysCold);
    for (const result of first.decisions.slice(0, -1)) {
      expect(result.newAchievements).toEqual([]);
    }
    expect(first.decisions.at(-1)!.newAchievements).toEqual([
      {
        code: 'story-first',
        name: 'Lector',
        description: 'Llega a un final de una historia.',
        icon: '📜',
      },
    ]);

    // Repetir un final no vuelve a dar logros.
    expect((await finish(KEYS, PATHS.keysCold)).newAchievements).toEqual([]);
    expect((await finish(RAINY, PATHS.rainySun)).newAchievements).toEqual([]);

    const items = async () =>
      new Map(
        (
          (await http().get('/api/v1/achievements').expect(200)).body as {
            items: (AchievementDto & {
              progress: unknown;
              unlockedAt: string | null;
            })[];
          }
        ).items.map((item) => [item.code, item]),
      );
    const before = await items();
    expect(before.get('stories-all')).toMatchObject({
      unlockedAt: null,
      progress: { current: 2, target: 3 },
    });
    expect(before.get('story-all-endings')).toMatchObject({
      unlockedAt: null,
      progress: null,
    });

    // Los dos finales de RAINY.
    const explorer = await finish(RAINY, PATHS.rainyBooks);
    expect(explorer.newAchievements).toEqual([
      {
        code: 'story-all-endings',
        name: 'Explorador',
        description: 'Descubre todos los finales de una historia.',
        icon: '🗝️',
      },
    ]);

    // Un final en cada historia.
    const all = await finish(TEAM, PATHS.teamFail);
    expect(codes(all.newAchievements)).toEqual(['stories-all']);
    expect(all.newAchievements[0]).toEqual({
      code: 'stories-all',
      name: 'Cuentacuentos',
      description: 'Llega al menos a un final en todas las historias.',
      icon: '📚',
    });
    // Ni el otro final de TEAM (explorador ya está).
    expect((await finish(TEAM, PATHS.teamSuccess)).newAchievements).toEqual([]);

    const after = await items();
    expect(after.get('stories-all')).toMatchObject({
      progress: { current: 3, target: 3 },
    });
    for (const code of ['story-first', 'story-all-endings'] as const) {
      expect(after.get(code)).toMatchObject({ progress: null });
      expect(after.get(code)!.unlockedAt).not.toBeNull();
    }
    const rows = await dataSource.query<{ code: string }[]>(
      'SELECT code FROM user_achievements WHERE user_id = $1 ORDER BY code',
      [userId],
    );
    expect(rows.map((r) => r.code)).toEqual([
      'stories-all',
      'story-all-endings',
      'story-first',
    ]);
  });

  it('el panel muestra los finales descubiertos y la siguiente historia', async () => {
    const team = {
      slug: TEAM,
      title: 'La reunión del equipo (prueba)',
      isChallenge: false,
    };
    const rainy = {
      slug: RAINY,
      title: 'Un día de lluvia (prueba)',
      isChallenge: false,
    };
    const keys = {
      slug: KEYS,
      title: 'Las llaves perdidas (prueba)',
      isChallenge: false,
    };
    await expect(dashboard()).resolves.toEqual({
      endingsFound: 0,
      endingsTotal: 7,
      next: team,
    });
    // Una lectura a medias o abandonada no cuenta.
    await play(TEAM, PATHS.teamSuccess.slice(0, 2));
    await expect(dashboard()).resolves.toEqual({
      endingsFound: 0,
      endingsTotal: 7,
      next: team,
    });

    await finish(TEAM, PATHS.teamSuccess);
    await expect(dashboard()).resolves.toEqual({
      endingsFound: 1,
      endingsTotal: 7,
      next: rainy,
    });
    // Sin recomendadas sin final: la que tenga menos finales descubiertos.
    await finish(RAINY, PATHS.rainySun);
    await expect(dashboard()).resolves.toEqual({
      endingsFound: 2,
      endingsTotal: 7,
      next: keys,
    });
    // Empate (1 cada una): por orden.
    await finish(KEYS, PATHS.keysHome);
    await expect(dashboard()).resolves.toMatchObject({
      endingsFound: 3,
      next: keys,
    });
    // KEYS completa: ya no cuenta; empate entre TEAM y RAINY.
    await finish(KEYS, PATHS.keysLongDay);
    await finish(KEYS, PATHS.keysCold);
    await expect(dashboard()).resolves.toMatchObject({
      endingsFound: 5,
      next: team,
    });
    await finish(TEAM, PATHS.teamFail);
    await expect(dashboard()).resolves.toMatchObject({
      endingsFound: 6,
      next: rainy,
    });
    await finish(RAINY, PATHS.rainyBooks);
    await expect(dashboard()).resolves.toEqual({
      endingsFound: 7,
      endingsTotal: 7,
      next: null,
    });
  });

  it('el panel recomienda según el nivel del usuario', async () => {
    await setLevel('A1');
    await expect(dashboard()).resolves.toMatchObject({
      next: { slug: KEYS },
    });
    // Sin recomendadas: la de menos finales, por orden.
    await setLevel('C1');
    await expect(dashboard()).resolves.toMatchObject({
      next: { slug: KEYS },
    });
  });

  describe('nivel del usuario (fase 7)', () => {
    it('un A1 no puede empezar una historia B1 (locked): 403 CONTENT_LEVEL_LOCKED', async () => {
      await setLevel('A1');
      const response = await start(TEAM).expect(403);
      expect(response.body).toMatchObject({
        statusCode: 403,
        code: 'CONTENT_LEVEL_LOCKED',
        details: { requiredLevel: 'A2' },
      });
      // No crea ninguna lectura.
      const [{ count }] = await dataSource.query<{ count: string }[]>(
        'SELECT count(*) FROM story_runs WHERE user_id = $1',
        [userId],
      );
      expect(count).toBe('0');
      // Una de su nivel sí.
      await startOk(KEYS);
    });

    it('el detalle de una locked responde 200 con levelState (el cliente muestra el candado)', async () => {
      await setLevel('A1');
      await expect(detail(TEAM)).resolves.toMatchObject({
        slug: TEAM,
        cefrLevel: 'B1',
        recommended: false,
        levelState: 'locked',
        endings: [],
      });
    });

    it('un A2 ve las B1 como reto: se pueden empezar y el panel las sugiere con isChallenge', async () => {
      await setLevel('A2');
      await expect(detail(TEAM)).resolves.toMatchObject({
        levelState: 'challenge',
      });
      // Sin recomendadas (no hay A2), primero la available.
      await expect(dashboard()).resolves.toMatchObject({
        next: { slug: KEYS, isChallenge: false },
      });
      await finish(KEYS, PATHS.keysHome);
      await finish(KEYS, PATHS.keysLongDay);
      await finish(KEYS, PATHS.keysCold);
      await expect(dashboard()).resolves.toMatchObject({
        next: { slug: TEAM, isChallenge: true },
      });
      await finish(TEAM, PATHS.teamSuccess);
    });

    it('un A1 con todos los finales de lo suyo no recibe sugerencias locked', async () => {
      await setLevel('A1');
      await finish(KEYS, PATHS.keysHome);
      await finish(KEYS, PATHS.keysLongDay);
      await finish(KEYS, PATHS.keysCold);
      await expect(dashboard()).resolves.toMatchObject({
        endingsFound: 3,
        next: null,
      });
    });

    it('una lectura activa de una historia que quedó locked al bajar de nivel se termina', async () => {
      const [first, ...rest] = PATHS.teamSuccess;
      const { run } = await play(TEAM, [first]);
      await setLevel('A1');

      // Se puede retomar y terminar; la lista la sigue ofreciendo para continuar.
      expect((await bySlug()).get(TEAM)).toMatchObject({
        levelState: 'locked',
        activeRunId: run.id,
      });
      let node = (await getRunOk(run.id)).node;
      let last: StoryDecisionResultDto | undefined;
      for (const textEn of rest) {
        if (node.question) {
          await answer(run.id, questionOptionId(TEAM, node, true)).expect(200);
        }
        last = (
          await decide(run.id, decisionOptionId(node, textEn)).expect(200)
        ).body as StoryDecisionResultDto;
        node = last.node;
      }
      expect(last).toMatchObject({
        finished: true,
        summary: { newEnding: true },
      });
      // Empezar otra vez sí está bloqueado.
      await start(TEAM).expect(403);
    });
  });

  it('Swagger describe las rutas y los esquemas', async () => {
    const response = await http().get('/api/docs-json').expect(200);
    const document = response.body as {
      paths: Record<
        string,
        Record<string, { responses: Record<string, unknown> }>
      >;
      components: { schemas: Record<string, OpenApiSchema> };
    };
    const { paths } = document;
    const { schemas } = document.components;
    const responses = (path: string, method: string) =>
      Object.keys(paths[path][method].responses).sort();
    const required = (name: string) => schemas[name].required?.sort();

    expect(Object.keys(paths)).toEqual(
      expect.arrayContaining([
        '/api/v1/stories',
        '/api/v1/stories/{slug}',
        '/api/v1/stories/{slug}/runs',
        '/api/v1/story-runs/{id}',
        '/api/v1/story-runs/{id}/answer',
        '/api/v1/story-runs/{id}/decide',
        '/api/v1/story-runs/{id}/abandon',
      ]),
    );
    expect(responses('/api/v1/stories/{slug}', 'get')).toEqual([
      '200',
      '400',
      '404',
    ]);
    expect(responses('/api/v1/stories/{slug}/runs', 'post')).toEqual([
      '201',
      '400',
      '403',
      '404',
    ]);
    expect(responses('/api/v1/story-runs/{id}', 'get')).toEqual([
      '200',
      '400',
      '404',
    ]);
    for (const action of ['answer', 'decide', 'abandon']) {
      expect(responses(`/api/v1/story-runs/{id}/${action}`, 'post')).toEqual([
        '200',
        '400',
        '404',
        '409',
      ]);
    }

    const summary = [
      'activeRunId',
      'cefrLevel',
      'cover',
      'endingsFound',
      'endingsTotal',
      'levelState',
      'order',
      'recommended',
      'slug',
      'summaryEs',
      'title',
    ];
    expect(required('StorySummaryDto')).toEqual(summary.sort());
    expect(required('StoryDetailDto')).toEqual([...summary, 'endings'].sort());
    expect(schemas.StorySummaryDto.properties.levelState).toMatchObject({
      enum: ['available', 'challenge', 'locked'],
    });
    expect(required('StoryEndingDto')).toEqual(['id', 'titleEs', 'type']);
    expect(schemas.StoryEndingDto.properties.type).toMatchObject({
      enum: ['good', 'neutral', 'bad'],
    });
    expect(required('StoryNodeDto')).toEqual(
      ['decision', 'ending', 'nodeId', 'paragraphsEn', 'question'].sort(),
    );
    for (const field of ['question', 'decision', 'ending']) {
      expect(schemas.StoryNodeDto.properties[field]).toMatchObject({
        nullable: true,
      });
    }
    expect(required('StoryRunDto')).toEqual(
      [
        'answer',
        'correctAnswers',
        'id',
        'node',
        'questions',
        'status',
        'storySlug',
      ].sort(),
    );
    expect(schemas.StoryRunDto.properties.status).toMatchObject({
      enum: ['active', 'completed', 'abandoned'],
    });
    expect(schemas.StoryRunDto.properties.answer).toMatchObject({
      nullable: true,
    });
    expect(required('StoryRunAnswerDto')).toEqual(
      [
        'correct',
        'correctAnswer',
        'correctOptionId',
        'explanationEs',
        'optionId',
      ].sort(),
    );
    expect(required('StoryAnswerResultDto')).toEqual(
      [
        'correct',
        'correctAnswer',
        'correctOptionId',
        'explanationEs',
        'pointsAwarded',
        'progress',
        'stats',
      ].sort(),
    );
    expect(required('StoryDecisionResultDto')).toEqual(
      [
        'finished',
        'newAchievements',
        'node',
        'progress',
        'stats',
        'summary',
      ].sort(),
    );
    expect(schemas.StoryDecisionResultDto.properties.summary).toMatchObject({
      nullable: true,
    });
    expect(required('StoryRunSummaryDto')).toEqual(
      [
        'bonus',
        'correctAnswers',
        'endingId',
        'endingTitleEs',
        'endingType',
        'endingsFound',
        'endingsTotal',
        'newEnding',
        'points',
        'questions',
      ].sort(),
    );
    // Ninguna opción expuesta trae respuesta ni destino.
    for (const [name, schema] of Object.entries(schemas)) {
      if (!name.startsWith('Story') || !name.includes('Option')) continue;
      expect(Object.keys(schema.properties)).not.toContain('next');
      expect(Object.keys(schema.properties)).not.toContain('correct');
    }
    expect(schemas.DashboardDto.required).toContain('stories');
    expect(required('DashboardStoriesDto')).toEqual(
      ['endingsFound', 'endingsTotal', 'next'].sort(),
    );
    expect(schemas.DashboardStoriesDto.properties.next).toMatchObject({
      nullable: true,
    });
    expect(required('DashboardStoryNextDto')).toEqual(
      ['isChallenge', 'slug', 'title'].sort(),
    );
  });
});
