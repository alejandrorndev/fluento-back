import { Module } from '@nestjs/common';
import { AchievementsModule } from '../achievements/achievements.module.js';
import { ContentModule } from '../content/content.module.js';
import { DialoguesModule } from '../dialogues/dialogues.module.js';
import { GamificationModule } from '../gamification/gamification.module.js';
import { GrammarModule } from '../grammar/grammar.module.js';
import { ListeningModule } from '../listening/listening.module.js';
import { ProgressAwardModule } from '../progress-award/progress-award.module.js';
import { PronunciationModule } from '../pronunciation/pronunciation.module.js';
import { ReviewModule } from '../review/review.module.js';
import { StoriesModule } from '../stories/stories.module.js';
import { StudyModule } from '../study/study.module.js';
import { UsersModule } from '../users/users.module.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';
import { LevelUpService } from './level-up.service.js';

/** Progreso del usuario: el panel de inicio (spec 2.2). */
@Module({
  imports: [
    UsersModule,
    ContentModule,
    ReviewModule,
    GamificationModule,
    StudyModule,
    GrammarModule,
    AchievementsModule,
    DialoguesModule,
    StoriesModule,
    ListeningModule,
    PronunciationModule,
    ProgressAwardModule,
  ],
  controllers: [DashboardController],
  providers: [DashboardService, LevelUpService],
})
export class ProgressModule {}
