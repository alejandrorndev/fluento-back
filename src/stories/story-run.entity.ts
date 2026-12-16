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
import { STORY_RUN_STATUSES, type StoryRunStatus } from './stories.enums.js';
import type { StoryRunOptions } from './stories.types.js';
import { Story } from './story.entity.js';

/**
 * Lectura de una historia: recorre el grafo en el servidor, un nodo a la vez.
 * Un usuario tiene a lo sumo una activa por historia.
 */
@Entity('story_runs')
@Index('story_runs_user_id_story_id_active_key', ['userId', 'storyId'], {
  unique: true,
  where: `"status" = 'active'`,
})
@Index('story_runs_user_id_idx', ['userId'])
export class StoryRun {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'story_runs_pkey',
  })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'story_runs_user_id_fkey',
  })
  user: User;

  @Column({ type: 'uuid' })
  storyId: string;

  @ManyToOne(() => Story, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'story_id',
    foreignKeyConstraintName: 'story_runs_story_id_fkey',
  })
  story: Story;

  @Column({
    type: 'enum',
    enum: STORY_RUN_STATUSES,
    enumName: 'story_run_status',
  })
  status: StoryRunStatus;

  /** Nodo en el que va la lectura; el final, si se completó. */
  @Column({ type: 'text' })
  currentNode: string;

  /**
   * Id opaco de la opción elegida en la pregunta del nodo actual; null si el
   * nodo no tiene pregunta o aún no se respondió.
   */
  @Column({ type: 'uuid', nullable: true })
  answerOptionId: string | null;

  /**
   * Ids opacos de la pregunta y de la decisión del nodo actual. El default va
   * como objeto: TypeORM compara los defaults jsonb por valor (Postgres guarda
   * `'{"decision": [], "question": []}'`, normalizado); como texto nunca
   * coincidirían.
   */
  @Column({ type: 'jsonb', default: { question: [], decision: [] } })
  options: StoryRunOptions;

  /** Preguntas acertadas. */
  @Column({ type: 'integer', default: 0 })
  correctAnswers: number;

  /** Preguntas respondidas. */
  @Column({ type: 'integer', default: 0 })
  questions: number;

  /** Puntos de las preguntas (sin el bono); se suman al llegar a un final. */
  @Column({ type: 'integer', default: 0 })
  points: number;

  /** Id del final al que llegó; null mientras no se completa. */
  @Column({ type: 'text', nullable: true })
  endingId: string | null;

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
