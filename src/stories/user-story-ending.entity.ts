import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../users/user.entity.js';
import { Story } from './story.entity.js';

/** Un final que el usuario descubrió en una historia, con la fecha. */
@Entity('user_story_endings')
@Index(
  'user_story_endings_user_id_story_id_ending_id_key',
  ['userId', 'storyId', 'endingId'],
  { unique: true },
)
export class UserStoryEnding {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'user_story_endings_pkey',
  })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'user_story_endings_user_id_fkey',
  })
  user: User;

  @Column({ type: 'uuid' })
  storyId: string;

  @ManyToOne(() => Story, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'story_id',
    foreignKeyConstraintName: 'user_story_endings_story_id_fkey',
  })
  story: Story;

  @Column({ type: 'text' })
  endingId: string;

  @Column({ type: 'timestamptz' })
  foundAt: Date;
}
