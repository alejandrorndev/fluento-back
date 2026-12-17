import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { PlacementAttempt } from './placement-attempt.entity.js';
import { PlacementItem } from './placement-item.entity.js';

/**
 * Una respuesta del examen de nivel, para calibrar los ítems más adelante.
 * La PK `(attempt_id, item_id)` impide responder dos veces el mismo ítem.
 */
@Entity('placement_responses')
export class PlacementResponse {
  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'placement_responses_pkey',
  })
  attemptId: string;

  @PrimaryColumn({
    type: 'text',
    primaryKeyConstraintName: 'placement_responses_pkey',
  })
  itemId: string;

  @ManyToOne(() => PlacementAttempt, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'attempt_id',
    foreignKeyConstraintName: 'placement_responses_attempt_id_fkey',
  })
  attempt: PlacementAttempt;

  @ManyToOne(() => PlacementItem, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'item_id',
    foreignKeyConstraintName: 'placement_responses_item_id_fkey',
  })
  item: PlacementItem;

  /** Texto de la opción elegida; nulo = "No lo sé". */
  @Column({ type: 'text', nullable: true })
  optionGiven: string | null;

  @Column({ type: 'boolean' })
  correct: boolean;

  /** Lo mide el servidor (desde la respuesta anterior o desde que se sirvió la etapa), con tope. */
  @Column({ type: 'integer' })
  msToAnswer: number;

  /** La pone el servidor con su reloj (no `now()` de la base). */
  @Column({ type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;
}
