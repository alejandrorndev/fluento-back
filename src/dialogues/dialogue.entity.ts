import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { CEFR_LEVELS, type CefrLevel } from '../common/cefr-level.js';
import {
  DIALOGUE_CATEGORIES,
  type DialogueCategory,
} from './dialogues.enums.js';
import type { DialogueCharacter, DialogueNodes } from './dialogues.types.js';

/**
 * Diálogo guionado (fase 3, corte 10), cargado por el seed desde
 * `content/dialogues/`. `order` es único y diferible para que el seed pueda
 * reordenar diálogos en una sola transacción.
 */
@Entity('dialogues')
@Unique('dialogues_slug_key', ['slug'])
@Unique('dialogues_order_key', ['order'], { deferrable: 'INITIALLY DEFERRED' })
export class Dialogue {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'dialogues_pkey',
  })
  id: string;

  @Column({ type: 'text' })
  slug: string;

  @Column({ type: 'integer' })
  order: number;

  @Column({ type: 'text' })
  title: string;

  @Column({ type: 'enum', enum: CEFR_LEVELS, enumName: 'cefr_level' })
  cefrLevel: CefrLevel;

  @Column({
    type: 'enum',
    enum: DIALOGUE_CATEGORIES,
    enumName: 'dialogue_category',
  })
  category: DialogueCategory;

  @Column({ type: 'text' })
  summaryEs: string;

  @Column({ type: 'text' })
  goalEs: string;

  @Column({ type: 'jsonb' })
  character: DialogueCharacter;

  /** Id del nodo en el que empieza la conversación. */
  @Column({ type: 'text' })
  startNode: string;

  /** Grafo de la conversación, con calidades y feedback: nunca se expone tal cual. */
  @Column({ type: 'jsonb' })
  nodes: DialogueNodes;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
