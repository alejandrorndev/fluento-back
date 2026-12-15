import { Module } from '@nestjs/common';
import { AchievementsModule } from '../achievements/achievements.module.js';
import { GamificationModule } from '../gamification/gamification.module.js';
import { ReviewModule } from '../review/review.module.js';
import { randomProvider } from '../study/random.js';
import { UsersModule } from '../users/users.module.js';
import { SurvivalRunsController } from './survival-runs.controller.js';
import { SurvivalController } from './survival.controller.js';
import { SurvivalService } from './survival.service.js';

@Module({
  imports: [UsersModule, ReviewModule, GamificationModule, AchievementsModule],
  controllers: [SurvivalController, SurvivalRunsController],
  providers: [SurvivalService, randomProvider],
})
export class SurvivalModule {}
