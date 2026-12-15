import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { gameConfig } from '../../common/game.config.js';

const { maxAlternatives, maxAlternativeLength } = gameConfig.pronunciation;

/** Parámetro `:id` de las rutas de una sesión. */
export class PronunciationSessionIdParamsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id: string;
}

/** Parámetros de `POST /pronunciation/sessions/:id/items/:itemId/skip`. */
export class PronunciationItemParamsDto extends PronunciationSessionIdParamsDto {
  @ApiProperty({ format: 'uuid', description: 'El `itemId` de un ítem.' })
  @IsUUID()
  itemId: string;
}

/** Cuerpo de `POST /pronunciation/sessions/:id/attempts`. */
export class CreatePronunciationAttemptDto {
  @ApiProperty({
    format: 'uuid',
    description: 'El `itemId` de un ítem de la sesión.',
  })
  @IsUUID()
  itemId: string;

  @ApiProperty({
    type: [String],
    minItems: 1,
    maxItems: maxAlternatives,
    description: `Lo que reconoció el navegador: de 1 a ${maxAlternatives} alternativas (la más probable primero), cada una de 1 a ${maxAlternativeLength} caracteres y con algo de texto (no solo espacios).`,
    example: ['I need to book a hotel room', 'I need to look a hotel room'],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(maxAlternatives)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @Matches(/\S/, {
    each: true,
    message: 'each value in alternatives must contain text',
  })
  @MaxLength(maxAlternativeLength, { each: true })
  alternatives: string[];
}
