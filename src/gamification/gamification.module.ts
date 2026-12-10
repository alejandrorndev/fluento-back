import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersModule } from '../users/users.module.js';
import { GamificationService } from './gamification.service.js';
import { MeStatsController } from './me-stats.controller.js';
import { UserStats } from './user-stats.entity.js';

@Module({
  imports: [UsersModule, TypeOrmModule.forFeature([UserStats])],
  controllers: [MeStatsController],
  providers: [GamificationService],
  exports: [GamificationService],
})
export class GamificationModule {}
