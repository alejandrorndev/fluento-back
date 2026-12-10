import { ApiProperty } from '@nestjs/swagger';
import { TOPIC_CATEGORIES, type TopicCategory } from '../content.enums.js';

/** Un tema con su cantidad de palabras y las que el usuario ya empezó. */
export class TopicDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({
    description:
      'Identificador estable. `my-words` es el tema "Mis palabras" con las palabras propias del usuario: va primero y solo aparece si el usuario tiene alguna.',
    example: 'meetings',
  })
  slug: string;

  @ApiProperty({ example: 'Reuniones' })
  name: string;

  @ApiProperty({ enum: TOPIC_CATEGORIES, example: 'work' })
  category: TopicCategory;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Palabras del tema que ve el usuario actual: las del seed y, en `my-words`, las suyas propias.',
    example: 35,
  })
  totalWords: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Palabras del tema que el usuario actual ya empezó (con fila en `user_words`).',
    example: 8,
  })
  startedWords: number;
}
