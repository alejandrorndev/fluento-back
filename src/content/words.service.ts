import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { FindOptionsWhere, Repository } from 'typeorm';
import { AppError, ErrorCode } from '../common/errors/app-error.js';
import type { ListWordsQueryDto } from './dto/list-words-query.dto.js';
import type { WordDto, WordPageDto } from './dto/word.dto.js';
import { stripMarkers } from './example-text.js';
import { TopicsService } from './topics.service.js';
import { Word } from './word.entity.js';

@Injectable()
export class WordsService {
  constructor(
    @InjectRepository(Word) private readonly words: Repository<Word>,
    private readonly topics: TopicsService,
  ) {}

  /** Palabras filtradas por tema y nivel, ordenadas por `term`. */
  async list(query: ListWordsQueryDto): Promise<WordPageDto> {
    const { topicId, cefrLevel, page, pageSize } = query;
    if (topicId && !(await this.topics.exists(topicId))) {
      throw new AppError(
        HttpStatus.NOT_FOUND,
        ErrorCode.TOPIC_NOT_FOUND,
        'El tema no existe.',
      );
    }

    // TypeORM rechaza `undefined` en `where`: solo van los filtros presentes.
    const where: FindOptionsWhere<Word> = {};
    if (topicId) {
      where.topicId = topicId;
    }
    if (cefrLevel) {
      where.cefrLevel = cefrLevel;
    }

    const [words, total] = await this.words.findAndCount({
      where,
      relations: { topic: true },
      order: { term: 'ASC', id: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    return { items: words.map(toWordDto), total, page, pageSize };
  }
}

export function toWordDto(word: Word): WordDto {
  return {
    id: word.id,
    term: word.term,
    meaningEs: word.meaningEs,
    exampleEn: stripMarkers(word.exampleEn),
    partOfSpeech: word.partOfSpeech,
    cefrLevel: word.cefrLevel,
    topic: { id: word.topic.id, slug: word.topic.slug, name: word.topic.name },
  };
}
