import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { CEFR_LEVELS, type CefrLevel } from '../common/cefr-level.js';
import type {
  GrammarExerciseContent,
  GrammarLessonBody,
} from './grammar.types.js';

/**
 * Lección de gramática (fase 2, corte 8), cargada por el seed desde
 * `content/grammar/`. `order` es único y diferible para que el seed pueda
 * reordenar lecciones en una sola transacción.
 */
@Entity('grammar_lessons')
@Unique('grammar_lessons_slug_key', ['slug'])
@Unique('grammar_lessons_order_key', ['order'], {
  deferrable: 'INITIALLY DEFERRED',
})
export class GrammarLesson {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'grammar_lessons_pkey',
  })
  id: string;

  @Column({ type: 'text' })
  slug: string;

  /** Posición en el camino (1..N); la N se abre al aprobar la N−1. */
  @Column({ type: 'integer' })
  order: number;

  @Column({ type: 'text' })
  title: string;

  @Column({ type: 'enum', enum: CEFR_LEVELS, enumName: 'cefr_level' })
  cefrLevel: CefrLevel;

  @Column({ type: 'text' })
  summaryEs: string;

  /** Explicación, tabla y ejemplos. */
  @Column({ type: 'jsonb' })
  content: GrammarLessonBody;

  /** Ejercicios con sus respuestas: nunca se exponen tal cual. */
  @Column({ type: 'jsonb' })
  exercises: GrammarExerciseContent[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
