import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { UserWord } from '../review/user-word.entity.js';
import type { TopicDto } from './dto/topic.dto.js';
import { MY_WORDS_TOPIC } from './my-words.rules.js';
import { Topic } from './topic.entity.js';
import { visibleWordsCondition } from './word-visibility.js';

@Injectable()
export class TopicsService {
  constructor(
    @InjectRepository(Topic) private readonly topics: Repository<Topic>,
  ) {}

  /**
   * Temas con el total de palabras que ve `userId` (las del seed y las suyas)
   * y las que ya empezó. "Mis palabras" va primero, y solo si el usuario tiene
   * alguna palabra propia; los demás, por categoría (en el orden del enum) y
   * nombre.
   */
  async list(userId: string): Promise<TopicDto[]> {
    const rows = await this.topics
      .createQueryBuilder('topic')
      .leftJoin('topic.words', 'word', visibleWordsCondition('word'), {
        visibleToUserId: userId,
      })
      .leftJoin(
        UserWord,
        'userWord',
        'userWord.wordId = word.id AND userWord.userId = :userId',
        { userId },
      )
      .select([
        'topic.id AS id',
        'topic.slug AS slug',
        'topic.name AS name',
        'topic.category AS category',
      ])
      .addSelect('COUNT(word.id)::int', 'totalWords')
      .addSelect('COUNT(userWord.id)::int', 'startedWords')
      .groupBy('topic.id')
      .having('topic.slug <> :myWords OR COUNT(word.id) > 0', {
        myWords: MY_WORDS_TOPIC.slug,
      })
      .orderBy('CASE WHEN topic.slug = :myWords THEN 0 ELSE 1 END', 'ASC')
      .addOrderBy('topic.category', 'ASC')
      .addOrderBy('topic.name', 'ASC')
      .getRawMany<TopicDto>();
    return rows;
  }

  /** `true` si existe un tema con ese id. */
  exists(id: string): Promise<boolean> {
    return this.topics.existsBy({ id });
  }
}
