import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import type { CefrLevel } from '../common/cefr-level.js';
import { AppError, ErrorCode } from '../common/errors/app-error.js';
import { wordLevelState } from '../common/level-window.js';
import {
  reviewableWordsCondition,
  reviewableWordsParams,
} from '../review/review.service.js';
import { UserWord } from '../review/user-word.entity.js';
import type { User } from '../users/user.entity.js';
import type { ListWordsQueryDto } from './dto/list-words-query.dto.js';
import type { WordDto, WordPageDto } from './dto/word.dto.js';
import { stripMarkers } from './example-text.js';
import { TopicsService } from './topics.service.js';
import { Word } from './word.entity.js';
import {
  visibleWordsWhere,
  whereAvailableTo,
  whereVisibleTo,
} from './word-visibility.js';

@Injectable()
export class WordsService {
  constructor(
    @InjectRepository(Word) private readonly words: Repository<Word>,
    @InjectRepository(UserWord)
    private readonly userWords: Repository<UserWord>,
    private readonly topics: TopicsService,
  ) {}

  /**
   * Palabras que ve el usuario (las del seed y las suyas), filtradas por
   * alcance (`scope`, según su nivel), tema, nivel exacto y caja, ordenadas por
   * `term`, con su progreso y su `levelState` en cada una. Con `onlyMine`,
   * solo sus palabras propias.
   */
  async list(
    user: Pick<User, 'id' | 'cefrLevel'>,
    query: ListWordsQueryDto,
    { onlyMine = false }: { onlyMine?: boolean } = {},
  ): Promise<WordPageDto> {
    const { id: userId, cefrLevel: userLevel } = user;
    const { topicId, cefrLevel, box, page, pageSize, scope = 'all' } = query;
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
    if (onlyMine) {
      builder.andWhere("word.source = 'user' AND word.createdById = :ownerId", {
        ownerId: userId,
      });
    } else {
      whereVisibleTo(builder, 'word', userId);
    }
    if (scope === 'mine') {
      whereAvailableTo(builder, 'word', userId, userLevel);
    } else if (scope === 'paused') {
      // Empezadas que no entran en el repaso: dos o más niveles por encima
      // (las del nivel reto siguen en el repaso). Las propias nunca se
      // pausan. Misma condición que `today.pausedWords` del panel.
      builder.andWhere(
        `userWord.id IS NOT NULL AND NOT ${reviewableWordsCondition('word', userLevel)}`,
        reviewableWordsParams(userId, userLevel),
      );
    }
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
        toWordDto(word, progress.get(word.id) ?? null, userLevel),
      ),
      total,
      page,
      pageSize,
    };
  }

  /** Total de palabras que ve `userId`: las del seed y las suyas. */
  count(userId: string): Promise<number> {
    return this.words.countBy(visibleWordsWhere(userId));
  }

  /** Progreso de `userId` en cada una de `wordIds`. */
  async progressByWord(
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

export function toWordDto(
  word: Word,
  progress: UserWord | null,
  userLevel: CefrLevel,
): WordDto {
  return {
    id: word.id,
    term: word.term,
    meaningEs: word.meaningEs,
    exampleEn: word.exampleEn === null ? null : stripMarkers(word.exampleEn),
    exampleEs: word.exampleEs,
    partOfSpeech: word.partOfSpeech,
    cefrLevel: word.cefrLevel,
    levelState: wordLevelState(word, userLevel),
    topic: { id: word.topic.id, slug: word.topic.slug, name: word.topic.name },
    // Un usuario solo ve sus propias palabras `user`, nunca las de otro.
    isMine: word.source === 'user',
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
