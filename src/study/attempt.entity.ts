import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { ExerciseType } from '../common/game.config.js';
import { Word } from '../content/word.entity.js';
import { User } from '../users/user.entity.js';
import { StudySession } from './study-session.entity.js';
import { EXERCISE_TYPES } from './study.enums.js';

/**
 * Una respuesta (spec 3.2). Guarda además el desglose de puntos y el
 * movimiento de caja, para devolver el mismo resultado al leer la sesión.
 */
@Entity('attempts')
@Index('attempts_session_id_exercise_id_key', ['sessionId', 'exerciseId'], {
  unique: true,
})
export class Attempt {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'attempts_pkey' })
  id: string;

  @Column({ type: 'uuid' })
  sessionId: string;

  @ManyToOne(() => StudySession, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'session_id',
    foreignKeyConstraintName: 'attempts_session_id_fkey',
  })
  session: StudySession;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'attempts_user_id_fkey',
  })
  user: User;

  /**
   * Palabra respondida; nula si después se borró (una palabra propia): el
   * intento se conserva como historial.
   */
  @Column({ type: 'uuid', nullable: true })
  wordId: string | null;

  @ManyToOne(() => Word, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'word_id',
    foreignKeyConstraintName: 'attempts_word_id_fkey',
  })
  word: Word | null;

  /** Id del ejercicio dentro del plan de la sesión. */
  @Column({ type: 'uuid' })
  exerciseId: string;

  @Column({ type: 'enum', enum: EXERCISE_TYPES, enumName: 'exercise_type' })
  exerciseType: ExerciseType;

  @Column({ type: 'text' })
  answerGiven: string;

  @Column({ type: 'boolean' })
  isCorrect: boolean;

  @Column({ type: 'boolean' })
  isRetry: boolean;

  /** Puntos otorgados por esta respuesta, bonos incluidos. */
  @Column({ type: 'integer' })
  points: number;

  /** Parte de `points` que corresponde al bono de aciertos seguidos. */
  @Column({ type: 'integer' })
  streakBonus: number;

  /** Caja antes de responder; nula en una palabra nueva o en un reintento. */
  @Column({ type: 'integer', nullable: true })
  previousBox: number | null;

  /** Caja después de responder; nula en un reintento. */
  @Column({ type: 'integer', nullable: true })
  newBox: number | null;

  /** Próximo repaso fijado por esta respuesta; nulo en un reintento. */
  @Column({ type: 'date', nullable: true })
  nextReviewOn: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
