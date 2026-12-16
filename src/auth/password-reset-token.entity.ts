import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../users/user.entity.js';

/**
 * Enlace para restablecer la contraseña (fase 6). El correo lleva el token;
 * aquí solo su SHA-256. Sirve una vez, hasta `expiresAt`, y se borra en
 * cascada con el usuario.
 */
@Entity('password_reset_tokens')
export class PasswordResetToken {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'password_reset_tokens_pkey',
  })
  id: string;

  @Index('password_reset_tokens_user_id_idx')
  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'password_reset_tokens_user_id_fkey',
  })
  user?: User;

  /** SHA-256 (hex) del token del enlace. Único. */
  @Index('password_reset_tokens_token_hash_key', { unique: true })
  @Column({ type: 'text' })
  tokenHash: string;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  /** Cuándo se usó o se anuló (al pedir otro enlace); null si sigue abierto. */
  @Column({ type: 'timestamptz', nullable: true })
  usedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
