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
import { User } from '../users/user.entity.js';
import { GrammarLesson } from './grammar-lesson.entity.js';
import {
  GRAMMAR_ATTEMPT_STATUSES,
  type GrammarAttemptStatus,
} from './grammar.enums.js';
import type { AttemptExercise } from './grammar.types.js';

/** Intento de una lección: se crea con los ejercicios y se envía una vez. */
@Entity('grammar_attempts')
@Index('grammar_attempts_user_id_idx', ['userId'])
export class GrammarAttempt {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'grammar_attempts_pkey',
  })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'grammar_attempts_user_id_fkey',
  })
  user: User;

  @Column({ type: 'uuid' })
  lessonId: string;

  @ManyToOne(() => GrammarLesson, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'lesson_id',
    foreignKeyConstraintName: 'grammar_attempts_lesson_id_fkey',
  })
  lesson: GrammarLesson;

  /**
   * Ejercicios servidos (barajados, con ids opacos) con las respuestas
   * correctas y, tras enviarlo, lo respondido: nunca se expone tal cual.
   */
  @Column({ type: 'jsonb' })
  exercises: AttemptExercise[];

  @Column({
    type: 'enum',
    enum: GRAMMAR_ATTEMPT_STATUSES,
    enumName: 'grammar_attempt_status',
  })
  status: GrammarAttemptStatus;

  /** Aciertos; null mientras está abierto. */
  @Column({ type: 'integer', nullable: true })
  score: number | null;

  @Column({ type: 'integer' })
  total: number;

  @Column({ type: 'integer', default: 0 })
  pointsAwarded: number;

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  submittedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
