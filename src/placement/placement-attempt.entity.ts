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
  PLACEMENT_APPLIED,
  PLACEMENT_ATTEMPT_STATUSES,
  type PlacementApplied,
  type PlacementAttemptItems,
  type PlacementAttemptKey,
  type PlacementAttemptResult,
  type PlacementAttemptStatus,
} from './placement-attempt.types.js';
import {
  PLACEMENT_BLOCKS,
  PLACEMENT_FORMS,
  type PlacementBlock,
  type PlacementForm,
} from './placement.enums.js';

/** Índice único parcial: a lo sumo un intento abierto por usuario. */
export const OPEN_PLACEMENT_ATTEMPT_INDEX =
  'placement_attempts_user_id_open_key';

/**
 * Intento del examen de nivel (fase 7, Parte B). Guarda los ítems servidos
 * por etapa (opciones barajadas con ids opacos) y, aparte, su clave de
 * corrección: ninguna de las dos se expone tal cual.
 */
@Entity('placement_attempts')
@Index(OPEN_PLACEMENT_ATTEMPT_INDEX, ['userId'], {
  unique: true,
  where: `"status" IN ('stage1', 'stage2')`,
})
@Index('placement_attempts_user_id_finished_at_idx', ['userId', 'finishedAt'])
export class PlacementAttempt {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'placement_attempts_pkey',
  })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'placement_attempts_user_id_fkey',
  })
  user: User;

  @Column({
    type: 'enum',
    enum: PLACEMENT_ATTEMPT_STATUSES,
    enumName: 'placement_attempt_status',
  })
  status: PlacementAttemptStatus;

  @Column({ type: 'enum', enum: PLACEMENT_FORMS, enumName: 'placement_form' })
  form: PlacementForm;

  /** Bloque de la etapa 2; nulo hasta terminar la etapa 1. */
  @Column({
    type: 'enum',
    enum: PLACEMENT_BLOCKS,
    enumName: 'placement_block',
    nullable: true,
  })
  route: PlacementBlock | null;

  /** `false`: sin voz en inglés, la escucha se cambió por lectura. */
  @Column({ type: 'boolean' })
  listeningIncluded: boolean;

  /** Autoevaluación "Puedo…" opcional (D6): se guarda, no enruta. */
  @Column({ type: 'jsonb', nullable: true })
  selfAssessment: string[] | null;

  @Column({ type: 'jsonb' })
  items: PlacementAttemptItems;

  /** Clave de corrección: nunca se expone. */
  @Column({ type: 'jsonb' })
  key: PlacementAttemptKey;

  /** Nulo hasta terminar. */
  @Column({ type: 'jsonb', nullable: true })
  result: PlacementAttemptResult | null;

  /** Nulo hasta que el usuario acepta o rechaza el resultado. */
  @Column({
    type: 'enum',
    enum: PLACEMENT_APPLIED,
    enumName: 'placement_applied',
    nullable: true,
  })
  applied: PlacementApplied | null;

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  stage2ServedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
