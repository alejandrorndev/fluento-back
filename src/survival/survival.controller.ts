import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { gameConfig } from '../common/game.config.js';
import { CurrentUser } from '../users/current-user.decorator.js';
import type { User } from '../users/user.entity.js';
import { SurvivalStatusDto } from './dto/survival.dto.js';
import { SurvivalService } from './survival.service.js';

@ApiTags('survival')
@Controller('survival')
export class SurvivalController {
  constructor(private readonly survival: SurvivalService) {}

  @Get()
  @ApiOperation({
    summary: 'Estado de Supervivencia: desbloqueo, récord y partida abierta',
    description: `El modo se desbloquea con ${gameConfig.survival.unlockStartedWords} palabras empezadas disponibles para el nivel del usuario; las pausadas (por encima de su nivel) no cuentan ni salen en la partida.`,
  })
  @ApiOkResponse({ type: SurvivalStatusDto })
  status(@CurrentUser() user: User): Promise<SurvivalStatusDto> {
    return this.survival.status(user);
  }
}
