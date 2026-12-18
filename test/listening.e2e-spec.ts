import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import type { CefrLevel } from '../src/common/cefr-level.js';
import type { AchievementDto } from '../src/achievements/dto/achievement.dto.js';
import { CLOCK } from '../src/common/clock/clock.js';
import { FakeClock } from '../src/common/clock/testing/fake-clock.js';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import { levelForPoints } from '../src/gamification/level.rules.js';
import type {
  DashboardListeningDto,
  ListeningAnswerResponseDto,
  ListeningAnswerResultDto,
  ListeningCompleteResultDto,
  ListeningItemDto,
  ListeningSessionDto,
} from '../src/listening/dto/listening.dto.js';
import type { ListeningItemState } from '../src/listening/listening.types.js';
import { runSeed } from '../src/seed/run-seed.js';
import type { Random } from '../src/study/exercise.rules.js';
import { RANDOM } from '../src/study/random.js';
import { setUserLevel } from './level-helpers.js';
import { createTestApp } from './setup-e2e.js';

const CONTENT = join(import.meta.dirname, 'fixtures', 'content');
/** 2026-12-10 10:00 en Bogotá (UTC-5). */
const START = new Date('2026-12-10T15:00:00Z');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const ALMOST_NOTE = 'Casi: revisa la ortografía.';

/** Ids fijos para que el orden por id (y por lo tanto la sesión) sea predecible. */
const wordId = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/**
 * Palabras C1 de un tema propio (el fixture no tiene C1). Con el usuario en C1
 * y el azar identidad, la sesión toma w1–w10: w1–w6 son `choose` y w7–w10
 * `dictation`. Los ejemplos de w1–w8 tienen más de 8 palabras (el dictado usa
 * el término); los de w9 y w10, no.
 */
const C1_WORDS: { term: string; exampleEn: string }[] = [
  {
    term: 'negotiate',
    exampleEn:
      'We must {{negotiate}} a better price for the new office chairs.',
  },
  {
    term: 'deadline',
    exampleEn: 'The {{deadline}} for the big report is next Monday at noon.',
  },
  {
    term: 'invoice',
    exampleEn:
      'Please send the {{invoice}} to the finance team before the end.',
  },
  {
    term: 'schedule',
    exampleEn: 'Our {{schedule}} is very busy this week because of the audit.',
  },
  {
    term: 'budget',
    exampleEn:
      'The {{budget}} for the project was approved by the whole board.',
  },
  {
    term: 'colleague',
    exampleEn:
      'My {{colleague}} helped me with the slides for the long meeting.',
  },
  {
    term: 'keyboard',
    exampleEn:
      'My old {{keyboard}} stopped working in the middle of the report.',
  },
  {
    term: 'cat',
    exampleEn: 'The {{cat}} sleeps on the warm sofa every afternoon in winter.',
  },
  { term: 'laptop', exampleEn: 'I need a new {{laptop}}.' },
  { term: 'twelve', exampleEn: "It's {{twelve}} o'clock now." },
  {
    term: 'forecast',
    exampleEn:
      'The weather {{forecast}} says it will rain all day long tomorrow.',
  },
  {
    term: 'warehouse',
    exampleEn:
      'The boxes are stored in the {{warehouse}} next to the old port.',
  },
];
/** Lo que se dicta en w7–w10. */
const DICTATION_AUDIO = [
  'keyboard',
  'cat',
  'I need a new laptop.',
  "It's twelve o'clock now.",
];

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

type AchievementItem = AchievementDto & {
  progress: { current: number; target: number } | null;
  unlockedAt: string | null;
};

/** La respuesta sin `progress`: lo que queda guardado en el ítem. */
function withoutProgress({
  progress,
  ...answer
}: ListeningAnswerResponseDto): ListeningAnswerResultDto {
  expect(progress).toBeDefined();
  return answer;
}

/** Todas las claves de un JSON, a cualquier profundidad. */
function keysDeep(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap((item) => keysDeep(item));
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, item]) => [
      key,
      ...keysDeep(item),
    ]);
  }
  return [];
}

/** El id de la opción correcta (o de una incorrecta) de un `choose`. */
function optionFor(item: ListeningItemDto, correct: boolean): string {
  const option = item.options.find(
    (o) => (o.text === item.audioText) === correct,
  );
  if (!option) throw new Error(`${item.itemId} no tiene esa opción`);
  return option.id;
}

