import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { AppError, ErrorCode } from '../common/errors/app-error.js';
import { UserWord } from '../review/user-word.entity.js';
import type { ListWordsQueryDto } from './dto/list-words-query.dto.js';
import type { WordDto, WordPageDto } from './dto/word.dto.js';
import { stripMarkers } from './example-text.js';
import { TopicsService } from './topics.service.js';
import { Word } from './word.entity.js';

@Injectable()
export class WordsService {
  constructor(
    @InjectRepository(Word) private readonly words: Repository<Word>,
    @InjectRepository(UserWord)
    private readonly userWords: Repository<UserWord>,
    private readonly topics: TopicsService,
  ) {}

  /**
   * Palabras filtradas por tema, nivel y caja, ordenadas por `term`, con el
   * progreso de `userId` en cada una.
   */
  async list(userId: string, query: ListWordsQueryDto): Promise<WordPageDto> {
    const { topicId, cefrLevel, box, page, pageSize } = query;
    if (topicId && !(await this.topics.exists(topicId))) {
      throw new AppError(
        HttpStatus.NOT_FOUND,
        ErrorCode.TOPIC_NOT_FOUND,
        'El tema no existe.',
      );
    }

    // Solo van los filtros presentes. La unión con `user_words` es de a lo
    // sumo una fila por palabra (índice único por usuario y palabra).
    const builder = this.words
      .createQueryBuilder('word')
      .innerJoinAndSelect('word.topic', 'topic')
      .leftJoin(
        UserWord,
        'userWord',
        'userWord.wordId = word.id AND userWord.userId = :userId',
        { userId },
      );
    if (topicId) {
      builder.andWhere('word.topicId = :topicId', { topicId });
    }
    if (cefrLevel) {
      builder.andWhere('word.cefrLevel = :cefrLevel', { cefrLevel });
    }
    if (box === 'new') {
      builder.andWhere('userWord.id IS NULL');
    } else if (box) {
      builder.andWhere('userWord.box = :box', { box: Number(box) });
    }

    const [words, total] = await builder
      .orderBy('word.term', 'ASC')
      .addOrderBy('word.id', 'ASC')
      .offset((page - 1) * pageSize)
      .limit(pageSize)
      .getManyAndCount();

    const progress = await this.progressByWord(
      userId,
      words.map((word) => word.id),
    );
    return {
      items: words.map((word) =>
        toWordDto(word, progress.get(word.id) ?? null),
      ),
      total,
      page,
      pageSize,
    };
  }

  /** Total de palabras del contenido. */
  count(): Promise<number> {
    return this.words.count();
  }

  private async progressByWord(
    userId: string,
    wordIds: string[],
  ): Promise<Map<string, UserWord>> {
    if (wordIds.length === 0) {
      return new Map();
    }
    const rows = await this.userWords.findBy({ userId, wordId: In(wordIds) });
    return new Map(rows.map((row) => [row.wordId, row]));
  }
}

export function toWordDto(word: Word, progress: UserWord | null): WordDto {
  return {
    id: word.id,
    term: word.term,
    meaningEs: word.meaningEs,
    exampleEn: stripMarkers(word.exampleEn),
    partOfSpeech: word.partOfSpeech,
    cefrLevel: word.cefrLevel,
    topic: { id: word.topic.id, slug: word.topic.slug, name: word.topic.name },
    progress: progress
      ? {
          box: progress.box,
          nextReviewOn: progress.nextReviewOn,
          correctCount: progress.correctCount,
          wrongCount: progress.wrongCount,
        }
      : null,
  };
}
