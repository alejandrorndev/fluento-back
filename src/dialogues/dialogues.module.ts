import { Module } from '@nestjs/common';
import { ProgressAwardModule } from '../progress-award/progress-award.module.js';
import { randomProvider } from '../study/random.js';
import { UsersModule } from '../users/users.module.js';
import { DialogueRunsController } from './dialogue-runs.controller.js';
import { DialoguesController } from './dialogues.controller.js';
import { DialoguesService } from './dialogues.service.js';

/** Diálogos (fase 3, corte 10): catálogo, partidas y progreso. */
@Module({
  imports: [UsersModule, ProgressAwardModule],
  controllers: [DialoguesController, DialogueRunsController],
  providers: [DialoguesService, randomProvider],
  exports: [DialoguesService],
})
export class DialoguesModule {}
