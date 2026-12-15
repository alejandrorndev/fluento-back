import { ApiProperty } from '@nestjs/swagger';
import { IsUUID, Matches, MaxLength } from 'class-validator';

/** Parámetro `:slug` de las rutas de una historia. */
export class StorySlugParamsDto {
  @ApiProperty({ example: 'the-lost-laptop', maxLength: 100 })
  @MaxLength(100)
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, {
    message: 'slug must contain only lowercase letters, digits and hyphens',
  })
  slug: string;
}

/** Parámetro `:id` de las rutas de una lectura. */
export class StoryRunIdParamsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id: string;
}

/** Cuerpo de `POST /story-runs/:id/answer` y `POST /story-runs/:id/decide`. */
export class SubmitStoryOptionDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'El `id` de una de las opciones (de la pregunta o de la decisión) del nodo actual.',
  })
  @IsUUID()
  optionId: string;
}
