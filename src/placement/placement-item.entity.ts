import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CEFR_LEVELS } from '../common/cefr-level.js';
import {
  PLACEMENT_BLOCKS,
  PLACEMENT_FORMS,
  PLACEMENT_SKILLS,
  type PlacementBlock,
  type PlacementForm,
  type PlacementLevel,
  type PlacementSkill,
  type PlacementStage,
} from './placement.enums.js';

/** Índice parcial para leer los ítems activos de una etapa y forma. */
export const PLACEMENT_ITEMS_ACTIVE_INDEX =
  'placement_items_stage_form_block_level_idx';

/**
 * Ítem del banco del examen de nivel (fase 7, Parte B), cargado por el seed
 * desde `content/placement/` (upsert por `id`). Nunca se borra: un ítem que
 * desaparece del contenido pasa a `active = false`, porque las respuestas
 * guardadas lo referencian (`placement_responses`, FK `RESTRICT`).
 */
@Entity('placement_items')
@Check('placement_items_stage_check', '"stage" IN (1, 2)')
@Check(
  'placement_items_block_check',
  '("stage" = 1 AND "block" IS NULL) OR ("stage" = 2 AND "block" IS NOT NULL)',
)
@Index(PLACEMENT_ITEMS_ACTIVE_INDEX, ['stage', 'form', 'block', 'level'], {
  where: '"active"',
})
export class PlacementItem {
  /** El `id` del JSON (p. ej. `s1a-01` o `sub-s1a-03`). */
  @PrimaryColumn({
    type: 'text',
    primaryKeyConstraintName: 'placement_items_pkey',
  })
  id: string;

  @Column({ type: 'enum', enum: CEFR_LEVELS, enumName: 'cefr_level' })
  level: PlacementLevel;

  @Column({
    type: 'enum',
    enum: PLACEMENT_SKILLS,
    enumName: 'placement_skill',
  })
  skill: PlacementSkill;

  @Column({ type: 'smallint' })
  stage: PlacementStage;

  /** Nulo en la etapa 1. */
  @Column({
    type: 'enum',
    enum: PLACEMENT_BLOCKS,
    enumName: 'placement_block',
    nullable: true,
  })
  block: PlacementBlock | null;

  @Column({ type: 'enum', enum: PLACEMENT_FORMS, enumName: 'placement_form' })
  form: PlacementForm;

  @Column({ type: 'text' })
  prompt: string;

  @Column({ type: 'text', nullable: true })
  passage: string | null;

  @Column({ type: 'text', nullable: true })
  audioText: string | null;

  /** Las 4 opciones, en el orden del contenido (se barajan en cada intento). */
  @Column({ type: 'jsonb' })
  options: string[];

  /** Nunca se expone. */
  @Column({ type: 'text' })
  answer: string;

  @Column({ type: 'text' })
  profileRef: string;

  /** Solo en los sustitutos de lectura: el ítem de escucha que reemplaza. */
  @Column({ type: 'text', nullable: true })
  substituteFor: string | null;

  /** `false`: retirado del contenido (ya no se sirve, no se borra). */
  @Column({ type: 'boolean', default: true })
  active: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
