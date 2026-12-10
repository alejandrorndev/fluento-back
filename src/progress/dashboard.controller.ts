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
import { DashboardService } from './dashboard.service.js';
import { DashboardDto } from './dto/dashboard.dto.js';

@ApiTags('progress')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @ApiOperation({
    summary: 'Panel de inicio: estadísticas, lo que toca hoy y vocabulario',
  })
  @ApiOkResponse({ type: DashboardDto })
  @ApiInternalServerErrorResponse({
    type: ErrorResponseDto,
    description:
      'INTERNAL_ERROR: falta el usuario predeterminado o su fila de estadísticas (ejecuta `pnpm seed`).',
  })
  get(@CurrentUser() user: User): Promise<DashboardDto> {
    return this.dashboard.get(user);
  }
}
