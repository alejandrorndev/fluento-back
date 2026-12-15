import { Controller, Post } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ErrorResponseDto } from '../common/errors/error-response.dto.js';
import { CurrentUser } from '../users/current-user.decorator.js';
import type { AuthSession } from './auth-session.js';
import { CurrentSession } from './current-session.decorator.js';
import type { User } from '../users/user.entity.js';
import { RecoveryCodeDto } from './dto/auth.dto.js';
import { GuestsService } from './guests.service.js';
import { SessionsService } from './sessions.service.js';

@ApiTags('me')
@Controller('me')
export class MeRecoveryCodeController {
  constructor(
    private readonly guests: GuestsService,
    private readonly sessions: SessionsService,
  ) {}

  @Post('recovery-code')
  @ApiOperation({
    summary: 'Genera un nuevo código de recuperación (solo invitados)',
    description:
      'El código anterior deja de servir y se cierran las demás sesiones del usuario (la actual sigue). El nuevo código solo se muestra en esta respuesta.',
  })
  @ApiCreatedResponse({ type: RecoveryCodeDto })
  @ApiUnauthorizedResponse({
    type: ErrorResponseDto,
    description: 'UNAUTHENTICATED: no hay sesión.',
  })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: 'ALREADY_REGISTERED: el usuario ya tiene cuenta.',
  })
  async regenerate(
    @CurrentUser() user: User,
    @CurrentSession() session: AuthSession | null,
  ): Promise<RecoveryCodeDto> {
    const recoveryCode = await this.guests.regenerateCode(user);
    // Quien tenía el código viejo ya no debe seguir dentro.
    await this.sessions.destroyAllForUser(user.id, session?.id);
    return { recoveryCode };
  }
}
