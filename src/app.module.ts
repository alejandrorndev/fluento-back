import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AchievementsModule } from './achievements/achievements.module.js';
import { AccountModule } from './auth/account.module.js';
import { AuthModule } from './auth/auth.module.js';
import { ContentModule } from './content/content.module.js';
import { ClockModule } from './common/clock/clock.module.js';
import { appConfig } from './common/config/app.config.js';
import { envValidationSchema } from './common/config/env.validation.js';
import { DatabaseModule } from './database/database.module.js';
import { DialoguesModule } from './dialogues/dialogues.module.js';
import { GamificationModule } from './gamification/gamification.module.js';
import { GrammarModule } from './grammar/grammar.module.js';
import { HealthModule } from './health/health.module.js';
import { ListeningModule } from './listening/listening.module.js';
import { PlacementModule } from './placement/placement.module.js';
import { ProgressModule } from './progress/progress.module.js';
import { PronunciationModule } from './pronunciation/pronunciation.module.js';
import { StoriesModule } from './stories/stories.module.js';
import { StudyModule } from './study/study.module.js';
import { SurvivalModule } from './survival/survival.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [appConfig],
      validationSchema: envValidationSchema,
    }),
    DatabaseModule,
    ClockModule,
    HealthModule,
    UsersModule,
    AuthModule,
    AccountModule,
    ContentModule,
    GamificationModule,
    StudyModule,
    ProgressModule,
    SurvivalModule,
    GrammarModule,
    AchievementsModule,
    DialoguesModule,
    StoriesModule,
    ListeningModule,
    PronunciationModule,
    PlacementModule,
  ],
})
export class AppModule {}
