import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

/** Más ejercicios de los que puede tener una lección. */
const MAX_ANSWERS = 50;
/** Más palabras de las que puede tener un `order`. */
const MAX_WORD_IDS = 20;

/** Parámetro `:slug` de las rutas de una lección. */
export class GrammarLessonSlugParamsDto {
  @ApiProperty({ example: 'verb-to-be', maxLength: 100 })
  @MaxLength(100)
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, {
    message: 'slug must contain only lowercase letters, digits and hyphens',
  })
  slug: string;
}

/** Parámetro `:id` de las rutas de un intento. */
export class GrammarAttemptIdParamsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id: string;
}

/** Respuesta a un ejercicio del intento. */
export class GrammarAnswerDto {
  @ApiProperty({ format: 'uuid', description: 'Ejercicio del intento.' })
  @IsUUID()
  exerciseId: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Solo en `choice` (y obligatorio ahí): el `id` de la opción elegida.',
  })
  @IsOptional()
  @IsUUID()
  optionId?: string;

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    maxItems: MAX_WORD_IDS,
    description:
      'Solo en `order` (y obligatorio ahí): los `id` de las palabras en el orden armado, usando cada palabra exactamente una vez.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_WORD_IDS)
  @IsUUID('all', { each: true })
  wordIds?: string[];
}

/**
 * Cuerpo de `POST /grammar/attempts/:id/submit`: opcional. Lo normal es
 * terminar sin cuerpo tras responder cada ejercicio con `/answers`.
 */
export class SubmitGrammarAttemptDto {
  @ApiPropertyOptional({
    type: [GrammarAnswerDto],
    minItems: 1,
    maxItems: MAX_ANSWERS,
    description:
      'Compatibilidad: respuestas de los ejercicios que aún no tienen una guardada (una por ejercicio). Las de ejercicios ya respondidos se ignoran.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ANSWERS)
  @ValidateNested({ each: true })
  @Type(() => GrammarAnswerDto)
  answers?: GrammarAnswerDto[];
}
