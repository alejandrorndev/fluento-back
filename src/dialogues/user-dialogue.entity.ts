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

/** Progreso del usuario en un diálogo; se crea al completarlo por primera vez. */
@Entity('user_dialogues')
@Index('user_dialogues_user_id_dialogue_id_key', ['userId', 'dialogueId'], {
  unique: true,
})
export class UserDialogue {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'user_dialogues_pkey',
  })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'user_dialogues_user_id_fkey',
  })
  user: User;

  @Column({ type: 'uuid' })
  dialogueId: string;

  @ManyToOne(() => Dialogue, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'dialogue_id',
    foreignKeyConstraintName: 'user_dialogues_dialogue_id_fkey',
  })
  dialogue: Dialogue;

  /** Mejores estrellas en una partida completada (0 antes de completarla). */
  @Column({ type: 'integer', default: 0 })
  bestStars: number;

  /** Veces completado. */
  @Column({ type: 'integer', default: 0 })
  completions: number;

  /** Primera vez que lo completó; null si aún no. */
  @Column({ type: 'timestamptz', nullable: true })
  firstCompletedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
