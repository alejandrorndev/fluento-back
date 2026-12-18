import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

/** Parámetro `:id` de las rutas de una sesión de Escuchar. */
export class ListeningSessionIdParamsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id: string;
}

/** Cuerpo de `POST /listening/sessions/:id/answers`. */
export class SubmitListeningAnswerDto {
  @ApiProperty({
    format: 'uuid',
    description: 'El `id` del ítem que se responde.',
  })
  @IsUUID()
  itemId: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Ítem `choose`: el `id` de la opción elegida. Obligatorio en un `choose` y prohibido en un `dictation`.',
  })
  @IsOptional()
  @IsUUID()
  optionId?: string;

  @ApiPropertyOptional({
    maxLength: 200,
    description:
      'Ítem `dictation`: lo que escribió el usuario. Obligatorio en un `dictation` y prohibido en un `choose`; vacío ("") si no lo entendió: se registra como `skipped` (ni acierto ni fallo).',
    example: 'We had to postpone the meeting until Friday.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  text?: string;
}
