import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { UserAgent } from './user-agent.decorator.js';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AppError } from '../common/errors/app-error.js';
import { ErrorResponseDto } from '../common/errors/error-response.dto.js';
import { toMeDto } from '../users/dto/me.dto.js';
import type { User } from '../users/user.entity.js';
import {
  AuthUserDto,
  CreateGuestDto,
  DefaultUserDto,
  GuestCreatedDto,
  RecoverDto,
} from './dto/auth.dto.js';
import { GuestsService } from './guests.service.js';
import { Public } from './public.decorator.js';
import { RateLimit } from './rate-limit.decorator.js';
import { RateLimitGuard, RateLimitPolicy } from './rate-limit.guard.js';
import { SessionsService } from './sessions.service.js';

const FORBIDDEN_ORIGIN_DOC = {
  type: ErrorResponseDto,
  description: 'FORBIDDEN_ORIGIN: el header `Origin` no es el de la app.',
};
const TOO_MANY_DOC = {
  type: ErrorResponseDto,
  description:
    'TOO_MANY_ATTEMPTS: demasiados intentos desde esta IP; el header `Retry-After` dice cuántos segundos esperar.',
};

@ApiTags('auth')
@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly guests: GuestsService,
    private readonly sessions: SessionsService,
    private readonly rateLimits: RateLimitPolicy,
  ) {}

  @Post('guest')
  @UseGuards(RateLimitGuard)
  @RateLimit('guest')
  @ApiOperation({
    summary: 'Crea un invitado y entra con él',
    description:
      'Crea el usuario invitado, su código de recuperación (se muestra solo aquí) y la sesión (cookie `fluento_session`). Si la cookie traía otra sesión, la cierra.',
  })
  @ApiCreatedResponse({ type: GuestCreatedDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: el nombre recortado no tiene de 2 a 30 caracteres.',
  })
  @ApiForbiddenResponse(FORBIDDEN_ORIGIN_DOC)
  @ApiTooManyRequestsResponse(TOO_MANY_DOC)
  async createGuest(
    @Body() body: CreateGuestDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @UserAgent() userAgent?: string,
  ): Promise<GuestCreatedDto> {
    await this.sessions.destroyFromRequest(req);
    const { user, recoveryCode } = await this.guests.createGuest(body.name);
    await this.sessions.create(user.id, user.kind, res, userAgent);
    return { user: toMeDto(user), recoveryCode };
  }

  @Post('recover')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RateLimitGuard)
  @RateLimit('recover')
  @ApiOperation({
    summary: 'Entra como invitado con su código de recuperación',
    description:
      'Crea una sesión (cookie `fluento_session`). Si la cookie traía otra sesión, la cierra.',
  })
  @ApiOkResponse({ type: AuthUserDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'VALIDATION_ERROR: falta `code` o no es texto.',
  })
  @ApiUnauthorizedResponse({
    type: ErrorResponseDto,
    description:
      'INVALID_RECOVERY_CODE: el código no corresponde a ningún invitado.',
  })
  @ApiForbiddenResponse(FORBIDDEN_ORIGIN_DOC)
  @ApiTooManyRequestsResponse(TOO_MANY_DOC)
  async recover(
    @Body() body: RecoverDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @UserAgent() userAgent?: string,
  ): Promise<AuthUserDto> {
    // Tope global de códigos fallidos (todas las IP): frena una búsqueda
    // distribuida del espacio de códigos.
    this.rateLimits.assertOpen('recoverFailuresGlobal', 'all', res);
    let user: User;
    try {
      user = await this.guests.findByRecoveryCode(body.code);
    } catch (error) {
      if (error instanceof AppError) {
        this.rateLimits.record('recoverFailuresGlobal', 'all');
      }
      throw error;
    }
    await this.sessions.destroyFromRequest(req);
    await this.sessions.create(user.id, user.kind, res, userAgent);
    return { user: toMeDto(user) };
  }

  @Get('default-user')
  @ApiOperation({
    summary: 'Si se puede "Continuar como …" el usuario fijo',
    description:
      '`available` es true solo si `DEFAULT_USER_ID` está configurado, el usuario existe y es invitado.',
  })
  @ApiOkResponse({ type: DefaultUserDto })
  async defaultUser(): Promise<DefaultUserDto> {
    const user = await this.guests.findDefaultUser();
    return { available: user !== null, name: user?.name ?? null };
  }

  @Post('default-user/claim')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RateLimitGuard)
  @RateLimit('defaultUserClaim')
  @ApiOperation({
    summary: 'Entra como el usuario fijo',
    description:
      'Crea una sesión para el usuario de `DEFAULT_USER_ID` (cookie `fluento_session`). Si la cookie traía otra sesión, la cierra.',
  })
  @ApiOkResponse({ type: AuthUserDto })
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description: 'DEFAULT_USER_NOT_AVAILABLE: no hay usuario fijo disponible.',
  })
  @ApiForbiddenResponse(FORBIDDEN_ORIGIN_DOC)
  @ApiTooManyRequestsResponse(TOO_MANY_DOC)
  async claimDefaultUser(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @UserAgent() userAgent?: string,
  ): Promise<AuthUserDto> {
    const user = await this.guests.requireDefaultUser();
    await this.sessions.destroyFromRequest(req);
    await this.sessions.create(user.id, user.kind, res, userAgent);
    return { user: toMeDto(user) };
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Cierra la sesión actual',
    description:
      'Borra la sesión de la cookie (si hay) y limpia la cookie. Es idempotente: sin sesión también responde 204.',
  })
  @ApiNoContentResponse({ description: 'Sesión cerrada.' })
  @ApiForbiddenResponse(FORBIDDEN_ORIGIN_DOC)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.sessions.destroyFromRequest(req);
    this.sessions.clearCookie(res);
  }
}
