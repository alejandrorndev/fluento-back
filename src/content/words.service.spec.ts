import { jest } from '@jest/globals';
import type { Repository } from 'typeorm';
import type { UserWord } from '../review/user-word.entity.js';
import type { TopicsService } from './topics.service.js';
import type { Word } from './word.entity.js';
import { toWordDto, WordsService } from './words.service.js';

const TOPIC_ID = '6f1c2a51-4a43-4f39-9a52-2a7a2f3d0c11';

const word = {
  id: 'w-1',
  term: 'postpone',
  meaningEs: 'posponer',
  exampleEn: 'We had to {{postpone}} the meeting.',
  exampleEs: 'Tuvimos que posponer la reunión.',
  partOfSpeech: 'verb',
  cefrLevel: 'B1',
  topicId: TOPIC_ID,
  topic: { id: TOPIC_ID, slug: 'meetings', name: 'Reuniones' },
  source: 'seed',
} as Word;

describe('toWordDto', () => {
  it('devuelve exampleEn sin las llaves, el tema resumido y progress null si nunca se estudió', () => {
    expect(toWordDto(word, null, 'B1')).toEqual({
      id: 'w-1',
      term: 'postpone',
      meaningEs: 'posponer',
      exampleEn: 'We had to postpone the meeting.',
      exampleEs: 'Tuvimos que posponer la reunión.',
      partOfSpeech: 'verb',
      cefrLevel: 'B1',
      levelState: 'available',
      topic: { id: TOPIC_ID, slug: 'meetings', name: 'Reuniones' },
      isMine: false,
      progress: null,
    });
  });

  it('una palabra propia sin ejemplo: isMine true y ejemplos null', () => {
    const own = {
      ...word,
      exampleEn: null,
      exampleEs: null,
      source: 'user',
    } as Word;
    expect(toWordDto(own, null, 'B1')).toMatchObject({
      exampleEn: null,
      exampleEs: null,
      isMine: true,
    });
  });

  it('incluye el progreso de la fila de user_words', () => {
    const userWord = {
      wordId: 'w-1',
      box: 3,
      nextReviewOn: '2026-12-14',
      correctCount: 2,
      wrongCount: 1,
      firstSeenOn: '2026-12-01',
    } as UserWord;
    expect(toWordDto(word, userWord, 'B1').progress).toEqual({
      box: 3,
      nextReviewOn: '2026-12-14',
      correctCount: 2,
      wrongCount: 1,
    });
  });
});

describe('toWordDto · levelState', () => {
  it.each([
    ['B1', 'available'],
    ['B2', 'available'],
    ['A2', 'challenge'],
    ['A1', 'locked'],
  ] as const)(
    'una palabra B1 del seed para un usuario %s es %s',
    (userLevel, expected) => {
      expect(toWordDto(word, null, userLevel).levelState).toBe(expected);
    },
  );

  it('una palabra propia siempre es available, aunque esté por encima', () => {
    const own = { ...word, source: 'user', cefrLevel: 'C1' } as Word;
    expect(toWordDto(own, null, 'A1').levelState).toBe('available');
  });
});

/** Query builder falso que registra los `andWhere` y devuelve `rows`. */
function fakeBuilder(rows: Word[] = []) {
  const wheres: { sql: string; params?: Record<string, unknown> }[] = [];
  const builder = {
    innerJoinAndSelect: () => builder,
    leftJoin: () => builder,
    andWhere: (sql: string, params?: Record<string, unknown>) => {
      wheres.push({ sql, params });
      return builder;
    },
    orderBy: () => builder,
    addOrderBy: () => builder,
    offset: () => builder,
    limit: () => builder,
    getManyAndCount: () => Promise.resolve([rows, rows.length]),
  };
  return { builder, wheres };
}

function serviceWith(rows: Word[] = []) {
  const { builder, wheres } = fakeBuilder(rows);
  const words = {
    createQueryBuilder: () => builder,
  } as unknown as Repository<Word>;
  const userWords = {
    findBy: () => Promise.resolve([]),
  } as unknown as Repository<UserWord>;
  const topics = {
    exists: () => Promise.resolve(true),
  } as unknown as TopicsService;
  return { service: new WordsService(words, userWords, topics), wheres };
}

const A2_USER = { id: 'u-1', cefrLevel: 'A2' } as const;

describe('WordsService.list · scope', () => {
  it('sin scope (all) solo filtra por visibilidad', async () => {
    const { service, wheres } = serviceWith();
    await service.list(A2_USER, { page: 1, pageSize: 20 });

    expect(wheres).toHaveLength(1);
    expect(wheres[0].params).toEqual({ visibleToUserId: 'u-1' });
  });

  it('scope=mine agrega la condición de disponibles con los niveles del usuario', async () => {
    const { service, wheres } = serviceWith();
    await service.list(A2_USER, { page: 1, pageSize: 20, scope: 'mine' });

    expect(wheres[1].params).toEqual({
      availableToUserId: 'u-1',
      availableLevels: ['A1', 'A2'],
    });
  });

  it('scope=paused pide empezadas que no entran en el repaso (ni disponibles, ni propias, ni del nivel reto)', async () => {
    const { service, wheres } = serviceWith();
    await service.list(A2_USER, { page: 1, pageSize: 20, scope: 'paused' });

    expect(wheres[1].sql).toContain('userWord.id IS NOT NULL AND NOT (');
    expect(wheres[1].sql).toContain(
      "word.source = 'seed' AND word.cefrLevel = :reviewChallengeLevel",
    );
    expect(wheres[1].params).toEqual({
      availableToUserId: 'u-1',
      availableLevels: ['A1', 'A2'],
      reviewChallengeLevel: 'B1',
    });
  });

  it('scope convive con cefrLevel exacto (intersección)', async () => {
    const { service, wheres } = serviceWith();
    await service.list(A2_USER, {
      page: 1,
      pageSize: 20,
      scope: 'paused',
      cefrLevel: 'B1',
    });

    expect(wheres.map((where) => where.params)).toEqual([
      { visibleToUserId: 'u-1' },
      {
        availableToUserId: 'u-1',
        availableLevels: ['A1', 'A2'],
        reviewChallengeLevel: 'B1',
      },
      { cefrLevel: 'B1' },
    ]);
  });

  it('cada palabra trae levelState según el nivel del usuario', async () => {
    const { service } = serviceWith([word]);
    const pageDto = await service.list(A2_USER, { page: 1, pageSize: 20 });

    expect(pageDto.items[0].levelState).toBe('challenge');
  });
});

describe('WordsService', () => {
  it('responde 404 TOPIC_NOT_FOUND si el tema no existe, sin consultar las palabras', async () => {
    const createQueryBuilder = jest.fn();
    const words = { createQueryBuilder } as unknown as Repository<Word>;
    const topics = {
      exists: () => Promise.resolve(false),
    } as unknown as TopicsService;
    const service = new WordsService(words, {} as Repository<UserWord>, topics);

    await expect(
      service.list(A2_USER, { topicId: TOPIC_ID, page: 1, pageSize: 20 }),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'TOPIC_NOT_FOUND',
      message: 'El tema no existe.',
    });
    expect(createQueryBuilder).not.toHaveBeenCalled();
  });
});
