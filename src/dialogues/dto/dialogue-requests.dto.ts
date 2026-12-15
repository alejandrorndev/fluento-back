import { ApiProperty } from '@nestjs/swagger';
import { IsUUID, Matches, MaxLength } from 'class-validator';

/** Parámetro `:slug` de las rutas de un diálogo. */
export class DialogueSlugParamsDto {
  @ApiProperty({ example: 'job-interview-intro', maxLength: 100 })
  @MaxLength(100)
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, {
    message: 'slug must contain only lowercase letters, digits and hyphens',
  })
  slug: string;
}

/** Parámetro `:id` de las rutas de una partida. */
export class DialogueRunIdParamsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id: string;
}

/** Cuerpo de `POST /dialogue-runs/:id/choices`. */
export class SubmitDialogueChoiceDto {
  @ApiProperty({
    format: 'uuid',
    description: 'El `id` de una de las opciones del nodo actual.',
  })
  @IsUUID()
  choiceId: string;
}
