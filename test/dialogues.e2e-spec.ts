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
import type { DialogueChoiceQuality } from '../src/dialogues/dialogues.enums.js';
import type {
  DialogueDetailDto,
  DialogueNodeDto,
  DialogueRunDto,
  DialogueSummaryDto,
  DialogueTurnResultDto,
} from '../src/dialogues/dto/dialogues.dto.js';
import type { DashboardDto } from '../src/progress/dto/dashboard.dto.js';
import { runSeed } from '../src/seed/run-seed.js';
import type { Random } from '../src/study/exercise.rules.js';
import { RANDOM } from '../src/study/random.js';
import { createTestApp } from './setup-e2e.js';

const CONTENT = join(import.meta.dirname, 'fixtures', 'content');
const DIALOGUES = join(import.meta.dirname, 'fixtures', 'dialogues');
/** 2026-12-10 10:00 en Bogotá (UTC-5). */
const START = new Date('2026-12-10T15:00:00Z');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

/** A1, daily: recuperación tras un `wrong` en n1 y dos finales. */
const COFFEE = 'coffee-order';
/** B1, work: 4 turnos lineales. */
const STANDUP = 'daily-standup';
/** B1, daily: 8 turnos lineales. */
const DOCTOR = 'doctor-appointment';

const B = 'best';
const O = 'ok';
const W = 'wrong';

interface FixtureChoice {
  textEn: string;
  quality: DialogueChoiceQuality;
  feedbackEs: string;
  next: string;
}

interface FixtureNode {
  textEn: string;
  textEs: string;
  end?: true;
  choices?: FixtureChoice[];
}

interface FixtureDialogue {
  slug: string;
  order: number;
  nodes: Record<string, FixtureNode>;
  [key: string]: unknown;
}

