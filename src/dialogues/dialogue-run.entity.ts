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
import { Dialogue } from './dialogue.entity.js';
import {
  DIALOGUE_RUN_STATUSES,
  type DialogueRunStatus,
} from './dialogues.enums.js';
import type { DialogueRunOption, DialogueRunTurn } from './dialogues.types.js';

/**
 * Partida de un diálogo: recorre el grafo en el servidor, un turno a la vez.
 * Un usuario tiene a lo sumo una activa por diálogo.
 */
@Entity('dialogue_runs')
@Index(
  'dialogue_runs_user_id_dialogue_id_active_key',
  ['userId', 'dialogueId'],
  {
    unique: true,
    where: `"status" = 'active'`,
  },
)
@Index('dialogue_runs_user_id_idx', ['userId'])
export class DialogueRun {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'dialogue_runs_pkey',
  })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'dialogue_runs_user_id_fkey',
  })
  user: User;

  @Column({ type: 'uuid' })
  dialogueId: string;

  @ManyToOne(() => Dialogue, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'dialogue_id',
    foreignKeyConstraintName: 'dialogue_runs_dialogue_id_fkey',
  })
  dialogue: Dialogue;

  @Column({
    type: 'enum',
    enum: DIALOGUE_RUN_STATUSES,
    enumName: 'dialogue_run_status',
  })
  status: DialogueRunStatus;

  /** Nodo en el que va la partida; el final, si se completó. */
  @Column({ type: 'text' })
  currentNode: string;

  /** Turnos jugados, en orden. */
  @Column({ type: 'jsonb', default: () => `'[]'` })
  turns: DialogueRunTurn[];

  /** Ids opacos de las opciones del nodo actual; vacío si ya no hay turno. */
  @Column({ type: 'jsonb', default: () => `'[]'` })
  options: DialogueRunOption[];

  /** Puntos de los turnos (sin el bono). */
  @Column({ type: 'integer', default: 0 })
  points: number;

  /** Estrellas (1–3) al completarla; null mientras no se completa. */
  @Column({ type: 'integer', nullable: true })
  stars: number | null;

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
