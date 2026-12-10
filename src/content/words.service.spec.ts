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
    expect(toWordDto(word, null)).toEqual({
      id: 'w-1',
      term: 'postpone',
      meaningEs: 'posponer',
      exampleEn: 'We had to postpone the meeting.',
      exampleEs: 'Tuvimos que posponer la reunión.',
      partOfSpeech: 'verb',
      cefrLevel: 'B1',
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
    expect(toWordDto(own, null)).toMatchObject({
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
    expect(toWordDto(word, userWord).progress).toEqual({
      box: 3,
      nextReviewOn: '2026-12-14',
      correctCount: 2,
      wrongCount: 1,
    });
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
      service.list('u-1', { topicId: TOPIC_ID, page: 1, pageSize: 20 }),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'TOPIC_NOT_FOUND',
      message: 'El tema no existe.',
    });
    expect(createQueryBuilder).not.toHaveBeenCalled();
  });
});
