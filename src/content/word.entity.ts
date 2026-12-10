import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CEFR_LEVELS, type CefrLevel } from '../common/cefr-level.js';
import { User } from '../users/user.entity.js';
import {
  PARTS_OF_SPEECH,
  type PartOfSpeech,
  WORD_SOURCES,
  type WordSource,
} from './content.enums.js';
import { Topic } from './topic.entity.js';

@Entity('words')
@Index('words_term_topic_id_key', ['term', 'topicId'], { unique: true })
export class Word {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'words_pkey' })
  id: string;

  /** Palabra o expresión en inglés, en forma base. */
  @Column({ type: 'text' })
  term: string;

  @Column({ type: 'text' })
  meaningEs: string;

  /** Frase de ejemplo; la forma usada va marcada con `{{…}}`. */
  @Column({ type: 'text' })
  exampleEn: string;

  @Column({ type: 'text' })
  exampleEs: string;

  @Column({ type: 'enum', enum: PARTS_OF_SPEECH, enumName: 'part_of_speech' })
  partOfSpeech: PartOfSpeech;

  @Column({ type: 'enum', enum: CEFR_LEVELS, enumName: 'cefr_level' })
  cefrLevel: CefrLevel;

  @Column({ type: 'uuid' })
  topicId: string;

  @ManyToOne(() => Topic, (topic) => topic.words, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'topic_id',
    foreignKeyConstraintName: 'words_topic_id_fkey',
  })
  topic: Topic;

  @Column({ type: 'enum', enum: WORD_SOURCES, enumName: 'word_source' })
  source: WordSource;

  /** Usuario que creó la palabra; nulo para el contenido del seed. */
  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'created_by',
    foreignKeyConstraintName: 'words_created_by_fkey',
  })
  createdBy: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
