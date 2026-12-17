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

/** Puntos, nivel de juego y racha del usuario (spec 3.2). Una fila por usuario. */
@Entity('user_stats')
@Index('user_stats_user_id_key', ['userId'], { unique: true })
export class UserStats {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'user_stats_pkey',
  })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'user_stats_user_id_fkey',
  })
  user: User;

  @Column({ type: 'integer', default: 0 })
  totalPoints: number;

  /** `levelForPoints(totalPoints)`; se guarda para poder consultarlo. */
  @Column({ type: 'integer', default: 1 })
  gameLevel: number;

  /** Racha guardada; la que se muestra es `displayedStreak` (spec 4.7). */
  @Column({ type: 'integer', default: 0 })
  currentStreak: number;

  @Column({ type: 'integer', default: 0 })
  longestStreak: number;

  /** Último día (`YYYY-MM-DD`, zona del usuario) con una sesión completada. */
  @Column({ type: 'date', nullable: true })
  lastStudyOn: string | null;

  /**
   * Último día (`YYYY-MM-DD`, zona del usuario) en que se otorgó el bonus de
   * las metas del día (`gameConfig.dailyBonus`). Con la fila bloqueada, hace
   * el bonus idempotente: una sola vez por día.
   */
  @Column({ type: 'date', nullable: true })
  dailyBonusOn: string | null;

  /** Aciertos de la mejor partida de Supervivencia (fase 2, corte 6). */
  @Column({ type: 'integer', default: 0 })
  bestSurvivalScore: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
