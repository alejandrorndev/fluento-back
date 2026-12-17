import {
  ApiExtraModels,
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
} from '@nestjs/swagger';
import type {
  ErrorDetail,
  ErrorDetails,
  ErrorResponseBody,
} from './app-error.js';

export class ErrorDetailDto implements ErrorDetail {
  @ApiProperty({
    description: 'Campo con errores (ruta con puntos si es anidado).',
    example: 'topicId',
  })
  field: string;

  @ApiProperty({ type: [String], example: ['topicId must be a UUID'] })
  messages: string[];
}

/** Formato único de las respuestas de error (spec, sección 5.3). */
@ApiExtraModels(ErrorDetailDto)
export class ErrorResponseDto implements ErrorResponseBody {
  @ApiProperty({ description: 'Código HTTP.', example: 400 })
  statusCode: number;

  @ApiProperty({
    description: 'Código estable del error.',
    example: 'VALIDATION_ERROR',
  })
  code: string;

  @ApiProperty({
    description: 'Mensaje para mostrar al usuario, en español.',
    example: 'Los datos enviados no son válidos.',
  })
  message: string;

  @ApiPropertyOptional({
    description:
      'Errores por campo en VALIDATION_ERROR (array). Algunos errores de ' +
      'negocio envían en su lugar un objeto con datos: ' +
      'CONTENT_LEVEL_LOCKED → { requiredLevel }, NOTHING_TO_STUDY → ' +
      "{ reason: 'up-to-date' | 'level-exhausted' | 'extra-limit' | 'no-challenge' | 'challenge-limit' }.",
    oneOf: [
      { type: 'array', items: { $ref: getSchemaPath(ErrorDetailDto) } },
      { type: 'object', additionalProperties: true },
    ],
  })
  details?: ErrorDetails;
}
