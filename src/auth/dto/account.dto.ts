import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Length,
  MaxLength,
} from 'class-validator';
import { AchievementDto } from '../../achievements/dto/achievement.dto.js';
import { MeDto } from '../../users/dto/me.dto.js';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '../password-hasher.js';

/** Largo máximo de un correo (RFC 5321). */
export const EMAIL_MAX_LENGTH = 254;

/** Texto que un invitado escribe para confirmar que borra su cuenta. */
export const DELETE_CONFIRMATION = 'BORRAR';

/** Un correo se guarda y se busca recortado y en minúsculas. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export const NormalizeEmail = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeEmail(value) : value,
  );

export const EMAIL_PROPERTY = {
  example: 'ana@example.com',
  maxLength: EMAIL_MAX_LENGTH,
  description: 'Se recorta y se guarda en minúsculas.',
} as const;

export const NEW_PASSWORD_PROPERTY = {
  minLength: PASSWORD_MIN_LENGTH,
  maxLength: PASSWORD_MAX_LENGTH,
  example: 'una-clave-larga',
} as const;

/** Cuerpo de `POST /auth/register`. */
export class RegisterDto {
  @ApiProperty(EMAIL_PROPERTY)
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(EMAIL_MAX_LENGTH)
  email: string;

  @ApiProperty(NEW_PASSWORD_PROPERTY)
  @IsString()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH)
  password: string;
}

/** Cuerpo de `POST /auth/login`. */
export class LoginDto {
  @ApiProperty(EMAIL_PROPERTY)
  @NormalizeEmail()
  @IsString()
  @Length(1, EMAIL_MAX_LENGTH)
  email: string;

  @ApiProperty({ maxLength: PASSWORD_MAX_LENGTH, example: 'una-clave-larga' })
  @IsString()
  @Length(1, PASSWORD_MAX_LENGTH)
  password: string;
}

/** Cuerpo de `PATCH /me/email`. */
export class ChangeEmailDto {
  @ApiProperty(EMAIL_PROPERTY)
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(EMAIL_MAX_LENGTH)
  email: string;

  @ApiProperty({
    maxLength: PASSWORD_MAX_LENGTH,
    description: 'Contraseña actual.',
  })
  @IsString()
  @Length(1, PASSWORD_MAX_LENGTH)
  currentPassword: string;
}

/** Cuerpo de `PATCH /me/password`. */
export class ChangePasswordDto {
  @ApiProperty({ maxLength: PASSWORD_MAX_LENGTH })
  @IsString()
  @Length(1, PASSWORD_MAX_LENGTH)
  currentPassword: string;

  @ApiProperty(NEW_PASSWORD_PROPERTY)
  @IsString()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH)
  newPassword: string;
}

/**
 * Cuerpo de `DELETE /me`: un registrado manda `password`; un invitado,
 * `confirm: "BORRAR"`.
 */
export class DeleteMeDto {
  @ApiPropertyOptional({
    maxLength: PASSWORD_MAX_LENGTH,
    description: 'Contraseña actual. Obligatoria si la cuenta está registrada.',
  })
  @IsOptional()
  @IsString()
  @Length(1, PASSWORD_MAX_LENGTH)
  password?: string;

  @ApiPropertyOptional({
    enum: [DELETE_CONFIRMATION],
    description: 'Obligatorio si el usuario es invitado.',
  })
  @IsOptional()
  @IsIn([DELETE_CONFIRMATION])
  confirm?: typeof DELETE_CONFIRMATION;
}

/** Respuesta de `POST /auth/register`. */
export class RegisterResponseDto {
  @ApiProperty({ type: MeDto })
  user: MeDto;

  @ApiProperty({
    type: [AchievementDto],
    description: 'Logros recién desbloqueados; incluye `account-created`.',
  })
  newAchievements: AchievementDto[];
}
