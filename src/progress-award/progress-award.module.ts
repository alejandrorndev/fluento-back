import { Module } from '@nestjs/common';
import { AchievementsModule } from '../achievements/achievements.module.js';
import { GamificationModule } from '../gamification/gamification.module.js';
import { ReviewModule } from '../review/review.module.js';
import { DailyGoalsService } from './daily-goals.service.js';
import { ProgressAwardService } from './progress-award.service.js';

/**
 * Otorga progreso (puntos, racha, bono diario, metas del día y su bonus,
 * logros) desde cualquier módulo.
 */
@Module({
  imports: [GamificationModule, AchievementsModule, ReviewModule],
  providers: [ProgressAwardService, DailyGoalsService],
  exports: [ProgressAwardService, DailyGoalsService],
})
export class ProgressAwardModule {}
