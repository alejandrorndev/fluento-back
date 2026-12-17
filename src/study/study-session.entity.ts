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
import { Topic } from '../content/topic.entity.js';
import { User } from '../users/user.entity.js';
import type { SessionSummaryDto } from './dto/study-session.dto.js';
import type { PlanItem } from './session-plan.js';
import { SESSION_STATUSES, type SessionStatus } from './study.enums.js';

/**
 * Resumen tal como se guarda en `summary`. Los guardados antes del corte 5 no
 * tienen `isNewStreakRecord`.
 */
export type StoredSessionSummary = Omit<
  SessionSummaryDto,
  'isNewStreakRecord'
> & { isNewStreakRecord?: boolean };

/** Sesión de estudio (spec 3.2). Un usuario tiene a lo sumo una abierta. */
@Entity('study_sessions')
@Index('study_sessions_user_id_open_key', ['userId'], {
  unique: true,
  where: `"status" = 'open'`,
})
/** Sesiones completadas en un día (metas del día del panel, inicio H). */
@Index('study_sessions_user_id_completed_at_idx', ['userId', 'completedAt'])
export class StudySession {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'study_sessions_pkey',
  })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'study_sessions_user_id_fkey',
  })
  user: User;

  /** Tema elegido para las palabras nuevas; nulo si se estudia de todos. */
  @Column({ type: 'uuid', nullable: true })
  topicId: string | null;

  @ManyToOne(() => Topic, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'topic_id',
    foreignKeyConstraintName: 'study_sessions_topic_id_fkey',
  })
  topic: Topic | null;

  @Column({ type: 'enum', enum: SESSION_STATUSES, enumName: 'session_status' })
  status: SessionStatus;

  /** Ejercicios en orden; los reintentos se agregan al final. */
  @Column({ type: 'jsonb' })
  plan: PlanItem[];

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  /** Puntos de la sesión, incluido el bono diario. */
  @Column({ type: 'integer', default: 0 })
  pointsEarned: number;

  /** Bono de primera sesión del día (spec 4.5): 30 o 0. */
  @Column({ type: 'integer', default: 0 })
  dailyBonus: number;

  /** Aciertos y fallos sin contar reintentos. */
  @Column({ type: 'integer', default: 0 })
  correctCount: number;

  @Column({ type: 'integer', default: 0 })
  wrongCount: number;

  /** Aciertos seguidos en la sesión, para el bono (spec 4.5). */
  @Column({ type: 'integer', default: 0 })
  consecutiveCorrect: number;

  /**
   * Resumen guardado al completar, para devolver siempre el mismo. Nulo en
   * una sesión abierta (y en las completadas antes del corte 4).
   */
  @Column({ type: 'jsonb', nullable: true })
  summary: StoredSessionSummary | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
