import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../users/user.entity.js';

/** Un logro desbloqueado por el usuario (fase 2, corte 9). */
@Entity('user_achievements')
@Index('user_achievements_user_id_code_key', ['userId', 'code'], {
  unique: true,
})
export class UserAchievement {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'user_achievements_pkey',
  })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'user_achievements_user_id_fkey',
  })
  user: User;

  /** Código del catálogo (`ACHIEVEMENTS`). */
  @Column({ type: 'text' })
  code: string;

  @Column({ type: 'timestamptz' })
  unlockedAt: Date;
}
