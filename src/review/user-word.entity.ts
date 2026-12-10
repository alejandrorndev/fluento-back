import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Word } from '../content/word.entity.js';
import { User } from '../users/user.entity.js';

/**
 * Estado del usuario con una palabra (spec 3.2). La fila se crea la primera
 * vez que el usuario responde un ejercicio de esa palabra.
 */
@Entity('user_words')
@Index('user_words_user_id_word_id_key', ['userId', 'wordId'], {
  unique: true,
})
@Index('user_words_user_id_next_review_on_idx', ['userId', 'nextReviewOn'])
@Check('user_words_box_check', '"box" BETWEEN 1 AND 5')
export class UserWord {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'user_words_pkey',
  })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'user_words_user_id_fkey',
  })
  user: User;

  @Column({ type: 'uuid' })
  wordId: string;

  @ManyToOne(() => Word, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'word_id',
    foreignKeyConstraintName: 'user_words_word_id_fkey',
  })
  word: Word;

  /** Caja de Leitner, 1–5. */
  @Column({ type: 'integer' })
  box: number;

  /** Día (`YYYY-MM-DD`, en la zona del usuario) en que la palabra vuelve. */
  @Column({ type: 'date' })
  nextReviewOn: string;

  @Column({ type: 'integer', default: 0 })
  correctCount: number;

  @Column({ type: 'integer', default: 0 })
  wrongCount: number;

  /** Día del primer intento; cuenta para el cupo diario de palabras nuevas. */
  @Column({ type: 'date' })
  firstSeenOn: string;

  @Column({ type: 'timestamptz' })
  lastReviewedAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
