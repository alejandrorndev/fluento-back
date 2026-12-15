import { Module } from '@nestjs/common';
import { AchievementsModule } from '../achievements/achievements.module.js';
import { ContentModule } from '../content/content.module.js';
import { GamificationModule } from '../gamification/gamification.module.js';
import { ReviewModule } from '../review/review.module.js';
import { UsersModule } from '../users/users.module.js';
import { randomProvider } from './random.js';
import { StudySessionsController } from './study-sessions.controller.js';
import { StudySessionsService } from './study-sessions.service.js';

@Module({
  imports: [
    UsersModule,
    ContentModule,
    ReviewModule,
    GamificationModule,
    AchievementsModule,
  ],
  controllers: [StudySessionsController],
  providers: [StudySessionsService, randomProvider],
  exports: [StudySessionsService],
})
export class StudyModule {}
