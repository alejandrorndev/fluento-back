import { jest } from '@jest/globals';
import type { Repository } from 'typeorm';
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
} as Word;

describe('toWordDto', () => {
  it('devuelve exampleEn sin las llaves y el tema resumido', () => {
    expect(toWordDto(word)).toEqual({
      id: 'w-1',
      term: 'postpone',
      meaningEs: 'posponer',
      exampleEn: 'We had to postpone the meeting.',
      partOfSpeech: 'verb',
      cefrLevel: 'B1',
      topic: { id: TOPIC_ID, slug: 'meetings', name: 'Reuniones' },
    });
  });
});

describe('WordsService', () => {
  function createService(topicExists: boolean) {
    const findAndCount = jest.fn(() => Promise.resolve([[word], 21]));
    const words = { findAndCount } as unknown as Repository<Word>;
    const topics = {
      exists: () => Promise.resolve(topicExists),
    } as unknown as TopicsService;
    return { service: new WordsService(words, topics), findAndCount };
  }

  it('pagina, filtra y ordena por term', async () => {
    const { service, findAndCount } = createService(true);

    const page = await service.list({
      topicId: TOPIC_ID,
      cefrLevel: 'B1',
      page: 2,
      pageSize: 20,
    });

    expect(page).toMatchObject({ total: 21, page: 2, pageSize: 20 });
    expect(page.items).toHaveLength(1);
    expect(findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { topicId: TOPIC_ID, cefrLevel: 'B1' },
        order: { term: 'ASC', id: 'ASC' },
        skip: 20,
        take: 20,
      }),
    );
  });

  it('sin filtros no restringe la consulta', async () => {
    const { service, findAndCount } = createService(true);

    await service.list({ page: 1, pageSize: 20 });

    expect(findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({ where: {}, skip: 0, take: 20 }),
    );
  });

  it('responde 404 TOPIC_NOT_FOUND si el tema no existe', async () => {
    const { service, findAndCount } = createService(false);

    await expect(
      service.list({ topicId: TOPIC_ID, page: 1, pageSize: 20 }),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'TOPIC_NOT_FOUND',
      message: 'El tema no existe.',
    });
    expect(findAndCount).not.toHaveBeenCalled();
  });
});
