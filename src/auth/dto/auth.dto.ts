import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length, MaxLength } from 'class-validator';
import { MeDto } from '../../users/dto/me.dto.js';
import { authConfig } from '../auth.config.js';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Cuerpo de `POST /auth/guest`. */
export class CreateGuestDto {
  @ApiProperty({
    minLength: authConfig.guestName.min,
    maxLength: authConfig.guestName.max,
    example: 'Ana',
    description: 'Nombre del invitado. Se recortan los espacios de los lados.',
  })
  @Transform(trim)
  @IsString()
  @Length(authConfig.guestName.min, authConfig.guestName.max)
  name: string;
}

/** Cuerpo de `POST /auth/recover`. */
export class RecoverDto {
  @ApiProperty({
    example: 'luna-tigre-47',
    description:
      'Código de recuperación. Se normaliza: minúsculas y guiones entre las partes.',
    maxLength: 100,
  })
  @IsString()
  @MaxLength(100)
  code: string;
}

/** Usuario de la sesión recién creada. */
export class AuthUserDto {
  @ApiProperty({ type: MeDto })
  user: MeDto;
}

/** Respuesta de `POST /auth/guest`. */
export class GuestCreatedDto extends AuthUserDto {
  @ApiProperty({
    example: 'luna-tigre-47',
    description:
      'Código para volver a entrar sin cuenta. Solo se muestra esta vez.',
  })
  recoveryCode: string;
}

/** Respuesta de `GET /auth/default-user`. */
export class DefaultUserDto {
  @ApiProperty({
    description:
      'Hay un usuario fijo (`DEFAULT_USER_ID`) invitado al que se puede entrar con "Continuar como …".',
    example: true,
  })
  available: boolean;

  @ApiProperty({ type: String, nullable: true, example: 'Estudiante' })
  name: string | null;
}

/** Respuesta de `POST /me/recovery-code`. */
export class RecoveryCodeDto {
  @ApiProperty({
    example: 'luna-tigre-47',
    description:
      'Código nuevo; el anterior deja de servir. Solo se muestra esta vez.',
  })
  recoveryCode: string;
}
