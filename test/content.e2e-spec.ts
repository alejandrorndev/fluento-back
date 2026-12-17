import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import type { CefrLevel } from '../src/common/cefr-level.js';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import type { TopicDto } from '../src/content/dto/topic.dto.js';
import type { WordPageDto } from '../src/content/dto/word.dto.js';
import { ContentValidationError } from '../src/content/seed/content-validation.js';
import { User } from '../src/users/user.entity.js';
import { runSeed } from '../src/seed/run-seed.js';
import { setUserLevel } from './level-helpers.js';
import { createTestApp } from './setup-e2e.js';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'content');
const GRAMMAR_FIXTURES = join(import.meta.dirname, 'fixtures', 'grammar');
const DIALOGUE_FIXTURES = join(import.meta.dirname, 'fixtures', 'dialogues');
const STORY_FIXTURES = join(import.meta.dirname, 'fixtures', 'stories');
const INVALID_FIXTURES = join(
  import.meta.dirname,
  'fixtures',
  'content-invalid',
);

describe('Contenido (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let defaultUserId: string;

  const http = () => request(app.getHttpServer());
  const terms = (body: unknown) =>
    (body as WordPageDto).items.map((word) => word.term);
  const seed = (
    contentDir = FIXTURES,
    grammarDir = GRAMMAR_FIXTURES,
    dialoguesDir = DIALOGUE_FIXTURES,
    storiesDir = STORY_FIXTURES,
  ) =>
    runSeed(dataSource, {
      contentDir,
      grammarDir,
      dialoguesDir,
      storiesDir,
      defaultUserId,
    });

  /** Fija el nivel del usuario fijo (la lista depende de él desde la fase 7). */
  const setLevel = (level: CefrLevel) =>
    setUserLevel(dataSource, defaultUserId, level);

  beforeAll(async () => {
    app = await createTestApp();
    dataSource = app.get(DataSource);
    defaultUserId = app.get<AppConfigType>(appConfig.KEY).defaultUserId;
    await dataSource.query('TRUNCATE words, topics, users CASCADE');
    await dataSource.query('TRUNCATE grammar_lessons CASCADE');
    await dataSource.query('TRUNCATE dialogues CASCADE');
    await dataSource.query('TRUNCATE stories CASCADE');
  });

  afterAll(async () => {
    await app.close();
  });

  it('aplica la migración InitialContent desde el archivo .ts', async () => {
    await expect(dataSource.showMigrations()).resolves.toBe(false);
    const applied = await dataSource.query<{ name: string }[]>(
      'SELECT name FROM migrations',
    );
    expect(applied.map((row) => row.name)).toContain(
      'InitialContent1796918754179',
    );
  });

  describe('seed', () => {
    it('carga los temas, las palabras y el usuario fijo', async () => {
      const summary = await seed();

      expect(summary).toEqual({
        files: 2,
        topicsInFiles: 2,
        wordsInFiles: 7,
        topicsInDatabase: 2,
        wordsInDatabase: 7,
        grammarLessonsInFiles: 3,
        grammarLessonsInDatabase: 3,
        dialoguesInFiles: 3,
        dialoguesInDatabase: 3,
        storiesInFiles: 3,
        storiesInDatabase: 3,
        // Sin placementDir se carga el banco real (content/placement).
        placementItemsInFiles: expect.any(Number) as number,
        placementItemsInDatabase: expect.any(Number) as number,
        userCreated: true,
        statsCreated: true,
      });
      const user = await dataSource
        .getRepository(User)
        .findOneByOrFail({ id: defaultUserId });
      expect(user).toMatchObject({
        name: 'Estudiante',
        timezone: 'America/Bogota',
        cefrLevel: 'A1',
        levelSource: 'default',
        levelChosenAt: null,
        newWordsPerDay: 10,
      });
      await expect(
        dataSource.query(
          `SELECT total_points, game_level, current_streak, longest_streak, last_study_on
           FROM user_stats WHERE user_id = $1`,
          [defaultUserId],
        ),
      ).resolves.toEqual([
        {
          total_points: 0,
          game_level: 1,
          current_streak: 0,
          longest_streak: 0,
          last_study_on: null,
        },
      ]);
      await expect(
        dataSource.query('SELECT DISTINCT source::text, created_by FROM words'),
      ).resolves.toEqual([{ source: 'seed', created_by: null }]);
    });

    it('correrlo otra vez no duplica ni modifica nada', async () => {
      const before = await dataSource.query<unknown[]>(
        'SELECT id, updated_at FROM words ORDER BY id',
      );
      const lessonsBefore = await dataSource.query<unknown[]>(
        'SELECT id, updated_at FROM grammar_lessons ORDER BY id',
      );
      const dialoguesBefore = await dataSource.query<unknown[]>(
        'SELECT id, updated_at FROM dialogues ORDER BY id',
      );
      const storiesBefore = await dataSource.query<unknown[]>(
        'SELECT id, updated_at FROM stories ORDER BY id',
      );

      const summary = await seed();

      expect(summary).toMatchObject({
        topicsInDatabase: 2,
        wordsInDatabase: 7,
        dialoguesInDatabase: 3,
        storiesInDatabase: 3,
        userCreated: false,
        statsCreated: false,
      });
      await expect(
        dataSource.query('SELECT id, updated_at FROM words ORDER BY id'),
      ).resolves.toEqual(before);
      await expect(
        dataSource.query(
          'SELECT id, updated_at FROM grammar_lessons ORDER BY id',
        ),
      ).resolves.toEqual(lessonsBefore);
      await expect(
        dataSource.query('SELECT id, updated_at FROM dialogues ORDER BY id'),
      ).resolves.toEqual(dialoguesBefore);
      await expect(
        dataSource.query('SELECT id, updated_at FROM stories ORDER BY id'),
      ).resolves.toEqual(storiesBefore);
    });

    it('actualiza una lección existente por slug sin cambiar su id', async () => {
      const [{ id }] = await dataSource.query<{ id: string }[]>(
        `SELECT id FROM grammar_lessons WHERE slug = 'be-basics'`,
      );
      await dataSource.query(
        `UPDATE grammar_lessons SET title = 'otro', "order" = 9 WHERE id = $1`,
        [id],
      );

      await seed();

      await expect(
        dataSource.query(
          `SELECT id, title, "order" FROM grammar_lessons WHERE slug = 'be-basics'`,
        ),
      ).resolves.toEqual([{ id, title: 'El verbo to be (prueba)', order: 1 }]);
    });

    it('actualiza un diálogo existente por slug sin cambiar su id', async () => {
      const [{ id }] = await dataSource.query<{ id: string }[]>(
        `SELECT id FROM dialogues WHERE slug = 'coffee-order'`,
      );
      await dataSource.query(
        `UPDATE dialogues SET title = 'otro', "order" = 9, start_node = 'n2'
         WHERE id = $1`,
        [id],
      );

      await seed();

      await expect(
        dataSource.query(
          `SELECT id, title, "order", start_node FROM dialogues
           WHERE slug = 'coffee-order'`,
        ),
      ).resolves.toEqual([
        { id, title: 'Pide un café (prueba)', order: 1, start_node: 'n1' },
      ]);
    });

    it('con gramática inválida falla y no escribe nada', async () => {
      const before = await dataSource.query<unknown[]>(
        'SELECT id, updated_at FROM grammar_lessons ORDER BY id',
      );

      await expect(seed(FIXTURES, FIXTURES)).rejects.toThrow(
        'meetings.json, campo order',
      );
      await expect(
        dataSource.query(
          'SELECT id, updated_at FROM grammar_lessons ORDER BY id',
        ),
      ).resolves.toEqual(before);
    });

    it('actualiza una palabra existente por (term, tema) sin cambiar su id', async () => {
      const [{ id }] = await dataSource.query<{ id: string }[]>(
        `SELECT id FROM words WHERE term = 'postpone'`,
      );
      await dataSource.query(
        `UPDATE words SET meaning_es = 'otro' WHERE id = $1`,
        [id],
      );

      await seed();

      await expect(
        dataSource.query(
          `SELECT id, meaning_es FROM words WHERE term = 'postpone'`,
        ),
      ).resolves.toEqual([{ id, meaning_es: 'posponer' }]);
    });

    it('con contenido inválido falla nombrando archivo, palabra y campo, y no escribe nada', async () => {
      await dataSource.query('TRUNCATE words, topics, users CASCADE');

      const result = seed(INVALID_FIXTURES);

      await expect(result).rejects.toBeInstanceOf(ContentValidationError);
      await expect(result).rejects.toThrow(
        'travel.json, palabra "luggage", campo exampleEn',
      );
      const [{ count }] = await dataSource.query<{ count: number }[]>(
        'SELECT (SELECT count(*) FROM topics) + (SELECT count(*) FROM users) AS count',
      );
      expect(Number(count)).toBe(0);

      await seed();
    });
  });

  describe('GET /api/v1/topics', () => {
    it('lista los temas por categoría y nombre, con su cantidad de palabras', async () => {
      const response = await http().get('/api/v1/topics').expect(200);

      expect(response.body).toEqual([
        {
          id: expect.any(String) as unknown,
          slug: 'travel',
          name: 'Viajes',
          category: 'general',
          totalWords: 3,
          startedWords: 0,
        },
        {
          id: expect.any(String) as unknown,
          slug: 'meetings',
          name: 'Reuniones',
          category: 'work',
          totalWords: 4,
          startedWords: 0,
        },
      ]);
    });
  });

  describe('GET /api/v1/words', () => {
    let topics: Record<string, TopicDto>;

    // B2: todas las palabras de los fixtures quedan disponibles.
    beforeEach(() => setLevel('B2'));

    beforeAll(async () => {
      const response = await http().get('/api/v1/topics');
      topics = Object.fromEntries(
        (response.body as TopicDto[]).map((topic) => [topic.slug, topic]),
      );
    });

    it('sin filtros devuelve la primera página ordenada por term', async () => {
      const response = await http().get('/api/v1/words').expect(200);

      expect(response.body).toMatchObject({ total: 7, page: 1, pageSize: 20 });
      expect(terms(response.body)).toEqual([
        'agenda',
        'book',
        'delay',
        'follow up',
        'late',
        'luggage',
        'postpone',
      ]);
    });

    it('devuelve cada palabra con su tema y exampleEn sin llaves', async () => {
      const response = await http()
        .get('/api/v1/words')
        .query({ topicId: topics.meetings.id, pageSize: 1, page: 4 })
        .expect(200);

      expect(response.body).toEqual({
        items: [
          {
            id: expect.any(String) as unknown,
            term: 'postpone',
            meaningEs: 'posponer',
            exampleEn: 'We had to postpone the meeting until Friday.',
            exampleEs: 'Tuvimos que posponer la reunión hasta el viernes.',
            partOfSpeech: 'verb',
            cefrLevel: 'B1',
            levelState: 'available',
            topic: {
              id: topics.meetings.id,
              slug: 'meetings',
              name: 'Reuniones',
            },
            isMine: false,
            progress: null,
          },
        ],
        total: 4,
        page: 4,
        pageSize: 1,
      });
    });

    it('filtra por topicId', async () => {
      const response = await http()
        .get('/api/v1/words')
        .query({ topicId: topics.travel.id })
        .expect(200);

      expect(terms(response.body)).toEqual(['book', 'delay', 'luggage']);
    });

    it('filtra por cefrLevel', async () => {
      const response = await http()
        .get('/api/v1/words')
        .query({ cefrLevel: 'A2' })
        .expect(200);

      expect(terms(response.body)).toEqual(['late', 'luggage']);
    });

    it('combina topicId y cefrLevel', async () => {
      const response = await http()
        .get('/api/v1/words')
        .query({ topicId: topics.meetings.id, cefrLevel: 'B1' })
        .expect(200);

      expect(response.body).toMatchObject({ total: 2 });
      expect(terms(response.body)).toEqual(['agenda', 'postpone']);
    });

    it('pagina con page y pageSize', async () => {
      const response = await http()
        .get('/api/v1/words')
        .query({ page: 2, pageSize: 3 })
        .expect(200);

      expect(response.body).toMatchObject({ total: 7, page: 2, pageSize: 3 });
      expect(terms(response.body)).toEqual(['follow up', 'late', 'luggage']);
    });

    it('una página después de la última viene vacía', async () => {
      const response = await http()
        .get('/api/v1/words')
        .query({ page: 5, pageSize: 3 })
        .expect(200);

      expect(response.body).toMatchObject({ items: [], total: 7, page: 5 });
    });

    it('un topicId que no existe responde 404 TOPIC_NOT_FOUND', async () => {
      const response = await http()
        .get('/api/v1/words')
        .query({ topicId: '00000000-0000-4000-8000-000000000000' })
        .expect(404);

      expect(response.body).toEqual({
        statusCode: 404,
        code: 'TOPIC_NOT_FOUND',
        message: 'El tema no existe.',
      });
    });

    it.each([
      [{ topicId: 'no-es-uuid' }, 'topicId'],
      [{ cefrLevel: 'Z1' }, 'cefrLevel'],
      [{ page: 0 }, 'page'],
      [{ page: 'uno' }, 'page'],
      [{ pageSize: 101 }, 'pageSize'],
      [{ pageSize: 1.5 }, 'pageSize'],
      [{ otro: 1 }, 'otro'],
      [{ box: 0 }, 'box'],
      [{ box: 6 }, 'box'],
      [{ box: 'nuevo' }, 'box'],
      [{ scope: 'todas' }, 'scope'],
    ])(
      'parámetros inválidos %p responden 400 VALIDATION_ERROR',
      async (query, field) => {
        const response = await http()
          .get('/api/v1/words')
          .query(query)
          .expect(400);

        expect(response.body).toMatchObject({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          details: [{ field, messages: expect.any(Array) as unknown }],
        });
      },
    );
  });

  describe('progreso del usuario en /topics y /words', () => {
    let wordIds: Record<string, string>;

    beforeEach(() => setLevel('B2'));

    /** Fila de `user_words` del usuario actual. */
    const setProgress = (
      term: string,
      box: number,
      nextReviewOn: string,
      correctCount: number,
      wrongCount: number,
    ) =>
      dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on,
           correct_count, wrong_count, first_seen_on, last_reviewed_at)
         VALUES ($1, $2, $3, $4, $5, $6, '2026-12-01', now())`,
        [
          defaultUserId,
          wordIds[term],
          box,
          nextReviewOn,
          correctCount,
          wrongCount,
        ],
      );

    beforeAll(async () => {
      const rows = await dataSource.query<{ id: string; term: string }[]>(
        'SELECT id, term FROM words',
      );
      wordIds = Object.fromEntries(rows.map((row) => [row.term, row.id]));
      await setProgress('postpone', 2, '2026-12-12', 1, 0);
      await setProgress('agenda', 1, '2026-12-11', 0, 1);
      await setProgress('book', 5, '2026-12-30', 6, 2);

      // Las filas de otro usuario no cuentan.
      const [{ id: other }] = await dataSource.query<{ id: string }[]>(
        `INSERT INTO users (name, timezone, cefr_level, new_words_per_day)
         VALUES ('Otra', 'America/Bogota', 'B1', 10) RETURNING id`,
      );
      await dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on, first_seen_on, last_reviewed_at)
         SELECT $1, id, 2, '2026-12-12', '2026-12-01', now() FROM words`,
        [other],
      );
    });

    afterAll(async () => {
      await dataSource.query('TRUNCATE user_words');
      await dataSource.query('DELETE FROM users WHERE id <> $1', [
        defaultUserId,
      ]);
    });

    const page = async (query: object = {}): Promise<WordPageDto> =>
      (await http().get('/api/v1/words').query(query).expect(200))
        .body as WordPageDto;

    it('cada tema trae startedWords: sus palabras empezadas por el usuario', async () => {
      const response = await http().get('/api/v1/topics').expect(200);

      expect(
        (response.body as TopicDto[]).map(
          ({ slug, totalWords, startedWords }) => ({
            slug,
            totalWords,
            startedWords,
          }),
        ),
      ).toEqual([
        { slug: 'travel', totalWords: 3, startedWords: 1 },
        { slug: 'meetings', totalWords: 4, startedWords: 2 },
      ]);
    });

    it('cada palabra trae su progreso, o null si nunca se estudió', async () => {
      const { items } = await page();

      expect(
        Object.fromEntries(items.map((item) => [item.term, item.progress])),
      ).toEqual({
        agenda: {
          box: 1,
          nextReviewOn: '2026-12-11',
          correctCount: 0,
          wrongCount: 1,
        },
        book: {
          box: 5,
          nextReviewOn: '2026-12-30',
          correctCount: 6,
          wrongCount: 2,
        },
        delay: null,
        'follow up': null,
        late: null,
        luggage: null,
        postpone: {
          box: 2,
          nextReviewOn: '2026-12-12',
          correctCount: 1,
          wrongCount: 0,
        },
      });
    });

    it.each([
      ['1', ['agenda']],
      ['2', ['postpone']],
      ['3', []],
      ['5', ['book']],
      ['new', ['delay', 'follow up', 'late', 'luggage']],
    ])('filtra por box=%s', async (box, expected) => {
      const body = await page({ box });

      expect(terms(body)).toEqual(expected);
      expect(body.total).toBe(expected.length);
    });

    it('box se combina con los demás filtros y con la paginación', async () => {
      const b2 = await page({ box: 'new', cefrLevel: 'B2' });
      expect(terms(b2)).toEqual(['follow up']);
      const [{ id: travelId }] = await dataSource.query<{ id: string }[]>(
        `SELECT id FROM topics WHERE slug = 'travel'`,
      );
      const travel = await page({ box: '5', topicId: travelId });
      expect(terms(travel)).toEqual(['book']);

      const second = await page({ box: 'new', page: 2, pageSize: 3 });
      expect(second).toMatchObject({ total: 4, page: 2, pageSize: 3 });
      expect(terms(second)).toEqual(['luggage']);
    });
  });

  describe('scope y levelState en /words (usuario A2)', () => {
    // Fixtures: A2 late, luggage · B1 agenda, book, delay, postpone · B2 follow up.
    beforeEach(() => setLevel('A2'));

    beforeAll(async () => {
      const start = (term: string) =>
        dataSource.query(
          `INSERT INTO user_words (user_id, word_id, box, next_review_on,
             first_seen_on, last_reviewed_at)
           SELECT $1, id, 2, '2026-12-12', '2026-12-01', now()
           FROM words WHERE term = $2 AND source = 'seed'`,
          [defaultUserId, term],
        );
      await start('agenda');
      await start('follow up');
      await start('late');
      // Una palabra propia C1: siempre disponible, nunca pausada.
      await dataSource.query(
        `INSERT INTO words (term, meaning_es, example_en, example_es,
           part_of_speech, cefr_level, topic_id, source, created_by)
         SELECT 'zeal', 'celo', NULL, NULL, 'noun', 'C1', id, 'user', $1
         FROM topics WHERE slug = 'meetings'`,
        [defaultUserId],
      );
      await dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on,
           first_seen_on, last_reviewed_at)
         SELECT $1, id, 1, '2026-12-12', '2026-12-01', now()
         FROM words WHERE term = 'zeal'`,
        [defaultUserId],
      );
      // Otro usuario con progreso en todo: no cuenta para "paused".
      const [{ id: other }] = await dataSource.query<{ id: string }[]>(
        `INSERT INTO users (name, timezone, cefr_level, new_words_per_day)
         VALUES ('Otra', 'America/Bogota', 'A2', 10) RETURNING id`,
      );
      await dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on, first_seen_on, last_reviewed_at)
         SELECT $1, id, 2, '2026-12-12', '2026-12-01', now() FROM words WHERE source = 'seed'`,
        [other],
      );
    });

    afterAll(async () => {
      await dataSource.query('TRUNCATE user_words');
      await dataSource.query("DELETE FROM words WHERE source = 'user'");
      await dataSource.query('DELETE FROM users WHERE id <> $1', [
        defaultUserId,
      ]);
    });

    const page = async (query: object = {}): Promise<WordPageDto> =>
      (await http().get('/api/v1/words').query(query).expect(200))
        .body as WordPageDto;

    it('cada palabra trae su levelState; la propia siempre available', async () => {
      const { items } = await page();

      expect(
        Object.fromEntries(items.map((item) => [item.term, item.levelState])),
      ).toEqual({
        agenda: 'challenge',
        book: 'challenge',
        delay: 'challenge',
        'follow up': 'locked',
        late: 'available',
        luggage: 'available',
        postpone: 'challenge',
        zeal: 'available',
      });
    });

    it.each([
      [undefined, 8],
      ['all', 8],
    ])(
      'scope=%s (por defecto) devuelve todo lo visible',
      async (scope, total) => {
        const body = await page(scope ? { scope } : {});
        expect(body.total).toBe(total);
      },
    );

    it('scope=mine: seed de su nivel o inferior y sus propias', async () => {
      const body = await page({ scope: 'mine' });

      expect(terms(body)).toEqual(['late', 'luggage', 'zeal']);
      expect(body.total).toBe(3);
    });

    it('scope=paused: solo las empezadas dos o más niveles por encima (las del reto siguen en repaso)', async () => {
      const body = await page({ scope: 'paused' });

      // agenda (B1, reto de A2) está empezada pero no en pausa.
      expect(terms(body)).toEqual(['follow up']);
      expect(body.items.map((item) => item.levelState)).toEqual(['locked']);
    });

    it('scope=paused coincide con today.pausedWords del panel', async () => {
      const body = await page({ scope: 'paused' });
      const dashboard = (await http().get('/api/v1/dashboard').expect(200))
        .body as { today: { pausedWords: number } };

      expect(dashboard.today.pausedWords).toBe(body.total);
    });

    it('scope convive con cefrLevel exacto (intersección)', async () => {
      expect(terms(await page({ scope: 'paused', cefrLevel: 'B2' }))).toEqual([
        'follow up',
      ]);
      expect(terms(await page({ scope: 'paused', cefrLevel: 'B1' }))).toEqual(
        [],
      );
      expect(terms(await page({ scope: 'mine', cefrLevel: 'B1' }))).toEqual([]);
      expect(terms(await page({ scope: 'mine', cefrLevel: 'A2' }))).toEqual([
        'late',
        'luggage',
      ]);
    });

    it('al subir de nivel, lo pausado vuelve a estar disponible', async () => {
      await setLevel('B2');

      expect(terms(await page({ scope: 'paused' }))).toEqual([]);
      expect((await page({ scope: 'mine' })).total).toBe(8);
    });
  });

  it('Swagger publica /topics y /words', async () => {
    const response = await http().get('/api/docs-json').expect(200);

    const document = response.body as {
      paths: Record<string, unknown>;
      components: { schemas: Record<string, unknown> };
    };
    expect(Object.keys(document.paths)).toEqual(
      expect.arrayContaining(['/api/v1/topics', '/api/v1/words']),
    );
    expect(Object.keys(document.components.schemas)).toEqual(
      expect.arrayContaining([
        'TopicDto',
        'WordDto',
        'WordPageDto',
        'WordTopicDto',
        'WordProgressDto',
      ]),
    );
  });
});
