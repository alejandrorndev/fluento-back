import { Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from '../users/user.entity.js';

/**
 * Un día (`YYYY-MM-DD`, zona del usuario) que contó para la racha: el de la
 * primera actividad del día (`GamificationService.recordActivity`). Es el
 * historial de la semana del panel (inicio H). La PK impide repetir el día.
 */
@Entity('user_study_days')
export class UserStudyDay {
  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'user_study_days_pkey',
  })
  userId: string;

  @PrimaryColumn({
    type: 'date',
    primaryKeyConstraintName: 'user_study_days_pkey',
  })
  day: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'user_study_days_user_id_fkey',
  })
  user: User;
}
