import { readdirSync, readFileSync } from 'node:fs';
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
import { normalizeText } from '../src/common/speech/score.js';
import { stripMarkers } from '../src/content/example-text.js';
import { runSeed } from '../src/seed/run-seed.js';
import type { Random } from '../src/study/exercise.rules.js';
import type {
  PronunciationAttemptResultDto,
  PronunciationCompleteResultDto,
  PronunciationItemDto,
  PronunciationSessionDto,
} from '../src/pronunciation/dto/pronunciation.dto.js';
import { RANDOM } from '../src/study/random.js';
import { setUserLevel } from './level-helpers.js';
import { createTestApp } from './setup-e2e.js';

const CONTENT = join(import.meta.dirname, 'fixtures', 'content');
const DIALOGUES = join(import.meta.dirname, 'fixtures', 'dialogues');
/** 2026-12-10 10:00 en Bogotá (UTC-5). */
const START = new Date('2026-12-10T15:00:00Z');
/** Con este azar, `shuffle` no cambia el orden. */
const IDENTITY: Random = () => 0.999999;
const MISSING = '00000000-0000-4000-8000-000000000000';

type SessionDto = PronunciationSessionDto;
type ItemDto = PronunciationItemDto;
type AttemptResultDto = PronunciationAttemptResultDto;
type CompleteDto = PronunciationCompleteResultDto;

/**
 * Contenido C1 controlado: 5 palabras y exactamente 3 ejemplos de 3 a 8
 * palabras (con contracciones, números y puntuación). Los otros dos ejemplos
 * son largos y no sirven como frase. Con el usuario en C1, la sesión sale
 * entera de aquí.
 */
const C1_WORDS = [
  {
    term: 'colleague',
    meaningEs: 'colega',
    exampleEn: "I'm sure we {{can't}} stay.",
    exampleEs: 'Seguro que no podemos quedarnos.',
  },
  {
    term: 'schedule',
    meaningEs: 'horario',
    exampleEn: 'I have 3 cats and 2 {{dogs}}.',
    exampleEs: 'Tengo 3 gatos y 2 perros.',
  },
  {
    term: 'brief',
    meaningEs: 'breve',
    exampleEn: "Well — that's {{great}}, isn't it?",
    exampleEs: 'Bueno, eso es genial, ¿no?',
  },
  {
    term: 'rough',
    meaningEs: 'difícil',
    exampleEn:
      'It was a {{rough}} week for everybody on the team, but we finished.',
    exampleEs: 'Fue una semana difícil para todos, pero terminamos.',
  },
  {
    term: 'eager',
    meaningEs: 'ansioso',
    exampleEn:
      'She was {{eager}} to start the new project with all of her friends.',
    exampleEs: 'Estaba ansiosa por empezar el proyecto nuevo.',
  },
];
const CONTRACTION = "I'm sure we can't stay.";
const NUMBERS = 'I have 3 cats and 2 dogs.';
const PUNCTUATION = "Well — that's great, isn't it?";

interface DialogueFixture {
  cefrLevel: string;
  nodes: Record<string, { choices?: { textEn: string; quality: string }[] }>;
}

/** Líneas `best` de los diálogos de un nivel, desde los fixtures. */
function bestDialogueLines(level: string): string[] {
  return readdirSync(DIALOGUES)
    .map(
      (file) =>
        JSON.parse(
          readFileSync(join(DIALOGUES, file), 'utf8'),
        ) as DialogueFixture,
    )
    .filter((dialogue) => dialogue.cefrLevel === level)
    .flatMap((dialogue) =>
      Object.values(dialogue.nodes).flatMap((node) =>
        (node.choices ?? [])
          .filter((choice) => choice.quality === 'best')
          .map((choice) => choice.textEn),
      ),
    );
}

interface StatsRow {
  total_points: number;
  current_streak: number;
  longest_streak: number;
  last_study_on: string | null;
}

