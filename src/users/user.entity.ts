import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CEFR_LEVELS, type CefrLevel } from '../common/cefr-level.js';
import { USER_KINDS, type UserKind } from './user-kind.js';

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

  /** Invitado o registrado (fase 5). Los usuarios nuevos empiezan como invitados. */
  @Column({
    type: 'enum',
    enum: USER_KINDS,
    enumName: 'user_kind',
    default: 'guest',
  })
  kind: UserKind;

  /**
   * Correo del usuario registrado, ya normalizado (minúsculas). Índice único
   * sobre `lower(email)` (`users_email_lower_key`).
   */
  @Column({ type: 'text', nullable: true })
  email: string | null;

  /** Hash argon2id de la contraseña (corte 15). Nunca sale de la API. */
  @Column({ type: 'text', nullable: true })
  passwordHash: string | null;

  /**
   * SHA-256 del código de recuperación normalizado del invitado. Nulo si no
   * tiene o si ya se registró.
   */
  @Column({ type: 'text', nullable: true })
  recoveryCodeHash: string | null;

  /** Cuándo pasó de invitado a registrado. */
  @Column({ type: 'timestamptz', nullable: true })
  registeredAt: Date | null;

  /** Último uso de una sesión (se actualiza como mucho una vez al día). */
  @Column({ type: 'timestamptz', nullable: true })
  lastSeenAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
