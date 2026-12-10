import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import {
  CEFR_LEVELS,
  type CefrLevel,
  SELECTABLE_CEFR_LEVELS,
  type SelectableCefrLevel,
} from '../../common/cefr-level.js';
import type { User } from '../user.entity.js';

/** Cuerpo de `PATCH /me`. */
export class UpdateMeDto {
  @ApiProperty({
    enum: SELECTABLE_CEFR_LEVELS,
    example: 'A1',
    description:
      'Nivel de inglés elegido por el usuario. Aplica desde la siguiente sesión.',
  })
  @IsIn(SELECTABLE_CEFR_LEVELS)
  cefrLevel: SelectableCefrLevel;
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
}

/** El perfil público del usuario. */
export function toMeDto(user: User): MeDto {
  return {
    name: user.name,
    cefrLevel: user.cefrLevel,
    levelChosen: user.levelChosenAt !== null,
  };
}
