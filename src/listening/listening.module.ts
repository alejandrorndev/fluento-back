import { Module } from '@nestjs/common';
import { ProgressAwardModule } from '../progress-award/progress-award.module.js';
import { randomProvider } from '../study/random.js';
import { UsersModule } from '../users/users.module.js';
import { ListeningController } from './listening.controller.js';
import { ListeningService } from './listening.service.js';

/** Escuchar (fase 4, corte 12): sesiones de `choose` y dictado. */
@Module({
  imports: [UsersModule, ProgressAwardModule],
  controllers: [ListeningController],
  providers: [ListeningService, randomProvider],
  exports: [ListeningService],
})
export class ListeningModule {}
