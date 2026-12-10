import { Controller, Get } from '@nestjs/common';
import {
  ApiInternalServerErrorResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ErrorResponseDto } from '../common/errors/error-response.dto.js';
import { CurrentUser } from '../users/current-user.decorator.js';
import type { User } from '../users/user.entity.js';
import { MeStatsDto } from './dto/stats.dto.js';
import { GamificationService } from './gamification.service.js';

@ApiTags('me')
@Controller('me')
export class MeStatsController {
  constructor(private readonly gamification: GamificationService) {}

  @Get('stats')
  @ApiOperation({
    summary: 'Puntos, nivel de juego y racha del usuario actual',
  })
  @ApiOkResponse({ type: MeStatsDto })
  @ApiInternalServerErrorResponse({
    type: ErrorResponseDto,
    description:
      'INTERNAL_ERROR: falta el usuario predeterminado o su fila de estadísticas (ejecuta `pnpm seed`).',
  })
  stats(@CurrentUser() user: User): Promise<MeStatsDto> {
    return this.gamification.getStats(user);
  }
}
