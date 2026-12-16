import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, Length, MaxLength } from 'class-validator';
import {
  EMAIL_MAX_LENGTH,
  EMAIL_PROPERTY,
  NEW_PASSWORD_PROPERTY,
  NormalizeEmail,
} from './account.dto.js';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '../password-hasher.js';

/** Largo máximo aceptado del token del enlace (el real tiene 43 caracteres). */
export const PASSWORD_RESET_TOKEN_MAX_LENGTH = 128;

/** Cuerpo de `POST /auth/password-reset/request`. */
export class PasswordResetRequestDto {
  @ApiProperty(EMAIL_PROPERTY)
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(EMAIL_MAX_LENGTH)
  email: string;
}

/** Cuerpo de `POST /auth/password-reset/verify`: solo el token del enlace. */
export class PasswordResetVerifyDto {
  @ApiProperty({
    description: 'El token del enlace del correo (`?token=`).',
    maxLength: PASSWORD_RESET_TOKEN_MAX_LENGTH,
    example: 'q3Jx0m2Vb1d8Zl0eKk9yWf4cTt7uRr6sPp5oOn3mLk2',
  })
  @IsString()
  @Length(1, PASSWORD_RESET_TOKEN_MAX_LENGTH)
  token: string;
}

/**
 * Cuerpo de `POST /auth/password-reset/confirm`: el token (misma validación
 * que en `verify`) y la contraseña nueva.
 */
export class PasswordResetConfirmDto extends PasswordResetVerifyDto {
  @ApiProperty(NEW_PASSWORD_PROPERTY)
  @IsString()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH)
  newPassword: string;
}
