import { Module } from '@nestjs/common';
import { AchievementsModule } from '../achievements/achievements.module.js';
import { GamificationModule } from '../gamification/gamification.module.js';
import { randomProvider } from '../study/random.js';
import { UsersModule } from '../users/users.module.js';
import { StoriesController } from './stories.controller.js';
import { StoriesService } from './stories.service.js';
import { StoryRunsController } from './story-runs.controller.js';

/** Historias con decisiones (fase 3, corte 11): catálogo, lecturas y finales. */
@Module({
  imports: [UsersModule, GamificationModule, AchievementsModule],
  controllers: [StoriesController, StoryRunsController],
  providers: [StoriesService, randomProvider],
  exports: [StoriesService],
})
export class StoriesModule {}
