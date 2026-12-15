import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { UserAgent } from './user-agent.decorator.js';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ErrorResponseDto } from '../common/errors/error-response.dto.js';
import { CurrentUser } from '../users/current-user.decorator.js';
import { MeDto } from '../users/dto/me.dto.js';
import type { User } from '../users/user.entity.js';
import { AccountService } from './account.service.js';
import type { AuthSession } from './auth-session.js';
import { CurrentSession } from './current-session.decorator.js';
import {
  ChangeEmailDto,
  ChangePasswordDto,
  DeleteMeDto,
  LoginDto,
  RegisterDto,
  RegisterResponseDto,
} from './dto/account.dto.js';
import { AuthUserDto } from './dto/auth.dto.js';
import { Public } from './public.decorator.js';
import { RateLimit } from './rate-limit.decorator.js';
import { RateLimitGuard, RateLimitPolicy } from './rate-limit.guard.js';
import { ipRateLimitKey } from './client-ip.js';

const UNAUTHENTICATED_DOC = {
  type: ErrorResponseDto,
  description: 'UNAUTHENTICATED: no hay sesión.',
};
const FORBIDDEN_DOC = {
  type: ErrorResponseDto,
  description:
    'WRONG_PASSWORD: la contraseña actual no es correcta. FORBIDDEN_ORIGIN: el header `Origin` no es el de la app.',
};
const TOO_MANY_DOC = {
  type: ErrorResponseDto,
  description:
    'TOO_MANY_ATTEMPTS: demasiados intentos; el header `Retry-After` dice cuántos segundos esperar.',
};
const NOT_REGISTERED_DOC =
  'NOT_REGISTERED: el usuario es invitado; primero debe crear su cuenta.';

/** Registro, login y cierre de todas las sesiones (fase 5, corte 15). */
@ApiTags('auth')
@Controller('auth')
export class AccountController {
  constructor(
    private readonly account: AccountService,
    private readonly rateLimits: RateLimitPolicy,
  ) {}

  @Post('register')
  // Por usuario (el guard) y por IP (abajo): frena la enumeración de correos
  // y el gasto de argon2.
  @UseGuards(RateLimitGuard)
  @RateLimit('register', { by: 'user' })
  @ApiOperation({
    summary: 'Convierte al invitado actual en una cuenta registrada',
    description:
      'Mismo usuario y mismo progreso. Anula el código de recuperación y cambia la sesión de invitado por una de registrado (30 días, nueva cookie `fluento_session`). Desbloquea `account-created`.',
  })
  @ApiCreatedResponse({ type: RegisterResponseDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: el correo no es válido o la contraseña no tiene de 8 a 128 caracteres.',
  })
  @ApiUnauthorizedResponse(UNAUTHENTICATED_DOC)
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description:
      'ALREADY_REGISTERED: el usuario ya tiene cuenta. EMAIL_TAKEN: otra cuenta usa ese correo (sin distinguir mayúsculas).',
  })
  @ApiTooManyRequestsResponse(TOO_MANY_DOC)
  register(
    @CurrentUser() user: User,
    @Body() body: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @UserAgent() userAgent?: string,
  ): Promise<RegisterResponseDto> {
    this.rateLimits.hit(
      'register',
      `ip:${ipRateLimitKey(req.ip ?? req.socket?.remoteAddress)}`,
      res,
    );
    return this.account.register(user, body, res, userAgent ?? null);
  }

  @Post('login')
  @Public()
  @HttpCode(HttpStatus.OK)
  @UseGuards(RateLimitGuard)
  @RateLimit('login')
  @ApiOperation({
    summary: 'Inicia sesión con correo y contraseña',
    description:
      'Crea una sesión de registrado (cookie `fluento_session`). Si la cookie traía otra sesión, la cierra; un invitado no se borra (sigue disponible con su código).',
  })
  @ApiOkResponse({ type: AuthUserDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'VALIDATION_ERROR: falta el correo o la contraseña.',
  })
  @ApiUnauthorizedResponse({
    type: ErrorResponseDto,
    description:
      'INVALID_CREDENTIALS: el correo o la contraseña no son correctos (mismo mensaje en ambos casos).',
  })
  @ApiForbiddenResponse({
    type: ErrorResponseDto,
    description: 'FORBIDDEN_ORIGIN: el header `Origin` no es el de la app.',
  })
  @ApiTooManyRequestsResponse({
    type: ErrorResponseDto,
    description:
      'TOO_MANY_ATTEMPTS: demasiados intentos desde esta IP; el header `Retry-After` dice cuántos segundos esperar.',
  })
  login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @UserAgent() userAgent?: string,
  ): Promise<AuthUserDto> {
    return this.account.login(body, req, res, userAgent ?? null);
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Cierra la sesión en todos los dispositivos',
    description:
      'Borra todas las sesiones del usuario, incluida la actual, y limpia la cookie.',
  })
  @ApiNoContentResponse({ description: 'Sesiones cerradas.' })
  @ApiUnauthorizedResponse(UNAUTHENTICATED_DOC)
  logoutAll(
    @CurrentUser() user: User,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    return this.account.logoutAll(user, res);
  }
}

