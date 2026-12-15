import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { AchievementsController } from './achievements.controller.js';
import { AchievementsService } from './achievements.service.js';

/** Logros (fase 2, corte 9). */
@Module({
  imports: [UsersModule],
  controllers: [AchievementsController],
  providers: [AchievementsService],
  exports: [AchievementsService],
})
export class AchievementsModule {}