describe('Escuchar (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let userId: string;
  let topicId: string;
  const clock = new FakeClock(START);
  /** Con 0.999999, `shuffle` no cambia el orden; cada prueba puede cambiarlo. */
  let randomValue = 0.999999;
  const random: Random = () => randomValue;

  const http = () => request(app.getHttpServer());
  const create = () => http().post('/api/v1/listening/sessions');
  const createOk = async (): Promise<ListeningSessionDto> =>
    (await create().expect(201)).body as ListeningSessionDto;
  const getSession = (id: string) =>
    http().get(`/api/v1/listening/sessions/${id}`);
  const getOk = async (id: string): Promise<ListeningSessionDto> =>
    (await getSession(id).expect(200)).body as ListeningSessionDto;
  const answer = (id: string, body: Record<string, unknown>) =>
    http().post(`/api/v1/listening/sessions/${id}/answers`).send(body);
  const answerOk = async (
    id: string,
    body: Record<string, unknown>,
  ): Promise<ListeningAnswerResponseDto> =>
    (await answer(id, body).expect(200)).body as ListeningAnswerResponseDto;
  const complete = (id: string) =>
    http().post(`/api/v1/listening/sessions/${id}/complete`);
  const completeOk = async (id: string): Promise<ListeningCompleteResultDto> =>
    (await complete(id).expect(200)).body as ListeningCompleteResultDto;
  const dashboard = async (): Promise<DashboardListeningDto> =>
    (
      (await http().get('/api/v1/dashboard').expect(200)).body as {
        listening: DashboardListeningDto;
      }
    ).listening;
  const achievements = async () =>
    new Map(
      (
        (await http().get('/api/v1/achievements').expect(200)).body as {
          items: AchievementItem[];
        }
      ).items.map((item) => [item.code, item]),
    );

  const statsRow = async (): Promise<StatsRow> => {
    const [row] = await dataSource.query<StatsRow[]>(
      `SELECT total_points, game_level, current_streak, longest_streak,
         last_study_on::text AS last_study_on
       FROM user_stats WHERE user_id = $1`,
      [userId],
    );
    return row;
  };
  const setLevel = (level: CefrLevel) =>
    setUserLevel(dataSource, userId, level);
  const storedItems = async (id: string): Promise<ListeningItemState[]> => {
    const [row] = await dataSource.query<{ items: ListeningItemState[] }[]>(
      'SELECT items FROM listening_sessions WHERE id = $1',
      [id],
    );
    return row.items;
  };
  const sessionWordIds = async (id: string) =>
    (await storedItems(id)).map((item) => item.wordId);
  /** Empieza una palabra con su próximo repaso en `nextReviewOn`. */
  const startWord = (id: string, nextReviewOn: string) =>
    dataSource.query(
      `INSERT INTO user_words (user_id, word_id, box, next_review_on,
         correct_count, wrong_count, first_seen_on, last_reviewed_at)
       VALUES ($1, $2, 2, $3, 1, 0, '2026-12-01', '2026-12-05T15:00:00Z')`,
      [userId, id, nextReviewOn],
    );
  /** Una sesión completada escrita a mano (para el progreso de los logros). */
  const insertCompleted = (dictationCorrect: number, correctCount = 0) =>
    dataSource.query(
      `INSERT INTO listening_sessions (user_id, status, items, item_count,
         correct_count, dictation_correct, perfect, points, started_at,
         finished_at)
       VALUES ($1, 'completed', '[]', 10, $2, $3, false, 0, $4, $4)`,
      [userId, correctCount, dictationCorrect, START],
    );

  /**
   * Responde todos los ítems: `correct[i]` decide si el ítem `i` va bien (por
   * defecto, sí). Los dictados correctos se escriben tal cual `audioText`.
   */
  async function answerAll(
    session: ListeningSessionDto,
    correct: boolean[] = [],
  ): Promise<ListeningAnswerResponseDto[]> {
    const results: ListeningAnswerResponseDto[] = [];
    for (const [index, item] of session.items.entries()) {
      const right = correct[index] ?? true;
      const body =
        item.type === 'choose'
          ? { itemId: item.itemId, optionId: optionFor(item, right) }
          : { itemId: item.itemId, text: right ? item.audioText : 'zzz' };
      results.push(await answerOk(session.id, body));
    }
    return results;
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
    await runSeed(dataSource, { contentDir: CONTENT, defaultUserId: userId });
    [{ id: topicId }] = await dataSource.query<{ id: string }[]>(
      `INSERT INTO topics (slug, name, category)
       VALUES ('listening-c1', 'Escuchar C1', 'work') RETURNING id`,
    );
    for (const [index, word] of C1_WORDS.entries()) {
      await dataSource.query(
        `INSERT INTO words (id, term, meaning_es, example_en, example_es,
           part_of_speech, cefr_level, topic_id, source)
         VALUES ($1, $2, $3, $4, $5, 'noun', 'C1', $6, 'seed')`,
        [
          wordId(index + 1),
          word.term,
          `significado de ${word.term}`,
          word.exampleEn,
          `Ejemplo de ${word.term}.`,
          topicId,
        ],
      );
    }
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE listening_sessions, user_words, user_achievements',
    );
    await dataSource.query(`DELETE FROM users WHERE id <> $1`, [userId]);
    await setLevel('C1');
    // Ya estudió hoy (racha de 2, sin llegar a streak-3): responder no da
    // bono diario ni mueve la racha, y los puntos se ven limpios. La prueba
    // de actividad lo cambia.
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
    await dataSource.query('TRUNCATE listening_sessions, user_achievements');
    await app.close();
  });

  it('aplica la migración Listening', async () => {
    await expect(dataSource.showMigrations()).resolves.toBe(false);
    const applied = await dataSource.query<{ name: string }[]>(
      'SELECT name FROM migrations',
    );
    expect(applied.map((row) => row.name)).toContain('Listening1796990000000');
  });

  describe('crear una sesión', () => {
    it('10 ítems (6 choose y 4 dictation) del nivel, con ids opacos y sin respuestas', async () => {
      const session = await createOk();
      expect(session).toMatchObject({
        id: expect.stringMatching(UUID) as unknown,
        status: 'active',
        answeredCount: 0,
        correctCount: 0,
        total: 10,
        summary: null,
      });
      expect(session.items).toHaveLength(10);
      // Con el azar identidad: 6 choose y luego 4 dictation, w1–w10.
      expect(session.items.map((item) => item.type)).toEqual([
        ...Array<string>(6).fill('choose'),
        ...Array<string>(4).fill('dictation'),
      ]);
      await expect(sessionWordIds(session.id)).resolves.toEqual(
        Array.from({ length: 10 }, (_, i) => wordId(i + 1)),
      );

      for (const [index, item] of session.items.entries()) {
        expect(Object.keys(item).sort()).toEqual(
          ['answer', 'audioText', 'itemId', 'options', 'type'].sort(),
        );
        expect(item.itemId).toMatch(UUID);
        expect(item.answer).toBeNull();
        if (item.type === 'choose') {
          expect(item.audioText).toBe(C1_WORDS[index].term);
          expect(item.options).toHaveLength(4);
          for (const option of item.options) {
            expect(Object.keys(option).sort()).toEqual(['id', 'text']);
            expect(option.id).toMatch(UUID);
          }
          // Una sola correcta y textos distintos.
          expect(
            item.options.filter((o) => o.text === item.audioText),
          ).toHaveLength(1);
          expect(new Set(item.options.map((o) => o.text)).size).toBe(4);
        } else {
          expect(item.options).toEqual([]);
        }
      }
      // El primer choose: el correcto primero y los distractores del mismo
      // tema, en orden de id (azar identidad).
      expect(session.items[0].options.map((o) => o.text)).toEqual([
        'negotiate',
        'deadline',
        'invoice',
        'schedule',
      ]);
      // El dictado: el término si el ejemplo es largo; el ejemplo sin
      // marcadores si tiene 8 palabras o menos.
      expect(session.items.slice(6).map((item) => item.audioText)).toEqual(
        DICTATION_AUDIO,
      );

      // Ids opacos: todos distintos y ninguno es el id de una palabra.
      const ids = session.items.flatMap((item) => [
        item.itemId,
        ...item.options.map((o) => o.id),
      ]);
      expect(new Set(ids).size).toBe(10 + 6 * 4);
      const words = await dataSource.query<{ id: string }[]>(
        'SELECT id FROM words',
      );
      for (const { id } of words) expect(ids).not.toContain(id);

      // Nada más que `audioText` delata la respuesta.
      const keys = keysDeep(session);
      for (const leak of [
        'correct',
        'correctOptionId',
        'expected',
        'wordId',
        'term',
        'meaningEs',
      ]) {
        expect(keys).not.toContain(leak);
      }
      expect(JSON.stringify(session)).not.toContain('significado');

      // Lo guardado coincide con lo mostrado y marca la correcta.
      const stored = await storedItems(session.id);
      for (const [index, item] of session.items.entries()) {
        expect(stored[index]).toMatchObject({
          id: item.itemId,
          type: item.type,
          audioText: item.audioText,
          answer: null,
        });
        if (item.type === 'choose') {
          expect(stored[index].options).toEqual(
            item.options.map((o) => ({
              ...o,
              correct: o.text === item.audioText,
            })),
          );
        }
      }
      // El GET tampoco filtra nada.
      await expect(getOk(session.id)).resolves.toEqual(session);
    });

    it('baraja tipos, palabras y opciones con RANDOM', async () => {
      // Con 0, `shuffle` rota a la izquierda: [x1, …, xn, x0].
      randomValue = 0;
      const session = await createOk();
      expect(session.items.map((item) => item.type)).toEqual([
        ...Array<string>(5).fill('choose'),
        ...Array<string>(4).fill('dictation'),
        'choose',
      ]);
      // Las palabras del nivel, rotadas: w2–w11.
      await expect(sessionWordIds(session.id)).resolves.toEqual(
        Array.from({ length: 10 }, (_, i) => wordId(i + 2)),
      );
      for (const item of session.items.filter((i) => i.type === 'choose')) {
        // La correcta queda al final.
        expect(item.options[3].text).toBe(item.audioText);
        expect(item.options.slice(0, 3).map((o) => o.text)).not.toContain(
          item.audioText,
        );
      }
    });

    it('primero las palabras con repaso pendiente, luego las demás empezadas y al final las del nivel', async () => {
      const [{ id: lateId }] = await dataSource.query<{ id: string }[]>(
        `SELECT id FROM words WHERE term = 'late'`,
      );
      // Pendientes (≤ hoy): w12 y `late` (A2, de otro nivel: cuenta igual).
      await startWord(wordId(12), '2026-12-10');
      await startWord(lateId, '2026-12-01');
      // No pendiente: w11.
      await startWord(wordId(11), '2026-12-20');
      const wordsBefore = await dataSource.query<unknown[]>(
        'SELECT * FROM user_words ORDER BY word_id',
      );

      const session = await createOk();
      await expect(sessionWordIds(session.id)).resolves.toEqual([
        wordId(12),
        lateId,
        wordId(11),
        ...Array.from({ length: 7 }, (_, i) => wordId(i + 1)),
      ]);
      expect(session.items[1]).toMatchObject({
        type: 'choose',
        audioText: 'late',
      });
      // Crear no toca user_words.
      await expect(
        dataSource.query('SELECT * FROM user_words ORDER BY word_id'),
      ).resolves.toEqual(wordsBefore);
    });

    it('409 LISTENING_NOT_ENOUGH_WORDS sin 10 palabras; las empezadas pausadas no cuentan', async () => {
      const previous = await createOk();
      // A1: el seed no tiene palabras A1.
      await setLevel('A1');
      const response = await create().expect(409);
      expect(response.body).toMatchObject({
        statusCode: 409,
        code: 'LISTENING_NOT_ENOUGH_WORDS',
      });
      // La sesión anterior sigue activa y no se creó otra.
      await expect(getOk(previous.id)).resolves.toMatchObject({
        status: 'active',
      });
      const [{ count }] = await dataSource.query<{ count: number }[]>(
        'SELECT COUNT(*)::int AS count FROM listening_sessions',
      );
      expect(count).toBe(1);

      // Empezadas C1 en un A1: quedan en pausa y no cuentan (fase 7).
      for (let n = 1; n <= 10; n++) await startWord(wordId(n), '2026-12-20');
      await create().expect(409);
      // En B1, C1 sigue dos niveles por encima: en pausa.
      await setLevel('B1');
      await create().expect(409);

      // En B2, C1 es el nivel reto: las empezadas sí salen (como en el repaso).
      await setLevel('B2');
      const challenge = await createOk();
      expect((await sessionWordIds(challenge.id)).sort()).toEqual(
        Array.from({ length: 10 }, (_, i) => wordId(i + 1)),
      );

      // De vuelta en C1, las 10 empezadas salen primero.
      await setLevel('C1');
      const session = await createOk();
      expect((await sessionWordIds(session.id)).sort()).toEqual(
        Array.from({ length: 10 }, (_, i) => wordId(i + 1)),
      );
    });

    it('las C1 nuevas (nivel reto de un B2) no son candidatas', async () => {
      await setLevel('B2');
      // Sin empezadas: solo hay una B2 nueva en el seed y las C1 no cuentan.
      await create().expect(409);
    });

    it('crear otra abandona la activa; lo ganado se conserva', async () => {
      const first = await createOk();
      await answerAll({ ...first, items: first.items.slice(0, 3) });
      const second = await createOk();
      expect(second.id).not.toBe(first.id);
      expect(second.answeredCount).toBe(0);
      await expect(getOk(first.id)).resolves.toMatchObject({
        status: 'abandoned',
        answeredCount: 3,
        summary: null,
      });

      const old = await answer(first.id, {
        itemId: first.items[3].itemId,
        optionId: optionFor(first.items[3], true),
      }).expect(409);
      expect(old.body).toMatchObject({
        statusCode: 409,
        code: 'LISTENING_SESSION_FINISHED',
      });
      await expect(complete(first.id).expect(409)).resolves.toMatchObject({
        body: { code: 'LISTENING_SESSION_FINISHED' },
      });

      const rows = await dataSource.query<
        { id: string; status: string; points: number; finished_at: Date }[]
      >('SELECT id, status, points, finished_at FROM listening_sessions');
      expect(rows.find((r) => r.id === first.id)).toEqual({
        id: first.id,
        status: 'abandoned',
        points: 15,
        finished_at: START,
      });
      expect(rows.map((r) => r.status).sort()).toEqual(['abandoned', 'active']);
      // Los 3 aciertos (5 c/u) se acreditaron al responder; abandonar no quita nada.
      expect((await statsRow()).total_points).toBe(15);
    });
  });

  describe('responder', () => {
    it('choose: correcta y equivocada; los puntos se acreditan al instante', async () => {
      const session = await createOk();
      const [first, second] = session.items;
      const rightId = optionFor(first, true);
      const right = await answerOk(session.id, {
        itemId: first.itemId,
        optionId: rightId,
      });
      expect(right).toEqual({
        itemId: first.itemId,
        correct: true,
        almost: false,
        skipped: false,
        expected: 'negotiate',
        pointsAwarded: 5,
        correctOptionId: rightId,
        term: 'negotiate',
        meaningEs: 'significado de negotiate',
        optionId: rightId,
        text: null,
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
      expect((await statsRow()).total_points).toBe(5);

      const wrongId = optionFor(second, false);
      const wrong = await answerOk(session.id, {
        itemId: second.itemId,
        optionId: wrongId,
      });
      expect(wrong).toEqual({
        itemId: second.itemId,
        correct: false,
        almost: false,
        skipped: false,
        expected: 'deadline',
        pointsAwarded: 0,
        correctOptionId: optionFor(second, true),
        term: 'deadline',
        meaningEs: 'significado de deadline',
        optionId: wrongId,
        text: null,
        progress: expect.objectContaining({
          pointsAwarded: 0,
          totalPoints: 5,
        }) as unknown,
      });
      expect((await statsRow()).total_points).toBe(5);
    });

    it('dictation: exacto, almost dentro de la tolerancia, equivocado y vacío (saltado)', async () => {
      const dictation = async (
        session: ListeningSessionDto,
        index: number,
        text: string,
      ) => answerOk(session.id, { itemId: session.items[index].itemId, text });

      const first = await createOk();
      // keyboard (8 caracteres) acepta 1 error.
      await expect(dictation(first, 6, 'keybord')).resolves.toEqual({
        itemId: first.items[6].itemId,
        correct: true,
        almost: true,
        skipped: false,
        expected: 'keyboard',
        pointsAwarded: 8,
        feedbackEs: ALMOST_NOTE,
        correctOptionId: null,
        term: 'keyboard',
        meaningEs: 'significado de keyboard',
        optionId: null,
        text: 'keybord',
        progress: expect.objectContaining({
          pointsAwarded: 8,
          totalPoints: 8,
        }) as unknown,
      });
      // cat (3) no acepta errores.
      await expect(dictation(first, 7, 'cats')).resolves.toMatchObject({
        correct: false,
        almost: false,
        expected: 'cat',
        pointsAwarded: 0,
      });
      // "i need a new laptop" (19) acepta 3.
      await expect(
        dictation(first, 8, 'I ned a new labtop'),
      ).resolves.toMatchObject({
        correct: true,
        almost: true,
        expected: 'I need a new laptop.',
        pointsAwarded: 8,
        feedbackEs: ALMOST_NOTE,
      });
      // Normalizado: contracciones, apóstrofos, números y puntuación.
      const exact = await dictation(first, 9, 'it is 12 oclock NOW!');
      expect(exact).toMatchObject({
        correct: true,
        almost: false,
        expected: "It's twelve o'clock now.",
        pointsAwarded: 8,
        text: 'it is 12 oclock NOW!',
      });
      expect(exact).not.toHaveProperty('feedbackEs');

      const second = await createOk();
      // Vacío ("No lo entendí"): saltado, ni acierto ni fallo.
      const wordsBefore = await dataSource.query<unknown[]>(
        'SELECT * FROM user_words ORDER BY word_id',
      );
      const empty = await dictation(second, 6, '');
      expect(empty).toMatchObject({
        correct: false,
        almost: false,
        skipped: true,
        expected: 'keyboard',
        pointsAwarded: 0,
        text: '',
      });
      expect(empty).not.toHaveProperty('feedbackEs');
      await expect(dictation(second, 7, '  Cat. ')).resolves.toMatchObject({
        correct: true,
        almost: false,
        skipped: false,
        pointsAwarded: 8,
      });
      // Más errores que la tolerancia.
      await expect(
        dictation(second, 8, 'I need a laptop'),
      ).resolves.toMatchObject({
        correct: false,
        almost: false,
        skipped: false,
      });
      // Solo espacios también es "No lo entendí".
      await expect(dictation(second, 9, '   ')).resolves.toMatchObject({
        correct: false,
        almost: false,
        skipped: true,
        pointsAwarded: 0,
      });
      await expect(getOk(second.id)).resolves.toMatchObject({
        answeredCount: 4,
        correctCount: 1,
        skippedCount: 2,
      });
      // Los saltados no cuentan como fallos (los 6 choose sin responder sí).
      await expect(completeOk(second.id)).resolves.toMatchObject({
        summary: {
          correct: 1,
          total: 10,
          dictationCorrect: 1,
          skipped: 2,
          wrong: 7,
          points: 8,
          perfect: false,
        },
      });
      // El repaso no se toca.
      await expect(
        dataSource.query<unknown[]>(
          'SELECT * FROM user_words ORDER BY word_id',
        ),
      ).resolves.toEqual(wordsBefore);
    });

    it('409 LISTENING_ITEM_ALREADY_ANSWERED la segunda vez', async () => {
      const session = await createOk();
      const choose = session.items[0];
      const dictation = session.items[6];
      await answerOk(session.id, {
        itemId: choose.itemId,
        optionId: optionFor(choose, false),
      });
      for (const optionId of [
        optionFor(choose, false),
        optionFor(choose, true),
      ]) {
        const again = await answer(session.id, {
          itemId: choose.itemId,
          optionId,
        }).expect(409);
        expect(again.body).toMatchObject({
          statusCode: 409,
          code: 'LISTENING_ITEM_ALREADY_ANSWERED',
        });
      }
      await answerOk(session.id, { itemId: dictation.itemId, text: '' });
      await expect(
        answer(session.id, {
          itemId: dictation.itemId,
          text: 'keyboard',
        }).expect(409),
      ).resolves.toMatchObject({
        body: { code: 'LISTENING_ITEM_ALREADY_ANSWERED' },
      });
      // La primera respuesta se conserva.
      const resumed = await getOk(session.id);
      expect(resumed.answeredCount).toBe(2);
      expect(resumed.items[0].answer).toMatchObject({ correct: false });
      expect(resumed.items[6].answer).toMatchObject({
        text: '',
        correct: false,
      });
    });

    it('400 con un ítem u opción ajenos o con el campo que no corresponde', async () => {
      const session = await createOk();
      const choose = session.items[0];
      const dictation = session.items[6];
      const cases: [Record<string, unknown>, string | null][] = [
        // Ítem ajeno o inexistente.
        [{ itemId: MISSING_ID, optionId: optionFor(choose, true) }, 'itemId'],
        [
          { itemId: choose.options[0].id, optionId: choose.options[0].id },
          'itemId',
        ],
        // choose: sin opción, opción de otro ítem, opción inexistente.
        [{ itemId: choose.itemId }, 'optionId'],
        [
          {
            itemId: choose.itemId,
            optionId: optionFor(session.items[1], true),
          },
          'optionId',
        ],
        [{ itemId: choose.itemId, optionId: MISSING_ID }, 'optionId'],
        // Campo que no corresponde al tipo.
        [{ itemId: choose.itemId, text: 'negotiate' }, 'text'],
        [
          {
            itemId: choose.itemId,
            optionId: optionFor(choose, true),
            text: 'negotiate',
          },
          'text',
        ],
        [
          { itemId: dictation.itemId, optionId: optionFor(choose, true) },
          'optionId',
        ],
        [
          {
            itemId: dictation.itemId,
            text: 'keyboard',
            optionId: optionFor(choose, true),
          },
          'optionId',
        ],
        [{ itemId: dictation.itemId }, 'text'],
        // Validación del cuerpo.
        [{ itemId: dictation.itemId, text: 'a'.repeat(201) }, 'text'],
        [{ itemId: dictation.itemId, text: 42 }, 'text'],
        [{ itemId: 'not-a-uuid', text: 'keyboard' }, 'itemId'],
        [{ text: 'keyboard' }, 'itemId'],
        [{ itemId: choose.itemId, optionId: 'nope' }, 'optionId'],
        [{ itemId: dictation.itemId, text: 'keyboard', extra: true }, null],
      ];
      for (const [body, field] of cases) {
        const response = await answer(session.id, body);
        expect({ body, status: response.status }).toEqual({
          body,
          status: 400,
        });
        expect(response.body).toMatchObject({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
        });
        if (field) {
          expect(
            (response.body as { details: { field: string }[] }).details.map(
              (d) => d.field,
            ),
          ).toContain(field);
        }
      }

      // Ítems de otra sesión (la anterior, ya abandonada) tampoco valen.
      const next = await createOk();
      await answer(next.id, {
        itemId: choose.itemId,
        optionId: optionFor(choose, true),
      }).expect(400);

      // Nada quedó respondido.
      await expect(getOk(next.id)).resolves.toMatchObject({ answeredCount: 0 });
      const stored = await storedItems(session.id);
      expect(stored.every((item) => item.answer === null)).toBe(true);

      // 404 y 400 por el id de la sesión.
      const missing = await answer(MISSING_ID, {
        itemId: choose.itemId,
        optionId: optionFor(choose, true),
      }).expect(404);
      expect(missing.body).toMatchObject({
        statusCode: 404,
        code: 'LISTENING_SESSION_NOT_FOUND',
      });
      await answer('not-a-uuid', {
        itemId: choose.itemId,
        optionId: optionFor(choose, true),
      }).expect(400);
    });
  });

  describe('completar', () => {
    it('10/10: 5 por choose y 8 por dictation al responder; completar suma solo el bono de +10', async () => {
      const wordsBefore = await dataSource.query<unknown[]>(
        'SELECT * FROM user_words',
      );
      const session = await createOk();
      const results = await answerAll(session);
      expect(results.map((r) => r.pointsAwarded)).toEqual([
        5, 5, 5, 5, 5, 5, 8, 8, 8, 8,
      ]);
      expect(results.map((r) => r.progress.pointsAwarded)).toEqual([
        5, 5, 5, 5, 5, 5, 8, 8, 8, 8,
      ]);
      expect(results.at(-1)!.progress.totalPoints).toBe(62);
      expect(results.every((r) => r.correct && !r.almost)).toBe(true);
      await expect(getOk(session.id)).resolves.toMatchObject({
        status: 'active',
        answeredCount: 10,
        correctCount: 10,
        summary: null,
      });
      expect((await statsRow()).total_points).toBe(62);

      const summary = {
        correct: 10,
        total: 10,
        chooseCorrect: 6,
        chooseTotal: 6,
        dictationCorrect: 4,
        dictationTotal: 4,
        almostCount: 0,
        skipped: 0,
        wrong: 0,
        points: 62,
        perfectBonus: 10,
        pointsAwarded: 72,
        perfect: true,
      };
      const done = await completeOk(session.id);
      expect(done).toMatchObject({
        summary,
        stats: { totalPoints: 72, gameLevel: levelForPoints(72) },
        progress: {
          pointsAwarded: 10,
          dailyBonus: 0,
          totalPoints: 72,
          gameLevel: levelForPoints(72),
          currentStreak: 2,
          streakExtended: false,
        },
      });
      expect(done.newAchievements).toEqual(done.progress.newAchievements);

      await expect(statsRow()).resolves.toEqual({
        total_points: 72,
        game_level: levelForPoints(72),
        current_streak: 2,
        longest_streak: 2,
        last_study_on: '2026-12-10',
      });
      await expect(
        dataSource.query('SELECT * FROM user_words'),
      ).resolves.toEqual(wordsBefore);
      const [row] = await dataSource.query<unknown[]>(
        `SELECT status, correct_count, dictation_correct, perfect, points,
           finished_at
         FROM listening_sessions WHERE id = $1`,
        [session.id],
      );
      expect(row).toEqual({
        status: 'completed',
        correct_count: 10,
        dictation_correct: 4,
        perfect: true,
        points: 72,
        finished_at: START,
      });

      // Terminada: GET con el resumen; lo demás, 409.
      await expect(getOk(session.id)).resolves.toMatchObject({
        status: 'completed',
        answeredCount: 10,
        correctCount: 10,
        summary,
      });
      const again = await complete(session.id).expect(409);
      expect(again.body).toMatchObject({
        statusCode: 409,
        code: 'LISTENING_SESSION_FINISHED',
      });
      await expect(
        answer(session.id, {
          itemId: session.items[0].itemId,
          optionId: optionFor(session.items[0], true),
        }).expect(409),
      ).resolves.toMatchObject({
        body: { code: 'LISTENING_SESSION_FINISHED' },
      });
      expect((await statsRow()).total_points).toBe(72);
    });

    it('antes de tiempo: lo no respondido cuenta como incorrecto y no hay bono', async () => {
      const session = await createOk();
      const [c0, c1, c2] = session.items;
      await answerOk(session.id, {
        itemId: c0.itemId,
        optionId: optionFor(c0, true),
      });
      await answerOk(session.id, {
        itemId: c1.itemId,
        optionId: optionFor(c1, true),
      });
      await answerOk(session.id, {
        itemId: c2.itemId,
        optionId: optionFor(c2, false),
      });
      await answerOk(session.id, {
        itemId: session.items[6].itemId,
        text: 'keybord',
      });

      const summary = {
        correct: 3,
        total: 10,
        chooseCorrect: 2,
        chooseTotal: 6,
        dictationCorrect: 1,
        dictationTotal: 4,
        almostCount: 1,
        skipped: 0,
        wrong: 7,
        points: 18,
        perfectBonus: 0,
        pointsAwarded: 18,
        perfect: false,
      };
      await expect(completeOk(session.id)).resolves.toMatchObject({
        summary,
        stats: { totalPoints: 18, gameLevel: 1 },
        progress: { pointsAwarded: 0, totalPoints: 18 },
      });
      await expect(statsRow()).resolves.toMatchObject({
        total_points: 18,
        current_streak: 2,
        last_study_on: '2026-12-10',
      });
      const [row] = await dataSource.query<unknown[]>(
        `SELECT correct_count, dictation_correct, perfect, points
         FROM listening_sessions WHERE id = $1`,
        [session.id],
      );
      expect(row).toEqual({
        correct_count: 3,
        dictation_correct: 1,
        perfect: false,
        points: 18,
      });

      // Sin responder nada: 0 puntos.
      const empty = await createOk();
      await expect(completeOk(empty.id)).resolves.toMatchObject({
        summary: { correct: 0, points: 0, pointsAwarded: 0, perfect: false },
        stats: { totalPoints: 18 },
        progress: { pointsAwarded: 0, totalPoints: 18 },
      });

      const missing = await complete(MISSING_ID).expect(404);
      expect(missing.body).toMatchObject({
        code: 'LISTENING_SESSION_NOT_FOUND',
      });
      await complete('not-a-uuid').expect(400);
    });
  });

  it('actividad: la primera respuesta del día, aunque sea incorrecta, mueve la racha y da el bono diario una vez', async () => {
    await dataSource.query(
      `UPDATE user_stats SET last_study_on = '2026-12-09' WHERE user_id = $1`,
      [userId],
    );
    const session = await createOk();
    const [c0, c1] = session.items;
    const wrong = await answerOk(session.id, {
      itemId: c0.itemId,
      optionId: optionFor(c0, false),
    });
    expect(wrong.progress).toMatchObject({
      pointsAwarded: 0,
      dailyBonus: 30,
      totalPoints: 30,
      currentStreak: 3,
      streakExtended: true,
    });
    const right = await answerOk(session.id, {
      itemId: c1.itemId,
      optionId: optionFor(c1, true),
    });
    expect(right.progress).toMatchObject({
      pointsAwarded: 5,
      dailyBonus: 0,
      totalPoints: 35,
      currentStreak: 3,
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

  it('GET para retomar: las respuestas dadas; 404 si no existe o es de otro usuario', async () => {
    const session = await createOk();
    const choose = session.items[0];
    const result = await answerOk(session.id, {
      itemId: choose.itemId,
      optionId: optionFor(choose, false),
    });
    const almost = await answerOk(session.id, {
      itemId: session.items[8].itemId,
      text: 'i need a new labtop',
    });

    const resumed = await getOk(session.id);
    expect(resumed).toEqual({
      ...session,
      answeredCount: 2,
      correctCount: 1,
      items: session.items.map((item, index) => ({
        ...item,
        answer:
          index === 0
            ? withoutProgress(result)
            : index === 8
              ? withoutProgress(almost)
              : null,
      })),
    });
    // Los ítems sin responder siguen sin delatar la respuesta.
    const pending = resumed.items.filter((item) => item.answer === null);
    for (const leak of ['correct', 'correctOptionId', 'expected']) {
      expect(keysDeep(pending)).not.toContain(leak);
    }

    // Se sigue con los mismos ids.
    await answerOk(session.id, {
      itemId: session.items[1].itemId,
      optionId: optionFor(session.items[1], true),
    });

    const missing = await getSession(MISSING_ID).expect(404);
    expect(missing.body).toMatchObject({
      statusCode: 404,
      code: 'LISTENING_SESSION_NOT_FOUND',
    });
    await getSession('not-a-uuid').expect(400);

    // De otro usuario: 404 en todo.
    const [{ id: otherId }] = await dataSource.query<{ id: string }[]>(
      `INSERT INTO users (name, timezone, cefr_level, new_words_per_day)
       VALUES ('Otra', 'America/Bogota', 'C1', 10) RETURNING id`,
    );
    await dataSource.query(
      'UPDATE listening_sessions SET user_id = $1 WHERE id = $2',
      [otherId, session.id],
    );
    await getSession(session.id).expect(404);
    await answer(session.id, {
      itemId: session.items[2].itemId,
      optionId: optionFor(session.items[2], true),
    }).expect(404);
    await complete(session.id).expect(404);
  });

  it('newAchievements: listening-first, listening-perfect y dictation-50', async () => {
    const before = await achievements();
    for (const code of ['listening-first', 'listening-perfect'] as const) {
      expect(before.get(code)).toMatchObject({
        unlockedAt: null,
        progress: null,
      });
    }
    expect(before.get('dictation-50')).toMatchObject({
      unlockedAt: null,
      progress: { current: 0, target: 50 },
    });

    // Los logros de Escuchar salen al completar (cuentan sesiones completadas).
    const first = await createOk();
    await answerAll(first, [false]);
    const firstDone = await completeOk(first.id);
    expect(firstDone.newAchievements).toEqual([
      expect.objectContaining({
        code: 'listening-first',
        name: 'Buen oído',
        icon: '👂',
      }),
    ]);
    expect(firstDone.newAchievements[0].description).toEqual(
      expect.any(String),
    );
    expect(Object.keys(firstDone.newAchievements[0]).sort()).toEqual([
      'code',
      'description',
      'icon',
      'name',
    ]);

    const perfect = await createOk();
    await answerAll(perfect);
    const perfectDone = await completeOk(perfect.id);
    expect(perfectDone.summary.perfect).toBe(true);
    expect(perfectDone.newAchievements).toEqual([
      expect.objectContaining({
        code: 'listening-perfect',
        name: 'Oído fino',
        icon: '🎧',
      }),
    ]);

    // 4 + 4 dictados; con 41 más escritos a mano quedan 49.
    await insertCompleted(41);
    expect((await achievements()).get('dictation-50')).toMatchObject({
      unlockedAt: null,
      progress: { current: 49, target: 50 },
    });
    // Los dictados cuentan al completar la sesión (3 más), no al responder.
    const none = await createOk();
    await answerAll(none, [true, true, true, true, true, true, false]);
    expect((await achievements()).get('dictation-50')).toMatchObject({
      progress: { current: 49 },
    });
    const fifty = await completeOk(none.id);
    expect(fifty.summary.dictationCorrect).toBe(3);
    expect(fifty.newAchievements).toEqual([
      expect.objectContaining({
        code: 'dictation-50',
        name: 'Taquígrafo',
        icon: '✍️',
      }),
    ]);

    // Nada más se repite.
    const again = await createOk();
    await answerAll(again);
    await expect(completeOk(again.id)).resolves.toMatchObject({
      newAchievements: [],
    });

    const after = await achievements();
    for (const code of [
      'listening-first',
      'listening-perfect',
      'dictation-50',
    ] as const) {
      expect(after.get(code)!.unlockedAt).not.toBeNull();
    }
    expect(after.get('dictation-50')!.progress).toMatchObject({ target: 50 });
  });

  it('el panel muestra sesiones completadas y el mejor resultado', async () => {
    await expect(dashboard()).resolves.toEqual({
      sessionsCompleted: 0,
      bestScore: null,
      activeSessionId: null,
    });
    // Ni activas ni abandonadas cuentan; la activa sale para "Continuar".
    const abandoned = await createOk();
    await answerAll(abandoned);
    const active = await createOk();
    await expect(dashboard()).resolves.toEqual({
      sessionsCompleted: 0,
      bestScore: null,
      activeSessionId: active.id,
    });

    await answerAll({ ...active, items: active.items.slice(0, 3) });
    await completeOk(active.id);
    await expect(dashboard()).resolves.toEqual({
      sessionsCompleted: 1,
      bestScore: 3,
      activeSessionId: null,
    });

    const perfect = await createOk();
    await answerAll(perfect);
    await completeOk(perfect.id);
    const empty = await createOk();
    await completeOk(empty.id);
    await expect(dashboard()).resolves.toEqual({
      sessionsCompleted: 3,
      bestScore: 10,
      activeSessionId: null,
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
    const base = '/api/v1/listening/sessions';

    expect(responses(base, 'post')).toEqual(['201', '409']);
    expect(responses(`${base}/{id}`, 'get')).toEqual(['200', '400', '404']);
    expect(responses(`${base}/{id}/answers`, 'post')).toEqual([
      '200',
      '400',
      '404',
      '409',
    ]);
    expect(responses(`${base}/{id}/complete`, 'post')).toEqual(
      expect.arrayContaining(['200', '404', '409']),
    );

    expect(required('ListeningSessionDto')).toEqual(
      [
        'answeredCount',
        'correctCount',
        'id',
        'skippedCount',
        'items',
        'status',
        'summary',
        'total',
      ].sort(),
    );
    expect(schemas.ListeningSessionDto.properties.status).toMatchObject({
      enum: ['active', 'completed', 'abandoned'],
    });
    expect(schemas.ListeningSessionDto.properties.summary).toMatchObject({
      nullable: true,
    });
    expect(required('ListeningItemDto')).toEqual(
      ['answer', 'audioText', 'itemId', 'options', 'type'].sort(),
    );
    expect(schemas.ListeningItemDto.properties.type).toMatchObject({
      enum: ['choose', 'dictation'],
    });
    expect(schemas.ListeningItemDto.properties.answer).toMatchObject({
      nullable: true,
    });
    expect(required('ListeningOptionDto')).toEqual(['id', 'text']);
    expect(Object.keys(schemas.ListeningOptionDto.properties).sort()).toEqual([
      'id',
      'text',
    ]);
    expect(required('ListeningAnswerResultDto')).toEqual(
      [
        'almost',
        'correct',
        'correctOptionId',
        'expected',
        'itemId',
        'meaningEs',
        'optionId',
        'pointsAwarded',
        'skipped',
        'term',
        'text',
      ].sort(),
    );
    expect(schemas.ListeningAnswerResultDto.properties).toHaveProperty(
      'feedbackEs',
    );
    expect(required('ListeningAnswerResponseDto')).toEqual(
      [...required('ListeningAnswerResultDto')!, 'progress'].sort(),
    );
    expect(
      (
        paths[`${base}/{id}/answers`].post.responses['200'] as {
          content: Record<string, { schema: { $ref: string } }>;
        }
      ).content['application/json'].schema.$ref,
    ).toBe('#/components/schemas/ListeningAnswerResponseDto');
    expect(required('ListeningSummaryDto')).toEqual(
      [
        'almostCount',
        'chooseCorrect',
        'chooseTotal',
        'correct',
        'dictationCorrect',
        'dictationTotal',
        'perfect',
        'perfectBonus',
        'points',
        'pointsAwarded',
        'skipped',
        'total',
        'wrong',
      ].sort(),
    );
    expect(required('ListeningCompleteResultDto')).toEqual(
      ['newAchievements', 'progress', 'stats', 'summary'].sort(),
    );
    expect(required('SubmitListeningAnswerDto')).toEqual(['itemId']);
    expect(schemas.SubmitListeningAnswerDto.properties.text).toMatchObject({
      maxLength: 200,
    });
    expect(schemas.DashboardDto.required).toContain('listening');
    expect(required('DashboardListeningDto')).toEqual([
      'activeSessionId',
      'bestScore',
      'sessionsCompleted',
    ]);
    expect(schemas.DashboardListeningDto.properties.bestScore).toMatchObject({
      nullable: true,
    });
    expect(
      schemas.DashboardListeningDto.properties.activeSessionId,
    ).toMatchObject({ nullable: true, format: 'uuid' });
  });
});