/** Correo, contraseña y borrado de la cuenta actual (fase 5, corte 15). */
@ApiTags('me')
@Controller('me')
export class MeAccountController {
  constructor(private readonly account: AccountService) {}

  @Patch('email')
  @UseGuards(RateLimitGuard)
  @RateLimit('passwordCheck', { by: 'user' })
  @ApiTooManyRequestsResponse(TOO_MANY_DOC)
  @ApiOperation({
    summary: 'Cambia el correo de la cuenta',
    description: 'Solo para registrados; pide la contraseña actual.',
  })
  @ApiOkResponse({ type: MeDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: el correo no es válido o falta `currentPassword`.',
  })
  @ApiUnauthorizedResponse(UNAUTHENTICATED_DOC)
  @ApiForbiddenResponse(FORBIDDEN_DOC)
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: `${NOT_REGISTERED_DOC} EMAIL_TAKEN: otra cuenta usa ese correo.`,
  })
  changeEmail(
    @CurrentUser() user: User,
    @Body() body: ChangeEmailDto,
  ): Promise<MeDto> {
    return this.account.changeEmail(user, body);
  }

  @Patch('password')
  @UseGuards(RateLimitGuard)
  @RateLimit('passwordCheck', { by: 'user' })
  @ApiTooManyRequestsResponse(TOO_MANY_DOC)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Cambia la contraseña de la cuenta',
    description:
      'Solo para registrados; pide la contraseña actual. Cierra las demás sesiones; la actual sigue abierta.',
  })
  @ApiNoContentResponse({ description: 'Contraseña cambiada.' })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: falta `currentPassword` o la nueva no tiene de 8 a 128 caracteres.',
  })
  @ApiUnauthorizedResponse(UNAUTHENTICATED_DOC)
  @ApiForbiddenResponse(FORBIDDEN_DOC)
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: NOT_REGISTERED_DOC,
  })
  changePassword(
    @CurrentUser() user: User,
    @CurrentSession() session: AuthSession | null,
    @Body() body: ChangePasswordDto,
  ): Promise<void> {
    return this.account.changePassword(user, session, body);
  }

  @Delete()
  @UseGuards(RateLimitGuard)
  @RateLimit('passwordCheck', { by: 'user' })
  @ApiTooManyRequestsResponse(TOO_MANY_DOC)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Borra la cuenta y todo su progreso',
    description:
      'Un registrado confirma con `password`; un invitado, con `confirm: "BORRAR"`. Borra el usuario (el progreso y las sesiones se van en cascada) y limpia la cookie.',
  })
  @ApiNoContentResponse({ description: 'Cuenta borrada.' })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: un registrado no envió `password`, o un invitado no envió `confirm: "BORRAR"`.',
  })
  @ApiUnauthorizedResponse(UNAUTHENTICATED_DOC)
  @ApiForbiddenResponse(FORBIDDEN_DOC)
  deleteAccount(
    @CurrentUser() user: User,
    @Body() body: DeleteMeDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    return this.account.deleteAccount(user, body, res);
  }
}
