import { Module } from '@nestjs/common';
import { AchievementsModule } from '../achievements/achievements.module.js';
import { GamificationModule } from '../gamification/gamification.module.js';
import { randomProvider } from '../study/random.js';
import { UsersModule } from '../users/users.module.js';
import { GrammarController } from './grammar.controller.js';
import { GrammarService } from './grammar.service.js';

/** Gramática (fase 2, corte 8): lecciones e intentos. */
@Module({
  imports: [UsersModule, GamificationModule, AchievementsModule],
  controllers: [GrammarController],
  providers: [GrammarService, randomProvider],
  exports: [GrammarService],
})
export class GrammarModule {}