describe('Pronunciar (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let userId: string;
  const clock = new FakeClock(START);

  const http = () => request(app.getHttpServer());
  const base = '/api/v1/pronunciation/sessions';
  const create = () => http().post(base);
  const createSession = async (): Promise<SessionDto> =>
    (await create().expect(201)).body as SessionDto;
  const getSession = (id: string) => http().get(`${base}/${id}`);
  const attempt = (id: string, body: object) =>
    http().post(`${base}/${id}/attempts`).send(body);
  const say = async (
    session: SessionDto,
    item: ItemDto,
    alternatives: unknown[],
  ): Promise<AttemptResultDto> =>
    (
      await attempt(session.id, { itemId: item.itemId, alternatives }).expect(
        200,
      )
    ).body as AttemptResultDto;
  const skip = (id: string, itemId: string) =>
    http().post(`${base}/${id}/items/${itemId}/skip`);
  const complete = (id: string) => http().post(`${base}/${id}/complete`);
  const completeOk = async (id: string): Promise<CompleteDto> =>
    (await complete(id).expect(200)).body as CompleteDto;
  const byText = (session: SessionDto, text: string): ItemDto => {
    const item = session.items.find((i) => i.textEn === text);
    if (!item) throw new Error(`No hay ítem "${text}"`);
    return item;
  };
  const setLevel = (level: CefrLevel) =>
    setUserLevel(dataSource, userId, level);

  /** Una sesión con todos los ítems excelentes: 40 puntos ganados. */
  async function excellentSession(): Promise<CompleteDto> {
    const session = await createSession();
    for (const item of session.items) {
      await say(session, item, [item.textEn]);
    }
    return completeOk(session.id);
  }

  const statsRow = async (): Promise<StatsRow> => {
    const [row] = await dataSource.query<StatsRow[]>(
      `SELECT total_points, current_streak, longest_streak,
         last_study_on::text AS last_study_on
       FROM user_stats WHERE user_id = $1`,
      [userId],
    );
    return row;
  };
  const userWordsSnapshot = () =>
    dataSource.query<unknown[]>(
      `SELECT word_id, box, next_review_on::text, correct_count, wrong_count,
         last_reviewed_at, updated_at
       FROM user_words WHERE user_id = $1 ORDER BY word_id`,
      [userId],
    );
  /** Sesiones completadas en el pasado, para acercarse a un umbral. */
  const seedCompletedSessions = async (count: number, excellent = 0) => {
    for (let i = 0; i < count; i++) {
      await dataSource.query(
        `INSERT INTO pronunciation_sessions (user_id, status, items,
           excellent_count, points_earned, points_awarded, completed_on,
           started_at, finished_at)
         VALUES ($1, 'completed', '[]', $2, 0, 0, '2026-12-01',
           '2026-12-01T15:00:00Z', '2026-12-01T15:10:00Z')`,
        [userId, i === 0 ? excellent : 0],
      );
    }
  };

  async function seedContent(): Promise<void> {
    await dataSource.query('TRUNCATE words, topics CASCADE');
    await dataSource.query('TRUNCATE dialogues CASCADE');
    await runSeed(dataSource, {
      contentDir: CONTENT,
      dialoguesDir: DIALOGUES,
      defaultUserId: userId,
    });
    const [{ id: topicId }] = await dataSource.query<{ id: string }[]>(
      `INSERT INTO topics (slug, name, category)
       VALUES ('pron-c1', 'Pronunciar C1', 'general') RETURNING id`,
    );
    for (const word of C1_WORDS) {
      await dataSource.query(
        `INSERT INTO words (term, meaning_es, example_en, example_es,
           part_of_speech, cefr_level, topic_id, source)
         VALUES ($1, $2, $3, $4, 'noun', 'C1', $5, 'seed')`,
        [word.term, word.meaningEs, word.exampleEn, word.exampleEs, topicId],
      );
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
    await seedContent();
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE pronunciation_sessions, user_achievements, user_words',
    );
    await dataSource.query(`DELETE FROM users WHERE id <> $1`, [userId]);
    await setLevel('C1');
    await dataSource.query(
      `UPDATE user_stats SET total_points = 0, game_level = 1,
         current_streak = 2, longest_streak = 2, last_study_on = '2026-12-10'
       WHERE user_id = $1`,
      [userId],
    );
    // Ya estudió hoy: los intentos no dan bono diario ni mueven la racha,
    // salvo en la prueba de actividad y al pasar de día.
    clock.set(START);
  });

  afterAll(async () => {
    await app.close();
  });

  it('aplica la migración Pronunciation', async () => {
    await expect(dataSource.showMigrations()).resolves.toBe(false);
    const applied = await dataSource.query<{ name: string }[]>(
      'SELECT name FROM migrations',
    );
    expect(applied.map((row) => row.name)).toContain(
      'Pronunciation1797000000000',
    );
  });

  describe('crear', () => {
    it('8 ítems del nivel del usuario: 5 palabras y luego 3 frases', async () => {
      const session = await createSession();

      expect(Object.keys(session).sort()).toEqual(['id', 'items', 'status']);
      expect(session.status).toBe('active');
      expect(session.items.map((i) => i.kind)).toEqual([
        ...Array<string>(5).fill('word'),
        ...Array<string>(3).fill('phrase'),
      ]);
      expect(
        session.items
          .slice(0, 5)
          .map((i) => [i.textEn, i.textEs])
          .sort(),
      ).toEqual(C1_WORDS.map((w) => [w.term, w.meaningEs]).sort());
      expect(
        session.items
          .slice(5)
          .map((i) => i.textEn)
          .sort(),
      ).toEqual([CONTRACTION, NUMBERS, PUNCTUATION].sort());
      expect(byText(session, NUMBERS).textEs).toBe('Tengo 3 gatos y 2 perros.');
      for (const item of session.items) {
        expect(item).toEqual({
          itemId: expect.any(String) as unknown,
          kind: item.kind,
          textEn: item.textEn,
          textEs: item.textEs,
          attemptsLeft: 3,
          bestScore: null,
          bestQuality: null,
          bestWords: null,
          skipped: false,
        });
      }
      expect(new Set(session.items.map((i) => i.itemId)).size).toBe(8);
      // La respuesta no expone de dónde sale cada ítem.
      expect(JSON.stringify(session)).not.toContain('{{');
      expect(JSON.stringify(session)).not.toContain('wordId');
    });

    it('completa con el nivel inferior si falta contenido; frases de 3 a 8 palabras de ejemplos y diálogos', async () => {
      await setLevel('B1');
      const session = await createSession();
      expect(session.items).toHaveLength(8);

      const words = session.items.filter((i) => i.kind === 'word');
      expect(words).toHaveLength(5);
      const terms = words.map((i) => i.textEn);
      // Los 4 términos B1 del fixture y uno A2 (el inferior), nunca B2 ni C1.
      expect(terms).toEqual(
        expect.arrayContaining(['postpone', 'agenda', 'book', 'delay']),
      );
      expect(['late', 'luggage']).toContain(
        terms.find((t) => !['postpone', 'agenda', 'book', 'delay'].includes(t)),
      );

      const examples = new Map<string, string>([
        [
          'We had to postpone the meeting until Friday.',
          'Tuvimos que posponer la reunión hasta el viernes.',
        ],
        [
          'Please send the agenda before the call.',
          'Por favor envía el orden del día antes de la llamada.',
        ],
        [
          'I need to book a hotel room.',
          'Necesito reservar una habitación de hotel.',
        ],
        ['There is a two-hour delay.', 'Hay un retraso de dos horas.'],
      ]);
      const dialogueLines = new Set(bestDialogueLines('B1'));
      const phrases = session.items.filter((i) => i.kind === 'phrase');
      expect(phrases).toHaveLength(3);
      for (const phrase of phrases) {
        const tokens = normalizeText(phrase.textEn).length;
        expect(tokens).toBeGreaterThanOrEqual(3);
        expect(tokens).toBeLessThanOrEqual(8);
        if (examples.has(phrase.textEn)) {
          expect(phrase.textEs).toBe(examples.get(phrase.textEn));
        } else {
          expect(dialogueLines).toContain(phrase.textEn);
          expect(phrase.textEs).toBeNull();
        }
      }
      expect(
        new Set(session.items.map((i) => normalizeText(i.textEn).join(' ')))
          .size,
      ).toBe(8);
      // Sanidad del fixture: los ejemplos B1 son los del contenido.
      const rows = await dataSource.query<{ example_en: string }[]>(
        `SELECT example_en FROM words WHERE cefr_level = 'B1'`,
      );
      expect(rows.map((r) => stripMarkers(r.example_en)).sort()).toEqual(
        [...examples.keys()].sort(),
      );
    });

    it('nunca usa contenido de niveles superiores: un A1 solo practica las frases del diálogo A1', async () => {
      await setLevel('A1');
      const session = await createSession();

      // No hay palabras A1 en el fixture y las B1/B2/C1 no están disponibles.
      expect(session.items.map((i) => i.kind)).toEqual([
        'phrase',
        'phrase',
        'phrase',
      ]);
      const a1Lines = new Set(bestDialogueLines('A1'));
      for (const item of session.items) {
        expect(a1Lines).toContain(item.textEn);
        expect(item.textEs).toBeNull();
      }
    });

    it('409 PRONUNCIATION_NO_CONTENT si solo hay contenido de niveles superiores', async () => {
      await setLevel('A1');
      await dataSource.query(`DELETE FROM dialogues WHERE cefr_level = 'A1'`);
      try {
        const response = await create().expect(409);
        expect(response.body).toMatchObject({
          code: 'PRONUNCIATION_NO_CONTENT',
        });
        const [{ count }] = await dataSource.query<{ count: number }[]>(
          'SELECT COUNT(*)::int AS count FROM pronunciation_sessions',
        );
        expect(count).toBe(0);
      } finally {
        await seedContent();
      }
    });

    it('crear una nueva abandona la activa; lo ganado se conserva', async () => {
      const first = await createSession();
      await say(first, first.items[0], [first.items[0].textEn]);
      const second = await createSession();
      expect(second.id).not.toBe(first.id);

      const old = (await getSession(first.id).expect(200)).body as SessionDto;
      expect(old.status).toBe('abandoned');
      const [{ count }] = await dataSource.query<{ count: number }[]>(
        `SELECT COUNT(*)::int AS count FROM pronunciation_sessions
         WHERE status = 'active'`,
      );
      expect(count).toBe(1);
      // El excellent del primer ítem se acreditó al intentarlo.
      expect((await statsRow()).total_points).toBe(5);

      for (const response of [
        await attempt(first.id, {
          itemId: first.items[1].itemId,
          alternatives: ['x'],
        }).expect(409),
        await skip(first.id, first.items[1].itemId).expect(409),
        await complete(first.id).expect(409),
      ]) {
        expect(response.body).toMatchObject({
          statusCode: 409,
          code: 'PRONUNCIATION_SESSION_FINISHED',
        });
      }
    });
  });

  describe('intentos', () => {
    let session: SessionDto;
    beforeEach(async () => {
      session = await createSession();
    });

    it('excellent con contracciones, números y puntuación', async () => {
      const contraction = await say(session, byText(session, CONTRACTION), [
        'i am sure we cannot stay',
      ]);
      expect(contraction).toEqual({
        itemId: byText(session, CONTRACTION).itemId,
        score: 1,
        quality: 'excellent',
        words: [
          { word: "I'm", matched: true },
          { word: 'sure', matched: true },
          { word: 'we', matched: true },
          { word: "can't", matched: true },
          { word: 'stay.', matched: true },
        ],
        transcript: 'i am sure we cannot stay',
        attemptsLeft: 2,
        bestScore: 1,
        bestQuality: 'excellent',
        pointsAwarded: 5,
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

      const numbers = await say(session, byText(session, NUMBERS), [
        'I have three cats and two dogs',
      ]);
      expect(numbers).toMatchObject({ score: 1, quality: 'excellent' });

      // "—" es solo puntuación: no aparece en las palabras.
      const punctuation = await say(session, byText(session, PUNCTUATION), [
        'well that is great is not it',
      ]);
      expect(punctuation).toMatchObject({ score: 1, quality: 'excellent' });
      expect(punctuation.words.map((w) => w.word)).toEqual([
        'Well',
        "that's",
        'great,',
        "isn't",
        'it?',
      ]);

      const word = await say(session, byText(session, 'colleague'), [
        'Colleague!',
      ]);
      expect(word).toMatchObject({
        score: 1,
        quality: 'excellent',
        words: [{ word: 'colleague', matched: true }],
      });
    });

    it('good y retry, con las palabras que faltaron', async () => {
      const good = await say(session, byText(session, CONTRACTION), [
        'I am sure we can stay',
      ]);
      expect(good).toMatchObject({
        score: 0.86,
        quality: 'good',
        pointsAwarded: 2,
        words: [
          { word: "I'm", matched: true },
          { word: 'sure', matched: true },
          { word: 'we', matched: true },
          { word: "can't", matched: false },
          { word: 'stay.', matched: true },
        ],
      });

      const numbers = await say(session, byText(session, NUMBERS), [
        'I have three cats and',
      ]);
      expect(numbers).toMatchObject({
        score: 0.71,
        quality: 'good',
        words: [
          { word: 'I', matched: true },
          { word: 'have', matched: true },
          { word: '3', matched: true },
          { word: 'cats', matched: true },
          { word: 'and', matched: true },
          { word: '2', matched: false },
          { word: 'dogs.', matched: false },
        ],
      });

      const retry = await say(session, byText(session, PUNCTUATION), ['great']);
      expect(retry).toMatchObject({
        score: 0.14,
        quality: 'retry',
        bestQuality: 'retry',
        attemptsLeft: 2,
        pointsAwarded: 0,
        progress: { pointsAwarded: 0 },
      });
      const wrongWord = await say(session, byText(session, 'schedule'), [
        'shed you',
      ]);
      expect(wrongWord).toMatchObject({
        score: 0,
        quality: 'retry',
        words: [{ word: 'schedule', matched: false }],
      });
    });

    it('toma la mejor de hasta 5 alternativas; en empate, la primera', async () => {
      const item = byText(session, NUMBERS);
      const best = await say(session, item, [
        'dogs',
        'I have three cats',
        'I have three cats and two dogs',
        'cats and dogs',
        'I have 3',
      ]);
      expect(best).toMatchObject({
        score: 1,
        transcript: 'I have three cats and two dogs',
      });

      const tie = await say(session, byText(session, CONTRACTION), [
        "I'm sure we can't stay",
        'i am sure we can not stay',
      ]);
      expect(tie).toMatchObject({
        score: 1,
        transcript: "I'm sure we can't stay",
      });
    });

    it('3 intentos por ítem: cuenta el mejor y el cuarto da 409; solo se acredita lo que sube la calidad', async () => {
      const item = byText(session, NUMBERS);
      const first = await say(session, item, ['I have three cats and']);
      expect(first).toMatchObject({
        attemptsLeft: 2,
        bestScore: 0.71,
        bestQuality: 'good',
        pointsAwarded: 2,
        progress: { pointsAwarded: 2, totalPoints: 2 },
      });
      const second = await say(session, item, [
        'I have three cats and two dogs',
      ]);
      // De good a excellent: solo la diferencia (5 − 2).
      expect(second).toMatchObject({
        attemptsLeft: 1,
        bestScore: 1,
        bestQuality: 'excellent',
        pointsAwarded: 3,
        progress: { pointsAwarded: 3, totalPoints: 5 },
      });
      const third = await say(session, item, ['dogs']);
      expect(third).toMatchObject({
        score: 0.14,
        quality: 'retry',
        attemptsLeft: 0,
        bestScore: 1,
        bestQuality: 'excellent',
        pointsAwarded: 0,
        progress: { pointsAwarded: 0, totalPoints: 5 },
      });
      expect((await statsRow()).total_points).toBe(5);

      const fourth = await attempt(session.id, {
        itemId: item.itemId,
        alternatives: ['I have three cats and two dogs'],
      }).expect(409);
      expect(fourth.body).toMatchObject({
        statusCode: 409,
        code: 'PRONUNCIATION_NO_ATTEMPTS_LEFT',
      });

      // Retomar muestra el mejor intento, no el último.
      const resumed = (await getSession(session.id).expect(200))
        .body as SessionDto;
      expect(resumed.items.find((i) => i.itemId === item.itemId)).toEqual({
        ...item,
        attemptsLeft: 0,
        bestScore: 1,
        bestQuality: 'excellent',
        bestWords: [
          { word: 'I', matched: true },
          { word: 'have', matched: true },
          { word: '3', matched: true },
          { word: 'cats', matched: true },
          { word: 'and', matched: true },
          { word: '2', matched: true },
          { word: 'dogs.', matched: true },
        ],
        skipped: false,
      });
    });

    it('400 VALIDATION_ERROR con alternativas inválidas o un ítem ajeno, sin gastar intentos', async () => {
      const item = session.items[0];
      const invalid: object[] = [
        { itemId: item.itemId },
        { itemId: item.itemId, alternatives: [] },
        { itemId: item.itemId, alternatives: 'colleague' },
        { itemId: item.itemId, alternatives: [''] },
        { itemId: item.itemId, alternatives: ['   ', ''] },
        { itemId: item.itemId, alternatives: ['', item.textEn] },
        { itemId: item.itemId, alternatives: [item.textEn, '  '] },
        { itemId: item.itemId, alternatives: [1] },
        { itemId: item.itemId, alternatives: ['a'.repeat(201)] },
        { itemId: item.itemId, alternatives: ['a', 'b', 'c', 'd', 'e', 'f'] },
        { itemId: 'no-es-uuid', alternatives: ['a'] },
        { itemId: MISSING, alternatives: ['a'] },
        { alternatives: ['a'] },
      ];
      for (const body of invalid) {
        const response = await attempt(session.id, body);
        expect([body, response.status]).toEqual([body, 400]);
        expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      }
      // Los límites sí se aceptan: 5 alternativas de 200 caracteres.
      await say(session, item, [
        'a'.repeat(200),
        'b'.repeat(200),
        'c',
        'd',
        item.textEn,
      ]);
      const current = (await getSession(session.id).expect(200))
        .body as SessionDto;
      expect(current.items.map((i) => i.attemptsLeft)).toEqual([
        2, 3, 3, 3, 3, 3, 3, 3,
      ]);
    });
  });

  describe('saltar', () => {
    it('conserva el mejor intento, es idempotente y después da 409', async () => {
      const session = await createSession();
      const item = byText(session, CONTRACTION);
      await say(session, item, ['I am sure we can stay']);

      const skipped = (await skip(session.id, item.itemId).expect(200))
        .body as ItemDto;
      expect(skipped).toMatchObject({
        itemId: item.itemId,
        attemptsLeft: 0,
        bestScore: 0.86,
        bestQuality: 'good',
        skipped: true,
      });
      expect(skipped.bestWords).toHaveLength(5);
      await expect(
        skip(session.id, item.itemId)
          .expect(200)
          .then((r) => r.body as ItemDto),
      ).resolves.toEqual(skipped);

      const response = await attempt(session.id, {
        itemId: item.itemId,
        alternatives: [CONTRACTION],
      }).expect(409);
      expect(response.body).toMatchObject({
        code: 'PRONUNCIATION_NO_ATTEMPTS_LEFT',
      });

      // Saltar sin intentos: queda sin calidad.
      const fresh = (
        await skip(session.id, session.items[0].itemId).expect(200)
      ).body as ItemDto;
      expect(fresh).toMatchObject({
        attemptsLeft: 0,
        bestScore: null,
        bestQuality: null,
        skipped: true,
      });

      const done = await completeOk(session.id);
      expect(done.summary).toMatchObject({
        good: 1,
        excellent: 0,
        skipped: 7,
        pointsEarned: 2,
      });
    });

    it('400 con un ítem ajeno y 404 con una sesión inexistente', async () => {
      const session = await createSession();
      const response = await skip(session.id, MISSING).expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      await skip(session.id, 'no-es-uuid').expect(400);
      const missing = await skip(MISSING, session.items[0].itemId).expect(404);
      expect(missing.body).toMatchObject({
        code: 'PRONUNCIATION_SESSION_NOT_FOUND',
      });
    });
  });

  describe('completar', () => {
    it('excellent 5 y good 2 al intentar; completar no suma más; resumen, retomar y 409 después; no toca user_words', async () => {
      const [{ id: wordId }] = await dataSource.query<{ id: string }[]>(
        `SELECT id FROM words WHERE term = 'postpone'`,
      );
      await dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on,
           correct_count, wrong_count, first_seen_on, last_reviewed_at)
         VALUES ($1, $2, 2, '2026-12-10', 1, 0, '2026-12-01',
           '2026-12-05T15:00:00Z')`,
        [userId, wordId],
      );
      const before = await userWordsSnapshot();
      const session = await createSession();

      await say(session, byText(session, 'colleague'), ['colleague']);
      await say(session, byText(session, 'schedule'), ['shed you']);
      await skip(session.id, byText(session, 'brief').itemId).expect(200);
      // `rough` queda sin intentos.
      await say(session, byText(session, 'eager'), ['Eager.']);
      await say(session, byText(session, CONTRACTION), [
        'I am sure we cannot stay',
      ]);
      await say(session, byText(session, NUMBERS), ['I have three cats and']);
      await say(session, byText(session, PUNCTUATION), [
        "well that's great isn't it",
      ]);
      // Ya acreditados al intentar.
      expect((await statsRow()).total_points).toBe(22);

      clock.set(new Date('2026-12-10T15:20:00Z'));
      const done = await completeOk(session.id);
      expect(done).toEqual({
        summary: {
          excellent: 4,
          good: 1,
          retry: 1,
          // Sin intentos: el saltado y el que no se intentó.
          skipped: 2,
          pointsEarned: 22,
          pointsAwarded: 22,
          capReached: false,
          dailyPointsCap: 100,
        },
        stats: { totalPoints: 22, gameLevel: 1 },
        newAchievements: [
          expect.objectContaining({ code: 'pronunciation-first' }) as unknown,
        ],
        progress: {
          pointsAwarded: 0,
          dailyBonus: 0,
          totalPoints: 22,
          gameLevel: 1,
          currentStreak: 2,
          streakExtended: false,
          newAchievements: [
            expect.objectContaining({ code: 'pronunciation-first' }) as unknown,
          ],
        },
      });
      await expect(statsRow()).resolves.toEqual({
        total_points: 22,
        current_streak: 2,
        longest_streak: 2,
        last_study_on: '2026-12-10',
      });
      await expect(userWordsSnapshot()).resolves.toEqual(before);

      // Retomar una sesión completada muestra su estado final.
      const resumed = (await getSession(session.id).expect(200))
        .body as SessionDto;
      expect(resumed.status).toBe('completed');
      expect(byText(resumed, 'brief')).toMatchObject({
        skipped: true,
        attemptsLeft: 0,
      });
      expect(byText(resumed, 'rough')).toMatchObject({
        skipped: false,
        attemptsLeft: 3,
        bestQuality: null,
      });
      expect(byText(resumed, NUMBERS)).toMatchObject({ bestQuality: 'good' });

      for (const response of [
        await complete(session.id).expect(409),
        await attempt(session.id, {
          itemId: byText(session, 'rough').itemId,
          alternatives: ['rough'],
        }).expect(409),
        await skip(session.id, byText(session, 'rough').itemId).expect(409),
      ]) {
        expect(response.body).toMatchObject({
          statusCode: 409,
          code: 'PRONUNCIATION_SESSION_FINISHED',
        });
      }
      expect((await statsRow()).total_points).toBe(22);
    });

    it('retomar a mitad de la sesión devuelve el avance', async () => {
      const session = await createSession();
      const item = byText(session, NUMBERS);
      const result = await say(session, item, ['I have three cats and']);
      const resumed = (await getSession(session.id).expect(200))
        .body as SessionDto;
      expect(resumed).toMatchObject({ id: session.id, status: 'active' });
      expect(resumed.items.map((i) => i.itemId)).toEqual(
        session.items.map((i) => i.itemId),
      );
      expect(resumed.items.find((i) => i.itemId === item.itemId)).toEqual({
        ...item,
        attemptsLeft: 2,
        bestScore: result.score,
        bestQuality: 'good',
        bestWords: result.words,
      });
    });

    it('tope diario de 100 por día local, por ítem acreditado; al día siguiente vuelve a sumar', async () => {
      const first = await excellentSession();
      expect(first.summary).toMatchObject({
        excellent: 8,
        pointsEarned: 40,
        pointsAwarded: 40,
        capReached: false,
      });
      const second = await excellentSession();
      expect(second.summary).toMatchObject({
        pointsAwarded: 40,
        capReached: false,
      });
      const third = await excellentSession();
      expect(third.summary).toMatchObject({
        pointsEarned: 40,
        pointsAwarded: 20,
        dailyPointsCap: 100,
        capReached: true,
      });
      expect(third.stats.totalPoints).toBe(100);
      expect((await statsRow()).total_points).toBe(100);

      // 23:59 en Bogotá: sigue siendo el mismo día local.
      clock.set(new Date('2026-12-11T04:59:00Z'));
      const fourth = await excellentSession();
      expect(fourth.summary).toMatchObject({
        pointsEarned: 40,
        pointsAwarded: 0,
        capReached: true,
      });
      expect((await statsRow()).total_points).toBe(100);

      // 00:00 del 11 en Bogotá: día nuevo (y primera actividad del día:
      // racha de 3 y bono diario de 30).
      clock.set(new Date('2026-12-11T05:00:00Z'));
      const nextDay = await excellentSession();
      expect(nextDay.summary).toMatchObject({
        pointsAwarded: 40,
        capReached: false,
      });
      await expect(statsRow()).resolves.toMatchObject({
        total_points: 170,
        current_streak: 3,
        last_study_on: '2026-12-11',
      });
      // El tope no frena las sesiones: las 5 cuentan en el panel.
      const dashboard = (await http().get('/api/v1/dashboard').expect(200))
        .body as { pronunciation: unknown };
      expect(dashboard.pronunciation).toEqual({
        sessionsCompleted: 5,
        excellentTotal: 40,
        activeSessionId: null,
      });
    });

    it('el tope se aplica en cada intento y cuenta lo otorgado hoy por sesiones de antes del corte 5.1', async () => {
      // Una sesión completada hoy con el modelo anterior (sin `awards`).
      await dataSource.query(
        `INSERT INTO pronunciation_sessions (user_id, status, items,
           excellent_count, points_earned, points_awarded, completed_on,
           started_at, finished_at)
         VALUES ($1, 'completed', '[]', 0, 98, 98, '2026-12-10', $2, $2)`,
        [userId, START],
      );
      const session = await createSession();
      const [a, b] = session.items;
      await expect(say(session, a, [a.textEn])).resolves.toMatchObject({
        quality: 'excellent',
        pointsAwarded: 2,
        progress: { pointsAwarded: 2, totalPoints: 2 },
      });
      await expect(say(session, b, [b.textEn])).resolves.toMatchObject({
        quality: 'excellent',
        pointsAwarded: 0,
        progress: { pointsAwarded: 0, totalPoints: 2 },
      });
      const done = await completeOk(session.id);
      expect(done.summary).toMatchObject({
        pointsEarned: 10,
        pointsAwarded: 2,
        capReached: true,
      });
      expect(done.progress.pointsAwarded).toBe(0);
      expect((await statsRow()).total_points).toBe(2);
    });

    it('actividad: el primer intento del día, aunque sea retry, mueve la racha y da el bono diario una vez', async () => {
      await dataSource.query(
        `UPDATE user_stats SET last_study_on = '2026-12-09' WHERE user_id = $1`,
        [userId],
      );
      const session = await createSession();
      const retry = await say(session, byText(session, PUNCTUATION), ['great']);
      expect(retry).toMatchObject({
        quality: 'retry',
        pointsAwarded: 0,
        progress: {
          pointsAwarded: 0,
          dailyBonus: 30,
          totalPoints: 30,
          currentStreak: 3,
          streakExtended: true,
        },
      });
      const good = await say(session, byText(session, NUMBERS), [
        'I have three cats and',
      ]);
      expect(good.progress).toMatchObject({
        pointsAwarded: 2,
        dailyBonus: 0,
        totalPoints: 32,
        streakExtended: false,
      });
      // Saltar no acredita nada.
      await skip(session.id, byText(session, 'brief').itemId).expect(200);
      await expect(statsRow()).resolves.toEqual({
        total_points: 32,
        current_streak: 3,
        longest_streak: 3,
        last_study_on: '2026-12-10',
      });
    });

    it('completar sin intentos: 0 puntos y todos sin calidad', async () => {
      const session = await createSession();
      const done = await completeOk(session.id);
      expect(done.summary).toEqual({
        excellent: 0,
        good: 0,
        retry: 0,
        skipped: 8,
        pointsEarned: 0,
        pointsAwarded: 0,
        capReached: false,
        dailyPointsCap: 100,
      });
      expect(done.stats).toEqual({ totalPoints: 0, gameLevel: 1 });
      expect(done.newAchievements).toEqual([]);
      expect(done.progress).toMatchObject({
        pointsAwarded: 0,
        dailyBonus: 0,
        streakExtended: false,
      });
    });
  });

  describe('logros', () => {
    it('pronunciation-first: no con todo saltado ni solo retry; sí con un good', async () => {
      const skippedAll = await createSession();
      for (const item of skippedAll.items) {
        await skip(skippedAll.id, item.itemId).expect(200);
      }
      expect((await completeOk(skippedAll.id)).newAchievements).toEqual([]);

      const onlyRetry = await createSession();
      await say(onlyRetry, byText(onlyRetry, PUNCTUATION), ['great']);
      expect((await completeOk(onlyRetry.id)).newAchievements).toEqual([]);

      const withGood = await createSession();
      await say(withGood, byText(withGood, NUMBERS), ['I have three cats and']);
      const done = await completeOk(withGood.id);
      expect(done.newAchievements.map((a) => a.code)).toEqual([
        'pronunciation-first',
      ]);
      expect(done.newAchievements[0]).toMatchObject({
        name: 'Primera palabra',
        icon: '🗣️',
      });

      const again = await excellentSession();
      expect(again.newAchievements).toEqual([]);
    });

    it('pronunciation-excellent-50: 45 previos y 5 más', async () => {
      await seedCompletedSessions(1, 45);
      const session = await createSession();
      for (const item of session.items.slice(0, 5)) {
        await say(session, item, [item.textEn]);
      }
      const done = await completeOk(session.id);
      expect(done.newAchievements.map((a) => a.code)).toEqual([
        'pronunciation-first',
        'pronunciation-excellent-50',
      ]);
    });

    it('pronunciation-sessions-10: la décima sesión completada, aunque no puntúe', async () => {
      await seedCompletedSessions(9);
      // Una abandonada no cuenta.
      await createSession();
      const session = await createSession();
      const done = await completeOk(session.id);
      expect(done.newAchievements.map((a) => a.code)).toEqual([
        'pronunciation-sessions-10',
      ]);
      const achievements = (
        await http().get('/api/v1/achievements').expect(200)
      ).body as {
        items: { code: string; progress: unknown; unlockedAt: unknown }[];
      };
      const byCode = new Map(achievements.items.map((i) => [i.code, i]));
      expect(byCode.get('pronunciation-sessions-10')).toMatchObject({
        progress: { current: 10, target: 10 },
        unlockedAt: expect.any(String) as unknown,
      });
      expect(byCode.get('pronunciation-excellent-50')).toMatchObject({
        progress: { current: 0, target: 50 },
        unlockedAt: null,
      });
      expect(byCode.get('pronunciation-first')).toMatchObject({
        progress: null,
        unlockedAt: null,
      });
    });
  });

  it('panel: sesiones completadas e ítems excelentes; las abandonadas no cuentan', async () => {
    const pronunciation = async () =>
      (
        (await http().get('/api/v1/dashboard').expect(200)).body as {
          pronunciation: unknown;
        }
      ).pronunciation;
    await expect(pronunciation()).resolves.toEqual({
      sessionsCompleted: 0,
      excellentTotal: 0,
      activeSessionId: null,
    });
    const session = await createSession();
    await say(session, session.items[0], [session.items[0].textEn]);
    await say(session, session.items[1], [session.items[1].textEn]);
    await completeOk(session.id);
    const abandoned = await createSession();
    await say(abandoned, abandoned.items[0], [abandoned.items[0].textEn]);
    const active = await createSession();
    await expect(pronunciation()).resolves.toEqual({
      sessionsCompleted: 1,
      excellentTotal: 2,
      activeSessionId: active.id,
    });
  });

  describe('errores', () => {
    it('404 PRONUNCIATION_SESSION_NOT_FOUND con una sesión inexistente o de otro usuario', async () => {
      const [{ id: other }] = await dataSource.query<{ id: string }[]>(
        `INSERT INTO users (name, timezone, cefr_level, new_words_per_day)
         VALUES ('Otra', 'America/Bogota', 'B1', 10) RETURNING id`,
      );
      const [{ id: foreign }] = await dataSource.query<{ id: string }[]>(
        `INSERT INTO pronunciation_sessions (user_id, status, items, started_at)
         VALUES ($1, 'active', '[]', now()) RETURNING id`,
        [other],
      );
      for (const id of [MISSING, foreign]) {
        for (const response of [
          await getSession(id).expect(404),
          await attempt(id, { itemId: MISSING, alternatives: ['a'] }).expect(
            404,
          ),
          await skip(id, MISSING).expect(404),
          await complete(id).expect(404),
        ]) {
          expect(response.body).toMatchObject({
            statusCode: 404,
            code: 'PRONUNCIATION_SESSION_NOT_FOUND',
          });
        }
      }
    });

    it('400 VALIDATION_ERROR con un id que no es uuid', async () => {
      for (const response of [
        await getSession('no-es-uuid').expect(400),
        await complete('no-es-uuid').expect(400),
      ]) {
        expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      }
    });

    it('409 PRONUNCIATION_NO_CONTENT sin contenido', async () => {
      await dataSource.query('TRUNCATE words, topics CASCADE');
      await dataSource.query('TRUNCATE dialogues CASCADE');
      try {
        const response = await create().expect(409);
        expect(response.body).toMatchObject({
          code: 'PRONUNCIATION_NO_CONTENT',
        });
      } finally {
        await seedContent();
      }
    });
  });

  it('documenta las rutas y los DTO en Swagger', async () => {
    const response = await http().get('/api/docs-json').expect(200);
    const document = response.body as {
      paths: Record<string, Record<string, unknown>>;
      components: { schemas: Record<string, unknown> };
    };
    expect(Object.keys(document.paths)).toEqual(
      expect.arrayContaining([
        '/api/v1/pronunciation/sessions',
        '/api/v1/pronunciation/sessions/{id}',
        '/api/v1/pronunciation/sessions/{id}/attempts',
        '/api/v1/pronunciation/sessions/{id}/items/{itemId}/skip',
        '/api/v1/pronunciation/sessions/{id}/complete',
      ]),
    );
    expect(Object.keys(document.components.schemas)).toEqual(
      expect.arrayContaining([
        'PronunciationSessionDto',
        'PronunciationItemDto',
        'PronunciationSummaryDto',
        'CreatePronunciationAttemptDto',
        'PronunciationAttemptResultDto',
        'PronunciationCompleteResultDto',
        'ScoredWordDto',
      ]),
    );
    const dashboard = document.components.schemas.DashboardDto as {
      properties: Record<string, unknown>;
      required?: string[];
    };
    expect(dashboard.properties).toHaveProperty('pronunciation');
    expect(dashboard.required).toContain('pronunciation');
    const schema = (name: string) =>
      document.components.schemas[name] as {
        properties: Record<string, Record<string, unknown>>;
        required?: string[];
      };
    expect(schema('PronunciationAttemptResultDto').required).toEqual(
      expect.arrayContaining(['pointsAwarded', 'progress']),
    );
    expect(schema('PronunciationCompleteResultDto').required).toEqual(
      expect.arrayContaining(['progress', 'stats', 'newAchievements']),
    );
    expect(schema('DashboardPronunciationDto').required).toContain(
      'activeSessionId',
    );
    expect(
      schema('DashboardPronunciationDto').properties.activeSessionId,
    ).toMatchObject({ nullable: true, format: 'uuid' });
  });
});
