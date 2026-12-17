import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CEFR_LEVELS, type CefrLevel } from '../common/cefr-level.js';
import { LEVEL_SOURCES, type LevelSource } from './level-source.js';
import { USER_KINDS, type UserKind } from './user-kind.js';

/**
 * Restricciones de la migración `Accounts`, declaradas aquí para que
 * `migration:check` no proponga borrarlas:
 * - `users_email_lower_key`: único sobre `lower("email")`. TypeORM no declara
 *   índices por expresión; con `synchronize: false` solo lo nombra (tampoco lo
 *   lee de la base, porque no tiene columnas simples).
 * - `users_recovery_code_hash_key`: único parcial sobre `recovery_code_hash`.
 * - `users_registered_credentials_check`: un registrado tiene correo y
 *   contraseña. TypeORM compara los CHECK solo por nombre.
 */
@Entity('users')
@Index('users_email_lower_key', { synchronize: false })
@Index('users_recovery_code_hash_key', ['recoveryCodeHash'], {
  unique: true,
  where: `"recovery_code_hash" IS NOT NULL`,
})
@Check(
  'users_registered_credentials_check',
  `"kind" = 'guest' OR ("email" IS NOT NULL AND "password_hash" IS NOT NULL)`,
)
export class User {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'users_pkey' })
  id: string;

  @Column({ type: 'text' })
  name: string;

  /** Zona horaria IANA, p. ej. `America/Bogota`. */
  @Column({ type: 'text' })
  timezone: string;

  /** Nivel de inglés del usuario. Los usuarios nuevos empiezan en A1. */
  @Column({
    type: 'enum',
    enum: CEFR_LEVELS,
    enumName: 'cefr_level',
    default: 'A1',
  })
  cefrLevel: CefrLevel;

  /**
   * De dónde salió el nivel (`default`, `manual` o `placement`). Nulo solo
   * en filas anteriores a la migración `UserLevelDefaults` que no pasaron por
   * ella (no debería haber).
   */
  @Column({
    type: 'enum',
    enum: LEVEL_SOURCES,
    enumName: 'level_source',
    nullable: true,
  })
  levelSource: LevelSource | null;

  /** Último "Ahora no" a la sugerencia de subir de nivel (`POST /me/level-up/dismiss`). */
  @Column({ type: 'timestamptz', nullable: true })
  levelUpDismissedAt: Date | null;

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
