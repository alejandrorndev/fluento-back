import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { TOPIC_CATEGORIES, type TopicCategory } from './content.enums.js';
import type { Word } from './word.entity.js';

@Entity('topics')
export class Topic {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'topics_pkey' })
  id: string;

  /** Identificador estable del tema, p. ej. `meetings`. */
  @Index('topics_slug_key', { unique: true })
  @Column({ type: 'text' })
  slug: string;

  /** Nombre en español. */
  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'enum', enum: TOPIC_CATEGORIES, enumName: 'topic_category' })
  category: TopicCategory;

  @OneToMany('Word', (word: Word) => word.topic)
  words: Word[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
