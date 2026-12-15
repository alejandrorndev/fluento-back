import { Module } from '@nestjs/common';
import { AchievementsModule } from '../achievements/achievements.module.js';
import { GamificationModule } from '../gamification/gamification.module.js';
import { ProgressAwardService } from './progress-award.service.js';

/** Otorga progreso (puntos, racha, bono diario, logros) desde cualquier módulo. */
@Module({
  imports: [GamificationModule, AchievementsModule],
  providers: [ProgressAwardService],
  exports: [ProgressAwardService],
})
export class ProgressAwardModule {}
