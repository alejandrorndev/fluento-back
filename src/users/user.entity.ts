import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CEFR_LEVELS, type CefrLevel } from '../common/cefr-level.js';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'users_pkey' })
  id: string;

  @Column({ type: 'text' })
  name: string;

  /** Zona horaria IANA, p. ej. `America/Bogota`. */
  @Column({ type: 'text' })
  timezone: string;

  /** Nivel declarado por el usuario. */
  @Column({ type: 'enum', enum: CEFR_LEVELS, enumName: 'cefr_level' })
  cefrLevel: CefrLevel;

  @Column({ type: 'integer' })
  newWordsPerDay: number;

  /**
   * Cuándo eligió el usuario su nivel por última vez. Nulo si nunca lo eligió:
   * la app le pregunta (el nivel inicial lo pone el seed).
   */
  @Column({ type: 'timestamptz', nullable: true })
  levelChosenAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
