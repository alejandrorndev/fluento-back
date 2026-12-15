import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../users/current-user.decorator.js';
import type { User } from '../users/user.entity.js';
import { AchievementsService } from './achievements.service.js';
import { AchievementsDto } from './dto/achievement.dto.js';

@ApiTags('achievements')
@Controller('achievements')
export class AchievementsController {
  constructor(private readonly achievements: AchievementsService) {}

  @Get()
  @ApiOperation({
    summary: 'Catálogo de logros con el estado y el avance del usuario',
    description:
      'Evalúa primero: desbloquea los logros que el usuario ya merecía (retroactivos). Los logros no dan puntos.',
  })
  @ApiOkResponse({ type: AchievementsDto })
  list(@CurrentUser() user: User): Promise<AchievementsDto> {
    return this.achievements.list(user.id);
  }
}
