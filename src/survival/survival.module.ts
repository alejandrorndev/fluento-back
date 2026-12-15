import { Module } from '@nestjs/common';
import { GamificationModule } from '../gamification/gamification.module.js';
import { ProgressAwardModule } from '../progress-award/progress-award.module.js';
import { ReviewModule } from '../review/review.module.js';
import { randomProvider } from '../study/random.js';
import { UsersModule } from '../users/users.module.js';
import { SurvivalRunsController } from './survival-runs.controller.js';
import { SurvivalController } from './survival.controller.js';
import { SurvivalService } from './survival.service.js';

@Module({
  imports: [UsersModule, ReviewModule, GamificationModule, ProgressAwardModule],
  controllers: [SurvivalController, SurvivalRunsController],
  providers: [SurvivalService, randomProvider],
})
export class SurvivalModule {}
