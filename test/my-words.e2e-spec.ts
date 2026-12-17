import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { CLOCK } from '../src/common/clock/clock.js';
import { FakeClock } from '../src/common/clock/testing/fake-clock.js';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import type { TopicDto } from '../src/content/dto/topic.dto.js';
import type { WordDto, WordPageDto } from '../src/content/dto/word.dto.js';
import { runSeed } from '../src/seed/run-seed.js';
import type {
  StudySessionDto,
  WriteExerciseDto,
} from '../src/study/dto/study-session.dto.js';
import type { Random } from '../src/study/exercise.rules.js';
import { RANDOM } from '../src/study/random.js';
import type { PlanItem } from '../src/study/session-plan.js';
import { CurrentUserProvider } from '../src/users/current-user.provider.js';
import { User } from '../src/users/user.entity.js';
import { setUserLevel } from './level-helpers.js';
import { createTestApp } from './setup-e2e.js';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'content');
/** 2026-12-10 10:00 en Bogotá. */
const START = new Date('2026-12-10T15:00:00Z');
/** Con este azar, `shuffle` no cambia el orden: el plan es predecible. */
const IDENTITY: Random = () => 0.999999;
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

describe('Palabras propias (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let userId: string;
  let otherId: string;
  /** Usuario que resuelve `@CurrentUser()`; por defecto, el fijo. */
  let actingAs: string;
  const clock = new FakeClock(START);

  const http = () => request(app.getHttpServer());
  const create = (body: object) => http().post('/api/v1/my-words').send(body);
  const patch = (id: string, body: object) =>
    http().patch(`/api/v1/my-words/${id}`).send(body);
  const remove = (id: string) => http().delete(`/api/v1/my-words/${id}`);
  const created = async (body: object): Promise<WordDto> =>
    (await create(body).expect(201)).body as WordDto;
  const terms = (body: unknown) =>
    (body as WordPageDto).items.map((word) => word.term);
  const asOther = async <T>(fn: () => Promise<T>): Promise<T> => {
    actingAs = otherId;
    try {
      return await fn();
    } finally {
      actingAs = userId;
    }
  };
  const storedWord = async (id: string) => {
    const [row] = await dataSource.query<
      { example_en: string | null; example_es: string | null }[]
    >('SELECT example_en, example_es FROM words WHERE id = $1', [id]);
    return row;
  };

  beforeAll(async () => {
    app = await createTestApp((builder) =>
      builder
        .overrideProvider(CLOCK)
        .useValue(clock)
        .overrideProvider(RANDOM)
        .useValue(IDENTITY)
        .overrideProvider(CurrentUserProvider)
        .useValue({
          getCurrentUser: () =>
            dataSource.getRepository(User).findOneByOrFail({ id: actingAs }),
        }),
    );
    dataSource = app.get(DataSource);
    userId = app.get<AppConfigType>(appConfig.KEY).defaultUserId;
    actingAs = userId;
    await dataSource.query('TRUNCATE words, topics, users CASCADE');
    await runSeed(dataSource, { contentDir: FIXTURES, defaultUserId: userId });
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE survival_runs, attempts, study_sessions, user_words, user_achievements',
    );
    await dataSource.query(`DELETE FROM words WHERE source = 'user'`);
    await dataSource.query(`DELETE FROM users WHERE id <> $1`, [userId]);
    await dataSource.query(
      `UPDATE users SET cefr_level = 'B1', new_words_per_day = 10 WHERE id = $1`,
      [userId],
    );
    [{ id: otherId }] = await dataSource.query<{ id: string }[]>(
      `INSERT INTO users (name, timezone, cefr_level, new_words_per_day)
       VALUES ('Otra', 'America/Bogota', 'A2', 10) RETURNING id`,
    );
    actingAs = userId;
    clock.set(START);
  });

  afterAll(async () => {
    await dataSource.query(`DELETE FROM words WHERE source = 'user'`);
    await dataSource.query(`DELETE FROM users WHERE id <> $1`, [userId]);
    await app.close();
  });

  it('aplica la migración MyWords', async () => {
    await expect(dataSource.showMigrations()).resolves.toBe(false);
    const applied = await dataSource.query<{ name: string }[]>(
      'SELECT name FROM migrations',
    );
    expect(applied.map((row) => row.name)).toContain('MyWords1796940000000');
  });

  describe('POST /my-words', () => {
    it('crea la palabra en "Mis palabras", con el nivel del usuario y el ejemplo marcado', async () => {
      const word = await created({
        term: '  Kettle ',
        meaningEs: 'tetera',
        partOfSpeech: 'noun',
        exampleEn: 'Put the  kettle on, please.',
        exampleEs: 'Pon la tetera, por favor.',
      });

      expect(word).toEqual({
        id: expect.any(String) as unknown,
        term: 'Kettle',
        meaningEs: 'tetera',
        exampleEn: 'Put the kettle on, please.',
        exampleEs: 'Pon la tetera, por favor.',
        partOfSpeech: 'noun',
        cefrLevel: 'B1',
        levelState: 'available',
        topic: {
          id: expect.any(String) as unknown,
          slug: 'my-words',
          name: 'Mis palabras',
        },
        isMine: true,
        progress: null,
        newAchievements: [],
      });
      await expect(storedWord(word.id)).resolves.toEqual({
        example_en: 'Put the {{kettle}} on, please.',
        example_es: 'Pon la tetera, por favor.',
      });
      const [row] = await dataSource.query<
        { source: string; created_by: string }[]
      >('SELECT source::text, created_by FROM words WHERE id = $1', [word.id]);
      expect(row).toEqual({ source: 'user', created_by: userId });
    });

    it('sin ejemplo y con nivel propio', async () => {
      const word = await created({
        term: 'teapot',
        meaningEs: 'tetera de té',
        partOfSpeech: 'noun',
        cefrLevel: 'C1',
        exampleEn: '   ',
      });

      expect(word).toMatchObject({
        cefrLevel: 'C1',
        exampleEn: null,
        exampleEs: null,
      });
    });

    it.each([
      [{ meaningEs: 'x', partOfSpeech: 'noun' }, 'term'],
      [{ term: '   ', meaningEs: 'x', partOfSpeech: 'noun' }, 'term'],
      [{ term: 'a'.repeat(61), meaningEs: 'x', partOfSpeech: 'noun' }, 'term'],
      [{ term: '{{a}}', meaningEs: 'x', partOfSpeech: 'noun' }, 'term'],
      [{ term: 'a', partOfSpeech: 'noun' }, 'meaningEs'],
      [
        { term: 'a', meaningEs: 'x'.repeat(121), partOfSpeech: 'noun' },
        'meaningEs',
      ],
      [{ term: 'a', meaningEs: 'x' }, 'partOfSpeech'],
      [{ term: 'a', meaningEs: 'x', partOfSpeech: 'pronoun' }, 'partOfSpeech'],
      [
        { term: 'a', meaningEs: 'x', partOfSpeech: 'noun', cefrLevel: 'Z9' },
        'cefrLevel',
      ],
      [
        {
          term: 'a',
          meaningEs: 'x',
          partOfSpeech: 'noun',
          exampleEn: 'a {b}',
        },
        'exampleEn',
      ],
      [
        { term: 'a', meaningEs: 'x', partOfSpeech: 'noun', exampleEs: 3 },
        'exampleEs',
      ],
      [{ term: 'a', meaningEs: 'x', partOfSpeech: 'noun', otro: 1 }, 'otro'],
    ])('datos inválidos %p responden 400 en %s', async (body, field) => {
      const response = await create(body).expect(400);

      expect(response.body).toMatchObject({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        details: [{ field, messages: expect.any(Array) as unknown }],
      });
    });

    it('un ejemplo que no contiene term responde 400 en exampleEn', async () => {
      const response = await create({
        term: 'kettle',
        meaningEs: 'tetera',
        partOfSpeech: 'noun',
        exampleEn: 'Put the pot on.',
      }).expect(400);

      expect(response.body).toEqual({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Los datos enviados no son válidos.',
        details: [
          {
            field: 'exampleEn',
            messages: ['La frase de ejemplo debe contener la palabra.'],
          },
        ],
      });
    });

    it('un term repetido (sin distinguir mayúsculas) responde 409 WORD_ALREADY_EXISTS', async () => {
      await created({
        term: 'kettle',
        meaningEs: 'tetera',
        partOfSpeech: 'noun',
      });

      const response = await create({
        term: 'KETTLE',
        meaningEs: 'otra',
        partOfSpeech: 'noun',
      }).expect(409);

      expect(response.body).toMatchObject({
        statusCode: 409,
        code: 'WORD_ALREADY_EXISTS',
      });
    });

    it('puede repetir un term del seed', async () => {
      await created({
        term: 'postpone',
        meaningEs: 'aplazar',
        partOfSpeech: 'verb',
      });
    });

    it(`con ${500} palabras propias responde 409 MY_WORDS_LIMIT_REACHED`, async () => {
      await dataSource.query(
        `INSERT INTO words (term, meaning_es, part_of_speech, cefr_level, topic_id, source, created_by)
         SELECT 'w' || n, 'p' || n, 'noun', 'B1', t.id, 'user', $1
         FROM generate_series(1, 500) AS n, topics t WHERE t.slug = 'my-words'`,
        [userId],
      );

      const response = await create({
        term: 'one more',
        meaningEs: 'una más',
        partOfSpeech: 'noun',
      }).expect(409);

      expect(response.body).toEqual({
        statusCode: 409,
        code: 'MY_WORDS_LIMIT_REACHED',
        message: 'Llegaste al máximo de 500 palabras propias.',
      });
    });

    it('vuelve a crear el tema "Mis palabras" si falta', async () => {
      await dataSource.query(`DELETE FROM topics WHERE slug = 'my-words'`);

      const word = await created({
        term: 'kettle',
        meaningEs: 'tetera',
        partOfSpeech: 'noun',
      });

      expect(word.topic.slug).toBe('my-words');
    });
  });

  describe('PATCH /my-words/:id', () => {
    let word: WordDto;

    beforeEach(async () => {
      word = await created({
        term: 'kettle',
        meaningEs: 'tetera',
        partOfSpeech: 'noun',
        exampleEn: 'The kettle pot is hot.',
        exampleEs: 'La tetera está caliente.',
      });
    });

    it('cambia solo los campos enviados y conserva el progreso', async () => {
      await dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on, first_seen_on, last_reviewed_at)
         VALUES ($1, $2, 3, '2026-12-14', '2026-12-01', now())`,
        [userId, word.id],
      );

      const response = await patch(word.id, {
        meaningEs: 'hervidor',
        cefrLevel: 'A2',
      }).expect(200);

      expect(response.body).toMatchObject({
        id: word.id,
        term: 'kettle',
        meaningEs: 'hervidor',
        cefrLevel: 'A2',
        exampleEn: 'The kettle pot is hot.',
        isMine: true,
        progress: { box: 3, nextReviewOn: '2026-12-14' },
      });
    });

    it('al cambiar term vuelve a marcar el ejemplo guardado', async () => {
      await patch(word.id, { term: 'pot' }).expect(200);

      await expect(storedWord(word.id)).resolves.toMatchObject({
        example_en: 'The kettle {{pot}} is hot.',
      });
    });

    it('un term que no está en el ejemplo responde 400; quitando el ejemplo se acepta', async () => {
      await patch(word.id, { term: 'teapot' }).expect(400);

      const response = await patch(word.id, {
        term: 'teapot',
        exampleEn: null,
        exampleEs: null,
      }).expect(200);

      expect(response.body).toMatchObject({
        term: 'teapot',
        exampleEn: null,
        exampleEs: null,
      });
    });

    it('cambiar solo mayúsculas de term está permitido; repetir otro term propio no', async () => {
      await patch(word.id, { term: 'Kettle' }).expect(200);
      await created({ term: 'pot', meaningEs: 'olla', partOfSpeech: 'noun' });

      const response = await patch(word.id, { term: 'POT' }).expect(409);
      expect(response.body).toMatchObject({ code: 'WORD_ALREADY_EXISTS' });
    });

    it.each([
      [{ term: null }, 'term'],
      [{ meaningEs: '' }, 'meaningEs'],
      [{ partOfSpeech: null }, 'partOfSpeech'],
      [{ cefrLevel: null }, 'cefrLevel'],
    ])('%p responde 400 en %s', async (body, field) => {
      const response = await patch(word.id, body).expect(400);

      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ field }],
      });
    });

    it('una palabra del seed, inexistente o de otro usuario responde 404 WORD_NOT_FOUND', async () => {
      const [{ id: seedId }] = await dataSource.query<{ id: string }[]>(
        `SELECT id FROM words WHERE source = 'seed' LIMIT 1`,
      );
      const others = await asOther(() =>
        created({ term: 'mug', meaningEs: 'taza', partOfSpeech: 'noun' }),
      );

      for (const id of [seedId, MISSING_ID, others.id]) {
        const response = await patch(id, { meaningEs: 'x' }).expect(404);
        expect(response.body).toEqual({
          statusCode: 404,
          code: 'WORD_NOT_FOUND',
          message: 'La palabra no existe o no es tuya.',
        });
      }
      await patch('no-es-uuid', { meaningEs: 'x' }).expect(400);
    });
  });

  describe('listados', () => {
    it('GET /my-words solo trae las propias del usuario, paginadas por term', async () => {
      await created({ term: 'mug', meaningEs: 'taza', partOfSpeech: 'noun' });
      await created({
        term: 'kettle',
        meaningEs: 'tetera',
        partOfSpeech: 'noun',
      });
      await created({ term: 'pot', meaningEs: 'olla', partOfSpeech: 'noun' });

      const response = await http()
        .get('/api/v1/my-words')
        .query({ pageSize: 2 })
        .expect(200);

      expect(response.body).toMatchObject({ total: 3, page: 1, pageSize: 2 });
      expect(terms(response.body)).toEqual(['kettle', 'mug']);
      expect(
        (response.body as WordPageDto).items.every((item) => item.isMine),
      ).toBe(true);
      await http()
        .get('/api/v1/my-words')
        .query({ topicId: MISSING_ID })
        .expect(400);
    });

    it('GET /topics no trae "Mis palabras" sin palabras propias; con ellas va primero', async () => {
      const before = (await http().get('/api/v1/topics').expect(200))
        .body as TopicDto[];
      expect(before.map((topic) => topic.slug)).toEqual(['travel', 'meetings']);

      const word = await created({
        term: 'kettle',
        meaningEs: 'tetera',
        partOfSpeech: 'noun',
      });
      await created({ term: 'mug', meaningEs: 'taza', partOfSpeech: 'noun' });
      await dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on, first_seen_on, last_reviewed_at)
         VALUES ($1, $2, 1, '2026-12-11', '2026-12-10', now())`,
        [userId, word.id],
      );

      const after = (await http().get('/api/v1/topics').expect(200))
        .body as TopicDto[];
      expect(
        after.map(({ slug, name, totalWords, startedWords }) => ({
          slug,
          name,
          totalWords,
          startedWords,
        })),
      ).toEqual([
        {
          slug: 'my-words',
          name: 'Mis palabras',
          totalWords: 2,
          startedWords: 1,
        },
        { slug: 'travel', name: 'Viajes', totalWords: 3, startedWords: 0 },
        { slug: 'meetings', name: 'Reuniones', totalWords: 4, startedWords: 0 },
      ]);
    });

    it('GET /words incluye las propias con isMine y filtra por el tema "Mis palabras"', async () => {
      const word = await created({
        term: 'kettle',
        meaningEs: 'tetera',
        partOfSpeech: 'noun',
      });

      const all = (await http().get('/api/v1/words').expect(200))
        .body as WordPageDto;
      expect(all.total).toBe(8);
      expect(
        all.items.filter((item) => item.isMine).map((i) => i.term),
      ).toEqual(['kettle']);

      const mine = await http()
        .get('/api/v1/words')
        .query({ topicId: word.topic.id })
        .expect(200);
      expect(terms(mine.body)).toEqual(['kettle']);
    });
  });

  describe('aislamiento entre usuarios', () => {
    it('nadie ve, estudia ni toca las palabras propias de otro usuario', async () => {
      // B2: las 7 palabras de los fixtures (A2, B1, B2) estÃ¡n disponibles.
      await setUserLevel(dataSource, userId, 'B2');
      const mine = await created({
        term: 'kettle',
        meaningEs: 'tetera',
        partOfSpeech: 'noun',
      });
      // El otro usuario puede tener el mismo term y otras palabras.
      const theirs = await asOther(async () => [
        await created({
          term: 'kettle',
          meaningEs: 'hervidor',
          partOfSpeech: 'noun',
        }),
        await created({
          term: 'zebra',
          meaningEs: 'cebra',
          partOfSpeech: 'noun',
        }),
      ]);
      const theirIds = new Set(theirs.map((word) => word.id));

      const words = (
        await http().get('/api/v1/words').query({ pageSize: 100 }).expect(200)
      ).body as WordPageDto;
      expect(words.total).toBe(8);
      expect(words.items.some((item) => theirIds.has(item.id))).toBe(false);

      const myWords = (await http().get('/api/v1/my-words').expect(200))
        .body as WordPageDto;
      expect(myWords.items.map((item) => item.id)).toEqual([mine.id]);

      const topics = (await http().get('/api/v1/topics').expect(200))
        .body as TopicDto[];
      expect(topics.find((t) => t.slug === 'my-words')?.totalWords).toBe(1);

      const dashboard = (await http().get('/api/v1/dashboard').expect(200))
        .body as {
        vocabulary: { total: number };
        today: { unseenWords: number };
      };
      expect(dashboard.vocabulary.total).toBe(8);
      expect(dashboard.today.unseenWords).toBe(8);

      // Ni como palabra nueva ni como distractor en la sesión.
      const session = (await http().post('/api/v1/study-sessions').expect(201))
        .body as StudySessionDto;
      const [{ plan }] = await dataSource.query<{ plan: PlanItem[] }[]>(
        'SELECT plan FROM study_sessions WHERE id = $1',
        [session.id],
      );
      const used = plan.flatMap((item) => [
        item.wordId,
        ...(item.options ?? []).map((option) => option.wordId),
      ]);
      expect(used.some((id) => theirIds.has(id))).toBe(false);

      for (const id of theirIds) {
        await patch(id, { meaningEs: 'x' }).expect(404);
        await remove(id).expect(404);
      }

      // Y el otro usuario ve solo las suyas.
      const otherTopics = await asOther(
        async () =>
          (await http().get('/api/v1/topics').expect(200)).body as TopicDto[],
      );
      expect(otherTopics.find((t) => t.slug === 'my-words')?.totalWords).toBe(
        2,
      );
    });
  });

  describe('estudio', () => {
    it('las palabras propias nunca vistas van primero en las nuevas, aunque sean de otro nivel', async () => {
      await dataSource.query(
        'UPDATE users SET new_words_per_day = 1 WHERE id = $1',
        [userId],
      );
      const word = await created({
        term: 'kettle',
        meaningEs: 'tetera',
        partOfSpeech: 'noun',
        cefrLevel: 'C2',
      });

      const session = (await http().post('/api/v1/study-sessions').expect(201))
        .body as StudySessionDto;

      expect(session.exercises).toHaveLength(1);
      expect(session.exercises[0]).toMatchObject({
        type: 'choice',
        isNew: true,
        word: { id: word.id, term: 'kettle' },
        prompt: { exampleEn: null },
        presentation: { meaningEs: 'tetera', exampleEn: null, exampleEs: null },
      });
    });

    it('write sin ejemplo: pide escribir la palabra y la corrige contra term', async () => {
      const word = await created({
        term: 'Kettle',
        meaningEs: 'tetera',
        partOfSpeech: 'noun',
      });
      await dataSource.query(
        `INSERT INTO user_words (user_id, word_id, box, next_review_on, first_seen_on, last_reviewed_at)
         VALUES ($1, $2, 3, '2026-12-10', '2026-12-01', now())`,
        [userId, word.id],
      );
      await dataSource.query(
        'UPDATE users SET new_words_per_day = 0 WHERE id = $1',
        [userId],
      );

      const session = (await http().post('/api/v1/study-sessions').expect(201))
        .body as StudySessionDto;
      const exercise = session.exercises[0] as WriteExerciseDto;
      expect(session.exercises).toHaveLength(1);
      expect(exercise).toMatchObject({
        type: 'write',
        word: { id: word.id },
        prompt: {
          exampleEnWithBlank: null,
          meaningEs: 'tetera',
          instruction: 'Escribe en inglés: tetera',
        },
      });

      const response = await http()
        .post(`/api/v1/study-sessions/${session.id}/answers`)
        .send({ exerciseId: exercise.exerciseId, answer: ' kettle ' })
        .expect(201);
      expect(response.body).toMatchObject({
        isCorrect: true,
        correctAnswer: 'Kettle',
        word: { term: 'Kettle', exampleEn: null, exampleEs: null },
      });
    });
  });

  describe('DELETE /my-words/:id', () => {
    let word: WordDto;

    beforeEach(async () => {
      await dataSource.query(
        'UPDATE users SET new_words_per_day = 1 WHERE id = $1',
        [userId],
      );
      word = await created({
        term: 'kettle',
        meaningEs: 'tetera',
        partOfSpeech: 'noun',
      });
    });

    it('con la palabra en la sesión abierta responde 409 WORD_IN_USE; al completarla se borra y se conserva el historial', async () => {
      const session = (await http().post('/api/v1/study-sessions').expect(201))
        .body as StudySessionDto;
      const exercise = session.exercises[0];
      expect(exercise.word.id).toBe(word.id);

      const blocked = await remove(word.id).expect(409);
      expect(blocked.body).toEqual({
        statusCode: 409,
        code: 'WORD_IN_USE',
        message: 'Termina tu sesión o partida antes de borrar esta palabra.',
      });

      const [{ plan }] = await dataSource.query<{ plan: PlanItem[] }[]>(
        'SELECT plan FROM study_sessions WHERE id = $1',
        [session.id],
      );
      const optionId = plan[0].options!.find(
        (option) => option.wordId === word.id,
      )!.optionId;
      await http()
        .post(`/api/v1/study-sessions/${session.id}/answers`)
        .send({ exerciseId: exercise.exerciseId, answer: optionId })
        .expect(201);
      await http()
        .post(`/api/v1/study-sessions/${session.id}/complete`)
        .expect(200);

      await remove(word.id).expect(204);

      await expect(
        dataSource.query('SELECT id FROM words WHERE id = $1', [word.id]),
      ).resolves.toEqual([]);
      await expect(
        dataSource.query('SELECT id FROM user_words WHERE word_id = $1', [
          word.id,
        ]),
      ).resolves.toEqual([]);
      await expect(
        dataSource.query(
          'SELECT word_id, is_correct FROM attempts WHERE session_id = $1',
          [session.id],
        ),
      ).resolves.toEqual([{ word_id: null, is_correct: true }]);

      // La sesión completada se sigue pudiendo leer.
      const read = await http()
        .get(`/api/v1/study-sessions/${session.id}`)
        .expect(200);
      expect((read.body as StudySessionDto).exercises[0]).toMatchObject({
        word: { id: word.id, term: '(palabra borrada)' },
        result: { isCorrect: true },
      });
      await remove(word.id).expect(404);
    });

    it('como opción de la sesión abierta también está en uso', async () => {
      await dataSource.query(
        'UPDATE users SET new_words_per_day = 2 WHERE id = $1',
        [userId],
      );
      const session = (await http().post('/api/v1/study-sessions').expect(201))
        .body as StudySessionDto;
      const [{ plan }] = await dataSource.query<{ plan: PlanItem[] }[]>(
        'SELECT plan FROM study_sessions WHERE id = $1',
        [session.id],
      );
      const other = plan.find((item) => item.wordId !== word.id)!;
      // Se deja solo el ejercicio de otra palabra, con `kettle` de opción.
      const onlyOption: PlanItem = {
        ...other,
        options: [
          ...other.options!.slice(0, 3),
          { optionId: MISSING_ID, wordId: word.id },
        ],
      };
      await dataSource.query(
        'UPDATE study_sessions SET plan = $2 WHERE id = $1',
        [session.id, JSON.stringify([onlyOption])],
      );

      await remove(word.id).expect(409);
    });

    it('en el ejercicio vigente de la partida abierta responde 409; en una terminada no', async () => {
      const exercise: PlanItem = {
        exerciseId: MISSING_ID,
        wordId: word.id,
        type: 'write',
        isNew: false,
        isRetry: false,
        answered: false,
      };
      const [{ id: runId }] = await dataSource.query<{ id: string }[]>(
        `INSERT INTO survival_runs (user_id, status, lives, current_exercise, used_word_ids, started_at)
         VALUES ($1, 'open', 5, $2, ARRAY[$3]::uuid[], now()) RETURNING id`,
        [userId, JSON.stringify(exercise), word.id],
      );

      const response = await remove(word.id).expect(409);
      expect(response.body).toMatchObject({ code: 'WORD_IN_USE' });

      await dataSource.query(
        `UPDATE survival_runs SET status = 'finished', finished_reason = 'abandoned',
           current_exercise = NULL, finished_at = now() WHERE id = $1`,
        [runId],
      );
      await remove(word.id).expect(204);
    });

    it('la sesión abierta de otro usuario no la bloquea', async () => {
      await dataSource.query(
        `INSERT INTO study_sessions (user_id, status, plan, started_at)
         VALUES ($1, 'open', $2, now())`,
        [
          otherId,
          JSON.stringify([
            {
              exerciseId: MISSING_ID,
              wordId: word.id,
              type: 'write',
              isNew: false,
              isRetry: false,
              answered: false,
            },
          ]),
        ],
      );

      await remove(word.id).expect(204);
    });
  });

  it('el seed no toca las palabras propias ni las cuenta', async () => {
    const word = await created({
      term: 'postpone',
      meaningEs: 'aplazar',
      partOfSpeech: 'verb',
    });
    const before = await dataSource.query<unknown[]>(
      `SELECT id, term, meaning_es, updated_at FROM words WHERE source = 'user'`,
    );

    const summary = await runSeed(dataSource, {
      contentDir: FIXTURES,
      defaultUserId: userId,
    });

    expect(summary).toMatchObject({ topicsInDatabase: 2, wordsInDatabase: 7 });
    await expect(
      dataSource.query(
        `SELECT id, term, meaning_es, updated_at FROM words WHERE source = 'user'`,
      ),
    ).resolves.toEqual(before);
    expect(before).toEqual([
      expect.objectContaining({ id: word.id, meaning_es: 'aplazar' }),
    ]);
  });

  it('Swagger documenta /my-words y los DTO nuevos', async () => {
    const response = await http().get('/api/docs-json').expect(200);
    const document = response.body as {
      paths: Record<string, Record<string, unknown>>;
      components: {
        schemas: Record<
          string,
          {
            properties: Record<string, { nullable?: boolean }>;
            required?: string[];
          }
        >;
      };
    };

    expect(Object.keys(document.paths['/api/v1/my-words'])).toEqual(
      expect.arrayContaining(['get', 'post']),
    );
    expect(Object.keys(document.paths['/api/v1/my-words/{id}'])).toEqual(
      expect.arrayContaining(['patch', 'delete']),
    );
    const { schemas } = document.components;
    expect(schemas.CreateMyWordDto.required).toEqual(
      expect.arrayContaining(['term', 'meaningEs', 'partOfSpeech']),
    );
    expect(Object.keys(schemas.UpdateMyWordDto.properties)).toEqual(
      expect.arrayContaining(['term', 'exampleEn']),
    );
    expect(schemas.WordDto.properties.isMine).toBeDefined();
    expect(schemas.WordDto.properties.exampleEn.nullable).toBe(true);
    expect(schemas.WritePromptDto.properties.instruction.nullable).toBe(true);
    expect(schemas.WritePromptDto.properties.exampleEnWithBlank.nullable).toBe(
      true,
    );
  });
});
