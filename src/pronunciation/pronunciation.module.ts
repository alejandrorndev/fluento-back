import { Module } from '@nestjs/common';
import { ProgressAwardModule } from '../progress-award/progress-award.module.js';
import { randomProvider } from '../study/random.js';
import { UsersModule } from '../users/users.module.js';
import { PronunciationController } from './pronunciation.controller.js';
import { PronunciationService } from './pronunciation.service.js';

/** Pronunciar (fase 4, corte 13): sesiones, intentos puntuados y panel. */
@Module({
  imports: [UsersModule, ProgressAwardModule],
  controllers: [PronunciationController],
  providers: [PronunciationService, randomProvider],
  exports: [PronunciationService],
})
export class PronunciationModule {}
