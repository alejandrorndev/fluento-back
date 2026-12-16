import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { ErrorResponseDto } from '../common/errors/error-response.dto.js';
import {
  PasswordResetConfirmDto,
  PasswordResetRequestDto,
} from './dto/password-reset.dto.js';
import { PasswordResetService } from './password-reset.service.js';
import { Public } from './public.decorator.js';
import { RateLimit } from './rate-limit.decorator.js';
import { RateLimitGuard, RateLimitPolicy } from './rate-limit.guard.js';

const FORBIDDEN_ORIGIN_DOC = {
  type: ErrorResponseDto,
  description: 'FORBIDDEN_ORIGIN: el header `Origin` no es el de la app.',
};

/** Restablecer la contraseña por correo (fase 6). Rutas públicas. */
@ApiTags('auth')
@Public()
@Controller('auth/password-reset')
export class PasswordResetController {
  constructor(
    private readonly passwordReset: PasswordResetService,
    private readonly rateLimits: RateLimitPolicy,
  ) {}

  @Post('request')
  @HttpCode(HttpStatus.ACCEPTED)
  // Por IP (el guard) y por correo (abajo), exista o no la cuenta.
  @UseGuards(RateLimitGuard)
  @RateLimit('passwordResetRequest')
  @ApiOperation({
    summary: 'Pide el correo para restablecer la contraseña',
    description:
      'Responde 202 sin cuerpo exista o no una cuenta con ese correo. Si existe una cuenta registrada (sin distinguir mayúsculas), anula sus enlaces anteriores y le manda uno nuevo que caduca en 30 minutos. Un fallo del proveedor de correo no cambia la respuesta.',
  })
  @ApiAcceptedResponse({
    description: 'Solicitud recibida (no dice si el correo existe).',
  })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'VALIDATION_ERROR: el correo no es válido.',
  })
  @ApiForbiddenResponse(FORBIDDEN_ORIGIN_DOC)
  @ApiTooManyRequestsResponse({
    type: ErrorResponseDto,
    description:
      'TOO_MANY_ATTEMPTS: demasiadas solicitudes desde esta IP o para este correo; el header `Retry-After` dice cuántos segundos esperar.',
  })
  async request(
    @Body() body: PasswordResetRequestDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    this.rateLimits.hit('passwordResetEmail', `email:${body.email}`, res);
    await this.passwordReset.request(body.email);
  }

  @Post('confirm')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(RateLimitGuard)
  @RateLimit('passwordResetConfirm')
  @ApiOperation({
    summary: 'Elige una contraseña nueva con el token del correo',
    description:
      'Cambia la contraseña, invalida el enlace y cierra todas las sesiones de la cuenta. No inicia sesión: después se entra con `POST /auth/login`.',
  })
  @ApiNoContentResponse({ description: 'Contraseña cambiada.' })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'PASSWORD_RESET_TOKEN_INVALID: el token no existe, ya se usó o caducó. VALIDATION_ERROR: falta el token o la contraseña nueva no tiene de 8 a 128 caracteres.',
  })
  @ApiForbiddenResponse(FORBIDDEN_ORIGIN_DOC)
  @ApiTooManyRequestsResponse({
    type: ErrorResponseDto,
    description:
      'TOO_MANY_ATTEMPTS: demasiados intentos desde esta IP; el header `Retry-After` dice cuántos segundos esperar.',
  })
  confirm(@Body() body: PasswordResetConfirmDto): Promise<void> {
    return this.passwordReset.confirm(body.token, body.newPassword);
  }
}
