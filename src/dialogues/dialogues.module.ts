import { Module } from '@nestjs/common';
import { AchievementsModule } from '../achievements/achievements.module.js';
import { GamificationModule } from '../gamification/gamification.module.js';
import { randomProvider } from '../study/random.js';
import { UsersModule } from '../users/users.module.js';
import { DialogueRunsController } from './dialogue-runs.controller.js';
import { DialoguesController } from './dialogues.controller.js';
import { DialoguesService } from './dialogues.service.js';

/** Diálogos (fase 3, corte 10): catálogo, partidas y progreso. */
@Module({
  imports: [UsersModule, GamificationModule, AchievementsModule],
  controllers: [DialoguesController, DialogueRunsController],
  providers: [DialoguesService, randomProvider],
  exports: [DialoguesService],
})
export class DialoguesModule {}
