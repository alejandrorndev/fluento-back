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
import type { PlanItem } from '../study/session-plan.js';
import { User } from '../users/user.entity.js';
import {
  SURVIVAL_FINISHED_REASONS,
  SURVIVAL_RUN_STATUSES,
  type SurvivalFinishedReason,
  type SurvivalRunStatus,
} from './survival.enums.js';

/**
 * Partida de Supervivencia (fase 2, corte 6). Un usuario tiene a lo sumo una
 * abierta.
 */
@Entity('survival_runs')
@Index('survival_runs_user_id_open_key', ['userId'], {
  unique: true,
  where: `"status" = 'open'`,
})
export class SurvivalRun {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'survival_runs_pkey',
  })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'survival_runs_user_id_fkey',
  })
  user: User;

  @Column({
    type: 'enum',
    enum: SURVIVAL_RUN_STATUSES,
    enumName: 'survival_run_status',
  })
  status: SurvivalRunStatus;

  /** Nulo mientras la partida está abierta. */
  @Column({
    type: 'enum',
    enum: SURVIVAL_FINISHED_REASONS,
    enumName: 'survival_finished_reason',
    nullable: true,
  })
  finishedReason: SurvivalFinishedReason | null;

  @Column({ type: 'integer' })
  lives: number;

  /** Aciertos de la partida. */
  @Column({ type: 'integer', default: 0 })
  score: number;

  /**
   * Ejercicio vigente, con la palabra y las opciones (es decir, con la
   * respuesta): nunca se expone tal cual. Nulo si la partida terminó.
   */
  @Column({ type: 'jsonb', nullable: true })
  currentExercise: PlanItem | null;

  /** Palabras que ya salieron en la partida (incluida la vigente). */
  @Column({ type: 'uuid', array: true, default: () => "'{}'" })
  usedWordIds: string[];

  /** Puntos sumados a `user_stats` al terminar; 0 mientras está abierta. */
  @Column({ type: 'integer', default: 0 })
  pointsAwarded: number;

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
