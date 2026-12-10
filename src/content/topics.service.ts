import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { UserWord } from '../review/user-word.entity.js';
import type { TopicDto } from './dto/topic.dto.js';
import { Topic } from './topic.entity.js';

@Injectable()
export class TopicsService {
  constructor(
    @InjectRepository(Topic) private readonly topics: Repository<Topic>,
  ) {}

  /**
   * Todos los temas, por categoría (en el orden del enum) y nombre, con su
   * total de palabras y las que `userId` ya empezó.
   */
  async list(userId: string): Promise<TopicDto[]> {
    const rows = await this.topics
      .createQueryBuilder('topic')
      .leftJoin('topic.words', 'word')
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
      .orderBy('topic.category', 'ASC')
      .addOrderBy('topic.name', 'ASC')
      .getRawMany<TopicDto>();
    return rows;
  }

  /** `true` si existe un tema con ese id. */
  exists(id: string): Promise<boolean> {
    return this.topics.existsBy({ id });
  }
}
