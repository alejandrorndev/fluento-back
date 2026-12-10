import { Module } from '@nestjs/common';
import { ContentModule } from '../content/content.module.js';
import { GamificationModule } from '../gamification/gamification.module.js';
import { ReviewModule } from '../review/review.module.js';
import { StudyModule } from '../study/study.module.js';
import { UsersModule } from '../users/users.module.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';

/** Progreso del usuario: el panel de inicio (spec 2.2). */
@Module({
  imports: [
    UsersModule,
    ContentModule,
    ReviewModule,
    GamificationModule,
    StudyModule,
  ],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class ProgressModule {}
