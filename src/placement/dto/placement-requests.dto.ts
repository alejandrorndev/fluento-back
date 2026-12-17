import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

/** Más descriptores "Puedo…" de los que muestra el front. */
const MAX_SELF_ASSESSMENT = 30;

/** Cuerpo de `POST /placement/attempts`. */
export class StartPlacementAttemptDto {
  @ApiProperty({
    description:
      '`true` si el navegador tiene voz en inglés. Con `false`, cada ítem de escucha se cambia por uno de lectura del mismo nivel y el resultado indica que no incluye comprensión auditiva. Solo cuenta al crear el intento.',
    example: true,
  })
  @IsBoolean()
  listening: boolean;

  @ApiPropertyOptional({
    type: [String],
    maxItems: MAX_SELF_ASSESSMENT,
    description:
      'Autoevaluación "Puedo…" opcional (claves o textos de los descriptores marcados). Se guarda para análisis; no cambia el examen.',
    example: ['a1-introduce-myself', 'a2-describe-my-routine'],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_SELF_ASSESSMENT)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  selfAssessment?: string[];
}

/** Parámetro `:id` de las rutas de un intento. */
export class PlacementAttemptIdParamsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id: string;
}

/** Cuerpo de `POST /placement/attempts/:id/answers`. */
export class PlacementAnswerDto {
  @ApiProperty({
    description: 'El `id` de la pregunta (de `items` de la etapa actual).',
    example: 's1a-01',
    maxLength: 40,
  })
  @IsString()
  @MaxLength(40)
  @Matches(/^[a-z0-9-]+$/, {
    message: 'itemId must contain only lowercase letters, digits and hyphens',
  })
  itemId: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'El `optionId` elegido, o `null` para "No lo sé" (cuenta como fallo). Es obligatorio enviarlo: omitirlo da 400.',
    example: null,
  })
  @ValidateIf((dto: PlacementAnswerDto) => dto.optionId !== null)
  @IsUUID()
  optionId: string | null;
}

/** Cuerpo de `POST /placement/attempts/:id/apply`. */
export class ApplyPlacementDto {
  @ApiProperty({
    description:
      '`true`: el nivel del usuario pasa a ser el del resultado (`levelSource: placement`), también si es igual al actual (queda como elegido). `false`: lo rechaza y conserva su nivel.',
    example: true,
  })
  @IsBoolean()
  accept: boolean;
}
