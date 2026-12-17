import { Module } from '@nestjs/common';
import { randomProvider } from '../study/random.js';
import { UsersModule } from '../users/users.module.js';
import { PlacementController } from './placement.controller.js';
import { PlacementService } from './placement.service.js';

/** Examen de nivel (fase 7, corte 7.3). Usa `UsersService.setLevel` de `UsersModule`. */
@Module({
  imports: [UsersModule],
  controllers: [PlacementController],
  providers: [PlacementService, randomProvider],
})
export class PlacementModule {}