/** Los fixtures por slug: el test sabe qué opción es cuál por su texto. */
const FIXTURES = new Map(
  readdirSync(DIALOGUES)
    .filter((file) => file.endsWith('.json'))
    .map((file) => {
      const dialogue = JSON.parse(
        readFileSync(join(DIALOGUES, file), 'utf8'),
      ) as FixtureDialogue;
      return [dialogue.slug, { file, dialogue }] as const;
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

describe('Diálogos (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let userId: string;
  const clock = new FakeClock(START);
  /** Con 0.999999, `shuffle` no cambia el orden; cada prueba puede cambiarlo. */
  let randomValue = 0.999999;
  const random: Random = () => randomValue;

  const http = () => request(app.getHttpServer());
  const list = async (): Promise<DialogueSummaryDto[]> =>
    (await http().get('/api/v1/dialogues').expect(200))
      .body as DialogueSummaryDto[];
  const start = (slug: string) => http().post(`/api/v1/dialogues/${slug}/runs`);
  const startOk = async (slug: string): Promise<DialogueRunDto> =>
    (await start(slug).expect(201)).body as DialogueRunDto;
  const getRun = (id: string) => http().get(`/api/v1/dialogue-runs/${id}`);
  const choose = (id: string, choiceId: unknown) =>
    http().post(`/api/v1/dialogue-runs/${id}/choices`).send({ choiceId });
  const abandon = (id: string) =>
    http().post(`/api/v1/dialogue-runs/${id}/abandon`);
  const dashboard = async (): Promise<DashboardDto['dialogues']> =>
    ((await http().get('/api/v1/dashboard').expect(200)).body as DashboardDto)
      .dialogues;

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
    FIXTURES.get(slug)!.dialogue.nodes[nodeId];

  /** El id opaco de la opción de calidad `quality` en el nodo mostrado. */
  function choiceId(
    slug: string,
    node: DialogueNodeDto,
    quality: DialogueChoiceQuality,
  ): string {
    const text = contentOf(slug, node.nodeId).choices!.find(
      (c) => c.quality === quality,
    )!.textEn;
    return node.choices.find((c) => c.textEn === text)!.id;
  }

  /** Juega una partida nueva eligiendo, turno a turno, las calidades dadas. */
  async function play(
    slug: string,
    qualities: DialogueChoiceQuality[],
  ): Promise<{ run: DialogueRunDto; results: DialogueTurnResultDto[] }> {
    const run = await startOk(slug);
    let node = run.node;
    const results: DialogueTurnResultDto[] = [];
    for (const quality of qualities) {
      const result = (
        await choose(run.id, choiceId(slug, node, quality)).expect(200)
      ).body as DialogueTurnResultDto;
      results.push(result);
      node = result.node;
    }
    return { run, results };
  }

  /** Juega una partida completa y devuelve el último turno. */
  async function finish(
    slug: string,
    qualities: DialogueChoiceQuality[],
  ): Promise<DialogueTurnResultDto> {
    const { results } = await play(slug, qualities);
    const last = results.at(-1)!;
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
    await runSeed(dataSource, {
      contentDir: CONTENT,
      dialoguesDir: DIALOGUES,
      defaultUserId: userId,
    });
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE dialogue_runs, user_dialogues, user_words, user_achievements',
    );
    // Nivel fijado (fase 7): los fixtures 02 y 03 son B1, available para un B1.
    await dataSource.query(
      `UPDATE users SET cefr_level = 'B1', level_chosen_at = now() WHERE id = $1`,
      [userId],
    );
    // Una racha de 2 que ya cuenta hoy (2026-12-10): los turnos no dan bono
    // diario ni la mueven. La prueba de la racha la pone en ayer.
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

  it('aplica la migración Dialogues y el seed es idempotente', async () => {
    await expect(dataSource.showMigrations()).resolves.toBe(false);
    const applied = await dataSource.query<{ name: string }[]>(
      'SELECT name FROM migrations',
    );
    expect(applied.map((row) => row.name)).toContain('Dialogues1796970000000');

    const before = await dataSource.query<unknown[]>(
      'SELECT * FROM dialogues ORDER BY "order"',
    );
    expect(before).toHaveLength(3);
    const summary = await runSeed(dataSource, {
      contentDir: CONTENT,
      dialoguesDir: DIALOGUES,
      defaultUserId: userId,
    });
    expect(summary).toMatchObject({
      dialoguesInFiles: 3,
      dialoguesInDatabase: 3,
    });
    await expect(
      dataSource.query('SELECT * FROM dialogues ORDER BY "order"'),
    ).resolves.toEqual(before);

    const [coffee] = await dataSource.query<
      { start_node: string; nodes: Record<string, FixtureNode> }[]
    >('SELECT start_node, nodes FROM dialogues WHERE slug = $1', [COFFEE]);
    expect(coffee.start_node).toBe('n1');
    expect(Object.keys(coffee.nodes).sort()).toEqual(
      ['end-bad', 'end-good', 'n1', 'n1b', 'n2', 'n3', 'n4'].sort(),
    );
  });

  describe('seed: rechaza contenido inválido', () => {
    let dir: string;

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'fluento-dialogues-'));
    });

    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    /** Copia los fixtures a `dir`, con `mutate` aplicado al diálogo `slug`. */
    async function writeFixtures(
      slug: string,
      mutate: (dialogue: FixtureDialogue) => void,
    ): Promise<void> {
      for (const { file, dialogue } of FIXTURES.values()) {
        const copy = structuredClone(dialogue);
        if (copy.slug === slug) mutate(copy);
        await writeFile(join(dir, file), JSON.stringify(copy));
      }
    }

    const cases: [
      string,
      string,
      (dialogue: FixtureDialogue) => void,
      RegExp,
    ][] = [
      [
        'un ciclo',
        COFFEE,
        (d) => {
          d.nodes.n4.choices![0].next = 'n2';
        },
        /nodo n2, campo next: hay un ciclo: n2 → n3 → n4 → n2/,
      ],
      [
        'un nodo inalcanzable',
        COFFEE,
        (d) => {
          d.nodes.orphan = { textEn: 'Bye.', textEs: 'Adiós.', end: true };
        },
        /nodo orphan, campo \(nodo\): no se alcanza desde start/,
      ],
      [
        'dos opciones best',
        COFFEE,
        (d) => {
          d.nodes.n2.choices![1].quality = 'best';
        },
        /nodo n2, campo choices: debe tener exactamente una opción best \(tiene 2\)/,
      ],
      [
        'un camino demasiado corto',
        COFFEE,
        (d) => {
          d.nodes.n1.choices![0].next = 'n3';
        },
        /campo nodes: hay un camino de 3 turno\(s\)/,
      ],
      [
        'un camino demasiado largo',
        DOCTOR,
        (d) => {
          d.nodes.d9 = structuredClone(d.nodes.d8);
          for (const choice of d.nodes.d8.choices!) choice.next = 'd9';
        },
        /campo nodes: hay un camino de 9 turnos/,
      ],
    ];

    it.each(cases)(
      '%s: no escribe nada',
      async (_name, slug, mutate, message) => {
        const before = await dataSource.query<unknown[]>(
          'SELECT * FROM dialogues ORDER BY "order"',
        );
        await writeFixtures(slug, mutate);
        const result = runSeed(dataSource, {
          contentDir: CONTENT,
          dialoguesDir: dir,
          defaultUserId: userId,
        });
        await expect(result).rejects.toBeInstanceOf(ContentValidationError);
        await expect(result).rejects.toThrow(message);
        await expect(
          dataSource.query('SELECT * FROM dialogues ORDER BY "order"'),
        ).resolves.toEqual(before);
      },
    );

    it('los fixtures sin cambios son válidos', async () => {
      await writeFixtures(COFFEE, () => undefined);
      await expect(
        runSeed(dataSource, {
          contentDir: CONTENT,
          dialoguesDir: dir,
          defaultUserId: userId,
        }),
      ).resolves.toMatchObject({ dialoguesInFiles: 3 });
    });
  });

  it('lista: todos en orden, recomendados por el nivel del usuario', async () => {
    const dialogues = await list();
    expect(dialogues[0]).toEqual({
      slug: COFFEE,
      order: 1,
      title: 'Pide un café (prueba)',
      cefrLevel: 'A1',
      category: 'daily',
      summaryEs: 'Pides un café en una cafetería.',
      character: { name: 'Emma', roleEs: 'Barista', avatar: '☕' },
      recommended: false,
      levelState: 'available',
      bestStars: null,
      completions: 0,
      activeRunId: null,
    });
    expect(
      dialogues.map((d) => [d.slug, d.order, d.cefrLevel, d.category]),
    ).toEqual([
      [COFFEE, 1, 'A1', 'daily'],
      [STANDUP, 2, 'B1', 'work'],
      [DOCTOR, 3, 'B1', 'daily'],
    ]);
    expect(dialogues.map((d) => d.recommended)).toEqual([false, true, true]);
    expect(dialogues.map((d) => d.levelState)).toEqual([
      'available',
      'available',
      'available',
    ]);
    for (const dialogue of dialogues) {
      expect(dialogue).not.toHaveProperty('goalEs');
      expect(JSON.stringify(dialogue)).not.toContain('nodes');
    }

    await setLevel('A1');
    expect((await list()).map((d) => d.recommended)).toEqual([
      true,
      false,
      false,
    ]);
    expect((await list()).map((d) => d.levelState)).toEqual([
      'available',
      'locked',
      'locked',
    ]);
    await setLevel('A2');
    expect((await list()).map((d) => d.levelState)).toEqual([
      'available',
      'challenge',
      'challenge',
    ]);
    await setLevel('B2');
    expect((await list()).map((d) => d.recommended)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('detalle con goalEs; 404 y 400', async () => {
    const detail = (
      await http().get(`/api/v1/dialogues/${STANDUP}`).expect(200)
    ).body as DialogueDetailDto;
    expect(detail).toEqual({
      slug: STANDUP,
      order: 2,
      title: 'La reunión diaria (prueba)',
      cefrLevel: 'B1',
      category: 'work',
      summaryEs: 'Cuentas en qué trabajaste ayer.',
      character: { name: 'Tom', roleEs: 'Líder técnico', avatar: '🧑‍💻' },
      recommended: true,
      levelState: 'available',
      bestStars: null,
      completions: 0,
      activeRunId: null,
      goalEs: 'Da tu reporte de forma clara.',
    });
    expect(JSON.stringify(detail)).not.toContain('Question');

    const missing = await http()
      .get('/api/v1/dialogues/no-such-dialogue')
      .expect(404);
    expect(missing.body).toMatchObject({
      statusCode: 404,
      code: 'DIALOGUE_NOT_FOUND',
    });
    const invalid = await http()
      .get('/api/v1/dialogues/Not_A_Slug')
      .expect(400);
    expect(invalid.body).toMatchObject({ code: 'VALIDATION_ERROR' });

    const startMissing = await start('no-such-dialogue').expect(404);
    expect(startMissing.body).toMatchObject({ code: 'DIALOGUE_NOT_FOUND' });
    await start('Not_A_Slug').expect(400);
  });

  it('la partida empieza con opciones barajadas, ids opacos y sin calidad ni feedback', async () => {
    // Con 0, `shuffle` deja las 3 opciones en el orden [1, 2, 0].
    randomValue = 0;
    const run = await startOk(COFFEE);
    const n1 = contentOf(COFFEE, 'n1');
    expect(run).toEqual({
      id: expect.stringMatching(UUID) as unknown,
      dialogueSlug: COFFEE,
      status: 'active',
      character: { name: 'Emma', roleEs: 'Barista', avatar: '☕' },
      turnCount: 0,
      node: {
        nodeId: 'n1',
        textEn: n1.textEn,
        textEs: n1.textEs,
        end: false,
        choices: [1, 2, 0].map((index) => ({
          id: expect.stringMatching(UUID) as unknown,
          textEn: n1.choices![index].textEn,
        })),
      },
    });
    expect(new Set(run.node.choices.map((c) => c.id)).size).toBe(3);

    const body = JSON.stringify(run);
    for (const leak of [
      'quality',
      'feedbackEs',
      'best',
      'wrong',
      'next',
      ...n1.choices!.map((c) => c.feedbackEs),
    ]) {
      expect(body).not.toContain(leak);
    }

    // Lo guardado: los ids en el orden mostrado y la posición en el contenido.
    const [stored] = await dataSource.query<
      { options: { id: string; choiceIndex: number }[]; current_node: string }[]
    >('SELECT options, current_node FROM dialogue_runs WHERE id = $1', [
      run.id,
    ]);
    expect(stored).toEqual({
      current_node: 'n1',
      options: run.node.choices.map((c, i) => ({
        id: c.id,
        choiceIndex: [1, 2, 0][i],
      })),
    });

    // El siguiente nodo tampoco filtra nada de sus opciones.
    const result = (
      await choose(run.id, choiceId(COFFEE, run.node, B)).expect(200)
    ).body as DialogueTurnResultDto;
    expect(result.node.nodeId).toBe('n2');
    for (const choice of result.node.choices) {
      expect(Object.keys(choice).sort()).toEqual(['id', 'textEn']);
    }
    expect(JSON.stringify(result.node)).not.toMatch(/quality|feedbackEs/);
    // Ids nuevos en cada nodo.
    for (const choice of result.node.choices) {
      expect(run.node.choices.map((c) => c.id)).not.toContain(choice.id);
    }
  });

  it('mejor camino: 3 estrellas, puntos turno a turno y +10 solo la primera vez', async () => {
    const wordsBefore = await dataSource.query<unknown[]>(
      'SELECT * FROM user_words',
    );
    const { run, results } = await play(COFFEE, [B, B, B, B]);

    // Turnos intermedios: calidad y feedback, sin resumen; los puntos del
    // turno se acreditan al instante.
    const n1 = contentOf(COFFEE, 'n1');
    expect(results[0]).toEqual({
      quality: 'best',
      feedbackEs: n1.choices![0].feedbackEs,
      chosenTextEn: n1.choices![0].textEn,
      bestTextEn: n1.choices![0].textEn,
      pointsAwarded: 5,
      node: {
        nodeId: 'n2',
        textEn: 'Small or large?',
        textEs: '¿Pequeño o grande?',
        end: false,
        choices: expect.any(Array) as unknown,
      },
      finished: false,
      summary: null,
      stats: { totalPoints: 5, gameLevel: 1 },
      newAchievements: [],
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
    results.slice(0, 3).forEach((result, index) => {
      expect(result).toMatchObject({
        finished: false,
        summary: null,
        pointsAwarded: 5,
        stats: { totalPoints: 5 * (index + 1) },
        newAchievements: [],
        progress: { pointsAwarded: 5, totalPoints: 5 * (index + 1) },
      });
    });

    const last = results[3];
    expect(last).toMatchObject({
      quality: 'best',
      pointsAwarded: 5,
      finished: true,
      node: {
        nodeId: 'end-good',
        textEn: 'Thanks! Have a nice day!',
        textEs: '¡Gracias! ¡Que tengas un buen día!',
        end: true,
        choices: [],
      },
      summary: {
        points: 20,
        bonus: 10,
        stars: 3,
        bestStars: 3,
        turns: 4,
        bestCount: 4,
        okCount: 0,
        wrongCount: 0,
        firstCompletion: true,
      },
      stats: { totalPoints: 30, gameLevel: 1 },
      // El último turno (5) más el bono (10): los 15 de antes ya se dieron.
      progress: { pointsAwarded: 15, dailyBonus: 0, totalPoints: 30 },
    });

    // La racha ya contaba hoy; user_words no se toca.
    await expect(statsRow()).resolves.toEqual({
      total_points: 30,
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
        points: number;
        stars: number;
        options: unknown[];
        turns: unknown[];
        finished_at: Date;
      }[]
    >(
      `SELECT status, current_node, points, stars, options, turns, finished_at
       FROM dialogue_runs WHERE id = $1`,
      [run.id],
    );
    expect(stored).toEqual({
      status: 'completed',
      current_node: 'end-good',
      points: 20,
      stars: 3,
      options: [],
      turns: ['n1', 'n2', 'n3', 'n4'].map((nodeId) => ({
        nodeId,
        choiceIndex: 0,
        textEn: contentOf(COFFEE, nodeId).choices![0].textEn,
        quality: 'best',
        points: 5,
      })),
      finished_at: START,
    });

    // Segunda vez: sin bono.
    clock.set(new Date('2026-12-10T16:00:00Z'));
    const again = await finish(COFFEE, [B, B, B, B]);
    expect(again.summary).toMatchObject({
      points: 20,
      bonus: 0,
      stars: 3,
      firstCompletion: false,
    });
    expect(again.stats).toEqual({ totalPoints: 50, gameLevel: 1 });
    expect(again.progress).toMatchObject({ pointsAwarded: 5, totalPoints: 50 });

    const [progress] = await dataSource.query<
      { best_stars: number; completions: number; first_completed_at: Date }[]
    >(
      `SELECT best_stars, completions, first_completed_at FROM user_dialogues
       WHERE user_id = $1`,
      [userId],
    );
    expect(progress).toEqual({
      best_stars: 3,
      completions: 2,
      first_completed_at: START,
    });
    expect((await list())[0]).toMatchObject({ bestStars: 3, completions: 2 });
    expect((await statsRow()).current_streak).toBe(2);
  });

  it('con errores: nodo de recuperación, menos estrellas y el otro final', async () => {
    const { results } = await play(COFFEE, [W, B, O, B, B]);
    const n1 = contentOf(COFFEE, 'n1');
    const n1b = contentOf(COFFEE, 'n1b');

    // La respuesta wrong lleva a la recuperación y muestra la mejor.
    expect(results[0]).toMatchObject({
      quality: 'wrong',
      feedbackEs: n1.choices![2].feedbackEs,
      chosenTextEn: 'I am fine, thanks.',
      bestTextEn: 'A coffee, please.',
      pointsAwarded: 0,
      finished: false,
      node: { nodeId: 'n1b', textEn: n1b.textEn, end: false },
    });
    expect(results[0].node.choices.map((c) => c.textEn).sort()).toEqual(
      n1b.choices!.map((c) => c.textEn).sort(),
    );
    expect(results[1]).toMatchObject({
      quality: 'best',
      node: { nodeId: 'n2' },
    });
    expect(results[2]).toMatchObject({
      quality: 'ok',
      chosenTextEn: 'Large.',
      bestTextEn: 'Large, please.',
      pointsAwarded: 2,
    });
    // 0 + 5 + 2 + 5 + 5 = 17 de 25: 0.68, 2 estrellas.
    expect(results[4]).toMatchObject({
      finished: true,
      node: { nodeId: 'end-good', end: true },
      summary: {
        points: 17,
        bonus: 10,
        stars: 2,
        bestStars: 2,
        turns: 5,
        bestCount: 3,
        okCount: 1,
        wrongCount: 1,
        firstCompletion: true,
      },
      stats: { totalPoints: 27 },
    });

    // Un wrong en el último turno lleva al otro final: 6 de 20, 1 estrella.
    const bad = await finish(COFFEE, [O, O, O, W]);
    expect(bad).toMatchObject({
      quality: 'wrong',
      node: {
        nodeId: 'end-bad',
        textEn: 'Um... you need to pay for the coffee.',
        end: true,
        choices: [],
      },
      summary: {
        points: 6,
        bonus: 0,
        stars: 1,
        bestStars: 2,
        turns: 4,
        bestCount: 0,
        okCount: 3,
        wrongCount: 1,
        firstCompletion: false,
      },
      stats: { totalPoints: 33 },
    });
    expect((await list())[0]).toMatchObject({ bestStars: 2, completions: 2 });
  });

  it('estrellas en los umbrales', async () => {
    // 4 turnos: 5 + 5 + 2 + 0 = 12 de 20, justo 0.6: 2 estrellas.
    const atTwo = await finish(STANDUP, [B, B, O, W]);
    expect(atTwo.summary).toMatchObject({ points: 12, stars: 2 });
    // 5 + 2 + 2 + 2 = 11 de 20 (0.55): 1 estrella.
    const belowTwo = await finish(STANDUP, [B, O, O, O]);
    expect(belowTwo.summary).toMatchObject({ points: 11, stars: 1 });
    // 17 de 20 (0.85): 2 estrellas.
    const belowThree = await finish(STANDUP, [B, B, B, O]);
    expect(belowThree.summary).toMatchObject({ points: 17, stars: 2 });
    // 8 turnos: 7 best y 1 ok = 37 de 40 (0.925): 3 estrellas sin ser perfecta.
    const three = await finish(DOCTOR, [B, B, B, O, B, B, B, B]);
    expect(three.summary).toMatchObject({
      points: 37,
      stars: 3,
      turns: 8,
      okCount: 1,
    });
    // 6 best y 2 ok = 34 de 40 (0.85): 2 estrellas.
    const two = await finish(DOCTOR, [O, B, B, B, B, B, B, O]);
    expect(two.summary).toMatchObject({ points: 34, stars: 2, bestStars: 3 });

    const byslug = new Map((await list()).map((d) => [d.slug, d]));
    expect(byslug.get(STANDUP)).toMatchObject({ bestStars: 2, completions: 3 });
    expect(byslug.get(DOCTOR)).toMatchObject({ bestStars: 3, completions: 2 });
    expect(byslug.get(COFFEE)).toMatchObject({
      bestStars: null,
      completions: 0,
    });
  });

  it('GET de la partida para retomarla', async () => {
    const { run, results } = await play(COFFEE, [B, O]);
    const resumed = (await getRun(run.id).expect(200)).body as DialogueRunDto;
    expect(resumed).toEqual({
      id: run.id,
      dialogueSlug: COFFEE,
      status: 'active',
      character: run.character,
      turnCount: 2,
      node: results[1].node,
    });
    expect(resumed.node.nodeId).toBe('n3');
    // Las mismas opciones (y ids) que se mostraron sirven para seguir.
    const next = (
      await choose(run.id, choiceId(COFFEE, resumed.node, B)).expect(200)
    ).body as DialogueTurnResultDto;
    expect(next.node.nodeId).toBe('n4');

    const last = (
      await choose(run.id, choiceId(COFFEE, next.node, B)).expect(200)
    ).body as DialogueTurnResultDto;
    expect(last.finished).toBe(true);
    const completed = (await getRun(run.id).expect(200)).body as DialogueRunDto;
    expect(completed).toMatchObject({
      status: 'completed',
      turnCount: 4,
      node: { nodeId: 'end-good', end: true, choices: [] },
    });

    const missing = await getRun(MISSING_ID).expect(404);
    expect(missing.body).toMatchObject({ code: 'DIALOGUE_RUN_NOT_FOUND' });
    await getRun('not-a-uuid').expect(400);
  });

  it('409 al jugar una partida terminada; 400 con un choiceId ajeno', async () => {
    const run = await startOk(COFFEE);
    const first = (
      await choose(run.id, choiceId(COFFEE, run.node, B)).expect(200)
    ).body as DialogueTurnResultDto;

    // Una opción del nodo anterior ya no vale.
    const stale = await choose(run.id, run.node.choices[0].id).expect(400);
    expect(stale.body).toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: [
        {
          field: 'choiceId',
          messages: ['no es una opción del nodo actual de la partida'],
        },
      ],
    });
    // Ni una de otra partida.
    const other = await startOk(STANDUP);
    await choose(run.id, other.node.choices[0].id).expect(400);
    await choose(run.id, MISSING_ID).expect(400);
    for (const bad of [undefined, 'nope', 42]) {
      const response = await choose(run.id, bad).expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    // La partida sigue en el mismo nodo.
    const still = (await getRun(run.id).expect(200)).body as DialogueRunDto;
    expect(still).toMatchObject({ turnCount: 1, node: first.node });

    let node = first.node;
    for (let i = 0; i < 3; i++) {
      node = (
        (await choose(run.id, choiceId(COFFEE, node, B)).expect(200))
          .body as DialogueTurnResultDto
      ).node;
    }
    const finished = await choose(run.id, first.node.choices[0].id).expect(409);
    expect(finished.body).toMatchObject({
      statusCode: 409,
      code: 'DIALOGUE_RUN_FINISHED',
    });
    await abandon(run.id).expect(409);
    expect((await statsRow()).total_points).toBe(30);

    const missing = await choose(MISSING_ID, first.node.choices[0].id).expect(
      404,
    );
    expect(missing.body).toMatchObject({ code: 'DIALOGUE_RUN_NOT_FOUND' });
    await choose('not-a-uuid', first.node.choices[0].id).expect(400);
  });

  it('abandonar conserva los puntos ya ganados, sin progreso; empezar de nuevo abandona la abierta', async () => {
    const { run, results } = await play(COFFEE, [B, B, B]);
    expect((await list())[0].activeRunId).toBe(run.id);
    const abandoned = (await abandon(run.id).expect(200))
      .body as DialogueRunDto;
    expect(abandoned).toMatchObject({
      id: run.id,
      status: 'abandoned',
      turnCount: 3,
      node: { nodeId: results[2].node.nodeId, end: false, choices: [] },
    });
    await choose(run.id, results[2].node.choices[0].id).expect(409);
    await abandon(run.id).expect(409);
    await expect(getRun(run.id).expect(200)).resolves.toMatchObject({
      body: { status: 'abandoned', node: { choices: [] } },
    });

    // Empezar otra vez abandona la abierta.
    const second = await play(STANDUP, [B, B]);
    const third = await startOk(STANDUP);
    expect(third).toMatchObject({
      status: 'active',
      turnCount: 0,
      node: { nodeId: 's1' },
    });
    expect(third.id).not.toBe(second.run.id);
    const old = await choose(
      second.run.id,
      second.results[1].node.choices[0].id,
    ).expect(409);
    expect(old.body).toMatchObject({ code: 'DIALOGUE_RUN_FINISHED' });
    await expect(getRun(second.run.id).expect(200)).resolves.toMatchObject({
      body: { status: 'abandoned', turnCount: 2, node: { choices: [] } },
    });

    const runs = await dataSource.query<
      { status: string; stars: number | null }[]
    >('SELECT status, stars FROM dialogue_runs');
    expect(runs.every((r) => r.stars === null)).toBe(true);
    expect(runs.map((r) => r.status).sort()).toEqual([
      'abandoned',
      'abandoned',
      'active',
    ]);
    // Los 15 + 10 de los turnos jugados ya se acreditaron; no hay bono.
    await expect(statsRow()).resolves.toMatchObject({
      total_points: 25,
      current_streak: 2,
    });
    await expect(
      dataSource.query('SELECT * FROM user_dialogues'),
    ).resolves.toEqual([]);
    expect(
      (await list()).map((d) => [d.bestStars, d.completions, d.activeRunId]),
    ).toEqual([
      [null, 0, null],
      [null, 0, third.id],
      [null, 0, null],
    ]);

    // Otra partida de otro diálogo no abandona esta.
    await startOk(COFFEE);
    await expect(getRun(third.id).expect(200)).resolves.toMatchObject({
      body: { status: 'active' },
    });
  });

  it('el primer turno del día da la racha y el bono diario, aunque valga 0', async () => {
    await dataSource.query(
      `UPDATE user_stats SET last_study_on = '2026-12-09' WHERE user_id = $1`,
      [userId],
    );
    const { results } = await play(COFFEE, [W, B]);
    expect(results[0]).toMatchObject({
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
    expect(codes(results[0].newAchievements)).toEqual(['streak-3']);
    expect(results[0].progress.newAchievements).toEqual(
      results[0].newAchievements,
    );
    // El segundo turno del día ya no da bono ni mueve la racha.
    expect(results[1].progress).toMatchObject({
      pointsAwarded: 5,
      dailyBonus: 0,
      totalPoints: 35,
      currentStreak: 3,
      streakExtended: false,
      newAchievements: [],
    });
    await expect(statsRow()).resolves.toEqual({
      total_points: 35,
      game_level: 1,
      current_streak: 3,
      longest_streak: 3,
      last_study_on: '2026-12-10',
    });
  });

  it('newAchievements: primer diálogo, 3 estrellas y todos; vacío en los demás turnos', async () => {
    const { results } = await play(COFFEE, [W, B, O, B, B]);
    for (const result of results.slice(0, -1)) {
      expect(result.newAchievements).toEqual([]);
    }
    expect(results.at(-1)!.newAchievements).toEqual([
      {
        code: 'dialogue-first',
        name: 'Rompehielos',
        description: 'Completa un diálogo.',
        icon: '💬',
      },
    ]);

    const perfect = await play(COFFEE, [B, B, B, B]);
    for (const result of perfect.results.slice(0, -1)) {
      expect(result.newAchievements).toEqual([]);
    }
    expect(perfect.results.at(-1)!.newAchievements).toEqual([
      {
        code: 'dialogue-perfect',
        name: 'Pico de oro',
        description: 'Consigue 3 estrellas en un diálogo.',
        icon: '🎭',
      },
    ]);

    // Repetir no vuelve a dar logros.
    expect((await finish(COFFEE, [B, B, B, B])).newAchievements).toEqual([]);
    expect((await finish(STANDUP, [O, O, O, W])).newAchievements).toEqual([]);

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
    expect((await items()).get('dialogues-all')).toMatchObject({
      unlockedAt: null,
      progress: { current: 2, target: 3 },
    });

    const all = await finish(DOCTOR, [O, O, O, O, O, O, O, W]);
    expect(codes(all.newAchievements)).toEqual(['dialogues-all']);
    expect(all.newAchievements[0]).toEqual({
      code: 'dialogues-all',
      name: 'Conversador',
      description: 'Completa todos los diálogos.',
      icon: '🗣️',
    });
    const after = await items();
    expect(after.get('dialogues-all')).toMatchObject({
      progress: { current: 3, target: 3 },
    });
    for (const code of ['dialogue-first', 'dialogue-perfect'] as const) {
      expect(after.get(code)).toMatchObject({ progress: null });
      expect(after.get(code)!.unlockedAt).not.toBeNull();
    }
    const rows = await dataSource.query<{ code: string }[]>(
      'SELECT code FROM user_achievements WHERE user_id = $1 ORDER BY code',
      [userId],
    );
    expect(rows.map((r) => r.code)).toEqual([
      'dialogue-first',
      'dialogue-perfect',
      'dialogues-all',
    ]);
  });

  it('el panel muestra el siguiente diálogo y el avance', async () => {
    await expect(dashboard()).resolves.toEqual({
      next: {
        slug: STANDUP,
        title: 'La reunión diaria (prueba)',
        cefrLevel: 'B1',
        isChallenge: false,
      },
      completed: 0,
      total: 3,
    });
    // Una partida abandonada o a medias no cuenta.
    await play(STANDUP, [B, B]);
    await expect(dashboard()).resolves.toMatchObject({
      next: { slug: STANDUP },
      completed: 0,
    });

    await finish(STANDUP, [B, B, B, B]);
    await expect(dashboard()).resolves.toEqual({
      next: {
        slug: DOCTOR,
        title: 'Cita con el médico (prueba)',
        cefrLevel: 'B1',
        isChallenge: false,
      },
      completed: 1,
      total: 3,
    });
    // Sin recomendados pendientes, el primero sin completar.
    await finish(DOCTOR, [B, B, B, B, B, B, B, B]);
    await expect(dashboard()).resolves.toEqual({
      next: {
        slug: COFFEE,
        title: 'Pide un café (prueba)',
        cefrLevel: 'A1',
        isChallenge: false,
      },
      completed: 2,
      total: 3,
    });
    await finish(COFFEE, [B, B, B, B]);
    await expect(dashboard()).resolves.toEqual({
      next: null,
      completed: 3,
      total: 3,
    });
  });

  it('el panel recomienda según el nivel del usuario', async () => {
    await setLevel('A1');
    await expect(dashboard()).resolves.toMatchObject({
      next: { slug: COFFEE },
    });
    await setLevel('B2');
    await expect(dashboard()).resolves.toMatchObject({
      next: { slug: COFFEE },
    });
  });

  describe('nivel del usuario (fase 7)', () => {
    it('un A1 no puede empezar un diálogo B1 (locked): 403 CONTENT_LEVEL_LOCKED', async () => {
      await setLevel('A1');
      const response = await start(STANDUP).expect(403);
      expect(response.body).toMatchObject({
        statusCode: 403,
        code: 'CONTENT_LEVEL_LOCKED',
        details: { requiredLevel: 'A2' },
      });
      // No crea ninguna partida.
      const [{ count }] = await dataSource.query<{ count: string }[]>(
        'SELECT count(*) FROM dialogue_runs WHERE user_id = $1',
        [userId],
      );
      expect(count).toBe('0');
      // Uno de su nivel sí.
      await startOk(COFFEE);
    });

    it('el detalle de uno locked responde 200 con levelState (el cliente muestra el candado)', async () => {
      await setLevel('A1');
      const detail = (
        await http().get(`/api/v1/dialogues/${STANDUP}`).expect(200)
      ).body as DialogueDetailDto;
      expect(detail).toMatchObject({
        slug: STANDUP,
        cefrLevel: 'B1',
        recommended: false,
        levelState: 'locked',
      });
    });

    it('un A2 ve los B1 como reto: se pueden empezar y el panel los sugiere con isChallenge', async () => {
      await setLevel('A2');
      expect(
        (
          (await http().get(`/api/v1/dialogues/${STANDUP}`).expect(200))
            .body as DialogueDetailDto
        ).levelState,
      ).toBe('challenge');
      // Sin recomendados (no hay A2), primero el available.
      await expect(dashboard()).resolves.toMatchObject({
        next: { slug: COFFEE, isChallenge: false },
      });
      await finish(COFFEE, [B, B, B, B]);
      await expect(dashboard()).resolves.toMatchObject({
        next: { slug: STANDUP, cefrLevel: 'B1', isChallenge: true },
      });
      await finish(STANDUP, [B, B, B, B]);
    });

    it('un A1 con todo lo suyo completado no recibe sugerencias locked', async () => {
      await setLevel('A1');
      await finish(COFFEE, [B, B, B, B]);
      await expect(dashboard()).resolves.toMatchObject({
        next: null,
        completed: 1,
        total: 3,
      });
    });

    it('una partida activa de un diálogo que quedó locked al bajar de nivel se termina', async () => {
      const { run } = await play(STANDUP, [B, B]);
      await setLevel('A1');

      // Se puede retomar y terminar; la lista la sigue ofreciendo para continuar.
      const listed = (await list()).find((d) => d.slug === STANDUP)!;
      expect(listed).toMatchObject({
        levelState: 'locked',
        activeRunId: run.id,
      });
      const resumed = (await getRun(run.id).expect(200)).body as DialogueRunDto;
      let node = resumed.node;
      let last: DialogueTurnResultDto | undefined;
      for (let turn = 0; turn < 2; turn += 1) {
        last = (await choose(run.id, choiceId(STANDUP, node, B)).expect(200))
          .body as DialogueTurnResultDto;
        node = last.node;
      }
      expect(last).toMatchObject({
        finished: true,
        summary: { firstCompletion: true, stars: 3 },
      });
      // Empezar otra vez sí está bloqueado.
      await start(STANDUP).expect(403);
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

    expect(Object.keys(paths)).toEqual(
      expect.arrayContaining([
        '/api/v1/dialogues',
        '/api/v1/dialogues/{slug}',
        '/api/v1/dialogues/{slug}/runs',
        '/api/v1/dialogue-runs/{id}',
        '/api/v1/dialogue-runs/{id}/choices',
        '/api/v1/dialogue-runs/{id}/abandon',
      ]),
    );
    expect(responses('/api/v1/dialogues/{slug}', 'get')).toEqual([
      '200',
      '400',
      '404',
    ]);
    expect(responses('/api/v1/dialogues/{slug}/runs', 'post')).toEqual([
      '201',
      '400',
      '403',
      '404',
    ]);
    expect(responses('/api/v1/dialogue-runs/{id}/choices', 'post')).toEqual([
      '200',
      '400',
      '404',
      '409',
    ]);
    expect(responses('/api/v1/dialogue-runs/{id}/abandon', 'post')).toEqual([
      '200',
      '400',
      '404',
      '409',
    ]);

    expect(schemas.DialogueSummaryDto.required?.sort()).toEqual(
      [
        'activeRunId',
        'bestStars',
        'category',
        'cefrLevel',
        'character',
        'completions',
        'levelState',
        'order',
        'recommended',
        'slug',
        'summaryEs',
        'title',
      ].sort(),
    );
    expect(schemas.DialogueSummaryDto.properties.bestStars).toMatchObject({
      type: 'integer',
      nullable: true,
    });
    expect(schemas.DialogueSummaryDto.properties.levelState).toMatchObject({
      enum: ['available', 'challenge', 'locked'],
    });
    expect(schemas.DialogueSummaryDto.properties.category).toMatchObject({
      enum: ['work', 'daily'],
    });
    expect(schemas.DialogueDetailDto.required).toContain('goalEs');
    expect(schemas.DialogueCharacterDto.required?.sort()).toEqual(
      ['avatar', 'name', 'roleEs'].sort(),
    );
    // Una opción solo tiene id y texto.
    expect(Object.keys(schemas.DialogueChoiceDto.properties).sort()).toEqual([
      'id',
      'textEn',
    ]);
    expect(schemas.DialogueChoiceDto.required?.sort()).toEqual([
      'id',
      'textEn',
    ]);
    expect(schemas.DialogueNodeDto.required?.sort()).toEqual(
      ['choices', 'end', 'nodeId', 'textEn', 'textEs'].sort(),
    );
    expect(schemas.DialogueRunDto.required?.sort()).toEqual(
      ['character', 'dialogueSlug', 'id', 'node', 'status', 'turnCount'].sort(),
    );
    expect(schemas.DialogueRunDto.properties.status).toMatchObject({
      enum: ['active', 'completed', 'abandoned'],
    });
    expect(schemas.DialogueTurnResultDto.required?.sort()).toEqual(
      [
        'bestTextEn',
        'chosenTextEn',
        'feedbackEs',
        'finished',
        'newAchievements',
        'node',
        'pointsAwarded',
        'progress',
        'quality',
        'stats',
        'summary',
      ].sort(),
    );
    expect(schemas.DialogueTurnResultDto.properties.quality).toMatchObject({
      enum: ['best', 'ok', 'wrong'],
    });
    expect(schemas.DialogueTurnResultDto.properties.summary).toMatchObject({
      nullable: true,
    });
    expect(schemas.DialogueRunSummaryDto.required?.sort()).toEqual(
      [
        'bestCount',
        'bestStars',
        'bonus',
        'firstCompletion',
        'okCount',
        'points',
        'stars',
        'turns',
        'wrongCount',
      ].sort(),
    );
    expect(schemas.SubmitDialogueChoiceDto.required).toEqual(['choiceId']);
    expect(schemas.DashboardDto.required).toContain('dialogues');
    expect(schemas.DashboardDialoguesDto.required?.sort()).toEqual(
      ['completed', 'next', 'total'].sort(),
    );
    expect(schemas.DashboardDialoguesDto.properties.next).toMatchObject({
      nullable: true,
    });
    expect(schemas.DashboardDialogueNextDto.required?.sort()).toEqual(
      ['cefrLevel', 'isChallenge', 'slug', 'title'].sort(),
    );
  });
});
