import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsString, Length, ValidateIf } from 'class-validator';
import {
  CEFR_LEVELS,
  type CefrLevel,
  SELECTABLE_CEFR_LEVELS,
  type SelectableCefrLevel,
} from '../../common/cefr-level.js';
import { LEVEL_SOURCES, type LevelSource } from '../level-source.js';
import { USER_KINDS, type UserKind } from '../user-kind.js';
import type { User } from '../user.entity.js';

/** Largo del nombre del usuario, ya recortado (igual que al crear el invitado). */
export const USER_NAME_MIN_LENGTH = 2;
export const USER_NAME_MAX_LENGTH = 30;

/**
 * Cuerpo de `PATCH /me`: el nombre, el nivel o ambos. Sin ninguno de los dos
 * responde 400 (en `cefrLevel`, como antes del corte 15).
 */
export class UpdateMeDto {
  @ApiPropertyOptional({
    minLength: USER_NAME_MIN_LENGTH,
    maxLength: USER_NAME_MAX_LENGTH,
    example: 'Ana',
    description: 'Nombre que muestra la app. Se recorta.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  // `null` no se acepta: solo se omite si no viene.
  @ValidateIf((body: UpdateMeDto) => body.name !== undefined)
  @IsString()
  @Length(USER_NAME_MIN_LENGTH, USER_NAME_MAX_LENGTH)
  name?: string;

  @ApiPropertyOptional({
    enum: SELECTABLE_CEFR_LEVELS,
    example: 'A1',
    description:
      'Nivel de inglés elegido por el usuario. Aplica desde la siguiente sesión. Obligatorio si no se envía `name`.',
  })
  @ValidateIf(
    (body: UpdateMeDto) =>
      body.cefrLevel !== undefined || body.name === undefined,
  )
  @IsIn(SELECTABLE_CEFR_LEVELS)
  cefrLevel?: SelectableCefrLevel;
}

/** Perfil del usuario actual. */
export class MeDto {
  @ApiProperty({ example: 'Estudiante' })
  name: string;

  @ApiProperty({ enum: CEFR_LEVELS, example: 'A1' })
  cefrLevel: CefrLevel;

  @ApiProperty({
    description:
      'El usuario ya eligió su nivel. Si es false, la app le pregunta antes de estudiar.',
    example: true,
  })
  levelChosen: boolean;

  @ApiProperty({
    enum: LEVEL_SOURCES,
    enumName: 'LevelSource',
    nullable: true,
    description:
      'De dónde salió el nivel: `default` (lo puso la app), `manual` (lo eligió el usuario) o `placement` (examen de nivel).',
    example: 'default',
  })
  levelSource: LevelSource | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'Cuándo eligió el usuario su nivel por última vez (ISO 8601); null si nunca lo eligió.',
    example: null,
  })
  levelChosenAt: string | null;

  @ApiProperty({
    enum: USER_KINDS,
    enumName: 'UserKind',
    description: 'Invitado (sin cuenta) o registrado.',
    example: 'guest',
  })
  kind: UserKind;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Correo del usuario registrado; null si es invitado.',
    example: null,
  })
  email: string | null;

  @ApiProperty({
    description:
      'El invitado tiene un código de recuperación vigente. El código solo se muestra al crearlo.',
    example: true,
  })
  hasRecoveryCode: boolean;
}

/** Nombre, nivel y si lo eligió: lo que usa el saludo del panel. */
export interface MeSummary {
  name: string;
  cefrLevel: CefrLevel;
  levelChosen: boolean;
}

/** El resumen del usuario para el panel (`DashboardUserDto`). */
export function toMeSummary(user: User): MeSummary {
  return {
    name: user.name,
    cefrLevel: user.cefrLevel,
    levelChosen: user.levelChosenAt !== null,
  };
}

/** El perfil del usuario actual (`GET /me`). */
export function toMeDto(user: User): MeDto {
  return {
    ...toMeSummary(user),
    levelSource: user.levelSource ?? null,
    levelChosenAt: user.levelChosenAt?.toISOString() ?? null,
    kind: user.kind,
    email: user.email,
    hasRecoveryCode: user.recoveryCodeHash !== null,
  };
}
