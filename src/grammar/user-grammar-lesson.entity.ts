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
import { GrammarLesson } from './grammar-lesson.entity.js';

/** Progreso del usuario en una lección; se crea al enviar el primer intento. */
@Entity('user_grammar_lessons')
@Index('user_grammar_lessons_user_id_lesson_id_key', ['userId', 'lessonId'], {
  unique: true,
})
export class UserGrammarLesson {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'user_grammar_lessons_pkey',
  })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'user_grammar_lessons_user_id_fkey',
  })
  user: User;

  @Column({ type: 'uuid' })
  lessonId: string;

  @ManyToOne(() => GrammarLesson, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'lesson_id',
    foreignKeyConstraintName: 'user_grammar_lessons_lesson_id_fkey',
  })
  lesson: GrammarLesson;

  /** Mejores aciertos en un intento enviado. */
  @Column({ type: 'integer', default: 0 })
  bestScore: number;

  /** Intentos enviados. */
  @Column({ type: 'integer', default: 0 })
  attempts: number;

  /** Primera vez que la aprobó; null si aún no. */
  @Column({ type: 'timestamptz', nullable: true })
  passedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
