import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { CEFR_LEVELS, type CefrLevel } from '../common/cefr-level.js';
import type { StoryNodes } from './stories.types.js';

/**
 * Historia con decisiones (fase 3, corte 11), cargada por el seed desde
 * `content/stories/`. `order` es único y diferible para que el seed pueda
 * reordenar historias en una sola transacción.
 */
@Entity('stories')
@Unique('stories_slug_key', ['slug'])
@Unique('stories_order_key', ['order'], { deferrable: 'INITIALLY DEFERRED' })
export class Story {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'stories_pkey' })
  id: string;

  @Column({ type: 'text' })
  slug: string;

  @Column({ type: 'integer' })
  order: number;

  @Column({ type: 'text' })
  title: string;

  @Column({ type: 'enum', enum: CEFR_LEVELS, enumName: 'cefr_level' })
  cefrLevel: CefrLevel;

  @Column({ type: 'text' })
  summaryEs: string;

  /** Emoji de portada. */
  @Column({ type: 'text' })
  cover: string;

  /** Id del nodo en el que empieza la historia. */
  @Column({ type: 'text' })
  startNode: string;

  /** Grafo de la historia, con respuestas y destinos: nunca se expone tal cual. */
  @Column({ type: 'jsonb' })
  nodes: StoryNodes;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
