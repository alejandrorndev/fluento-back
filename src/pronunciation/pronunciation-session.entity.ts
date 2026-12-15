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
import {
  PRONUNCIATION_SESSION_STATUSES,
  type PronunciationSessionStatus,
} from './pronunciation.enums.js';
import type { PronunciationItemState } from './pronunciation.types.js';

/**
 * Sesión de pronunciación (fase 4, corte 13): 8 ítems con hasta 3 intentos
 * cada uno. Un usuario tiene a lo sumo una activa.
 */
@Entity('pronunciation_sessions')
@Index('pronunciation_sessions_user_id_active_key', ['userId'], {
  unique: true,
  where: `"status" = 'active'`,
})
@Index('pronunciation_sessions_user_id_status_idx', ['userId', 'status'])
@Index('pronunciation_sessions_user_id_completed_on_idx', [
  'userId',
  'completedOn',
])
export class PronunciationSession {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'pronunciation_sessions_pkey',
  })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'pronunciation_sessions_user_id_fkey',
  })
  user: User;

  @Column({
    type: 'enum',
    enum: PRONUNCIATION_SESSION_STATUSES,
    enumName: 'pronunciation_session_status',
  })
  status: PronunciationSessionStatus;

  /** Ítems con su avance, en orden. */
  @Column({ type: 'jsonb' })
  items: PronunciationItemState[];

  /** Ítems con mejor calidad `excellent` (al completar). */
  @Column({ type: 'integer', default: 0 })
  excellentCount: number;

  /** Puntos ganados antes del tope diario. */
  @Column({ type: 'integer', default: 0 })
  pointsEarned: number;

  /** Puntos sumados a `user_stats` (tras el tope diario). */
  @Column({ type: 'integer', default: 0 })
  pointsAwarded: number;

  /** Al completar, lo otorgado hoy llegó al tope diario. */
  @Column({ type: 'boolean', default: false })
  capReached: boolean;

  /** Día local del usuario en que se completó (para el tope diario). */
  @Column({ type: 'date', nullable: true })
  completedOn: string | null;

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  /** Cuándo se completó o se abandonó. */
  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
