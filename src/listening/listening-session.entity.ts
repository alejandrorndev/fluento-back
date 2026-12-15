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
  LISTENING_SESSION_STATUSES,
  type ListeningSessionStatus,
} from './listening.enums.js';
import type { ListeningItemState } from './listening.types.js';

/**
 * Sesión de Escuchar (fase 4, corte 12). Un usuario tiene a lo sumo una
 * activa. Los contadores se fijan al completarla; mientras está activa, el
 * avance sale de `items`.
 */
@Entity('listening_sessions')
@Index('listening_sessions_user_id_active_key', ['userId'], {
  unique: true,
  where: `"status" = 'active'`,
})
@Index('listening_sessions_user_id_status_idx', ['userId', 'status'])
export class ListeningSession {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'listening_sessions_pkey',
  })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'listening_sessions_user_id_fkey',
  })
  user: User;

  @Column({
    type: 'enum',
    enum: LISTENING_SESSION_STATUSES,
    enumName: 'listening_session_status',
  })
  status: ListeningSessionStatus;

  /** Ítems con la respuesta correcta y lo respondido: nunca se exponen tal cual. */
  @Column({ type: 'jsonb' })
  items: ListeningItemState[];

  @Column({ type: 'integer' })
  itemCount: number;

  /** Ítems correctos (incluidos los `almost`); se fija al completar. */
  @Column({ type: 'integer', default: 0 })
  correctCount: number;

  /** Dictados correctos; se fija al completar. */
  @Column({ type: 'integer', default: 0 })
  dictationCorrect: number;

  /** Todos los ítems correctos; se fija al completar. */
  @Column({ type: 'boolean', default: false })
  perfect: boolean;

  /** Puntos sumados a `user_stats` al completar (con el bono). */
  @Column({ type: 'integer', default: 0 })
  points: number;

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
