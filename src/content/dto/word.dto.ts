import { ApiProperty } from '@nestjs/swagger';
import { CEFR_LEVELS, type CefrLevel } from '../../common/cefr-level.js';
import { PARTS_OF_SPEECH, type PartOfSpeech } from '../content.enums.js';

/** El tema de una palabra, resumido. */
export class WordTopicDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'meetings' })
  slug: string;

  @ApiProperty({ example: 'Reuniones' })
  name: string;
}

/** Progreso del usuario con una palabra que ya empezó (`user_words`). */
export class WordProgressDto {
  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: 5,
    description: 'Caja de Leitner; 5 es "dominada".',
    example: 2,
  })
  box: number;

  @ApiProperty({
    format: 'date',
    description:
      'Día del próximo repaso (`YYYY-MM-DD`, en la zona del usuario).',
    example: '2026-12-12',
  })
  nextReviewOn: string;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Aciertos, sin contar reintentos.',
    example: 3,
  })
  correctCount: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Fallos, sin contar reintentos.',
    example: 1,
  })
  wrongCount: number;
}

export class WordDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'postpone' })
  term: string;

  @ApiProperty({ example: 'posponer' })
  meaningEs: string;

  @ApiProperty({
    description: 'Frase de ejemplo, sin marcas.',
    example: 'We had to postpone the meeting until Friday.',
  })
  exampleEn: string;

  @ApiProperty({ enum: PARTS_OF_SPEECH, example: 'verb' })
  partOfSpeech: PartOfSpeech;

  @ApiProperty({ enum: CEFR_LEVELS, example: 'B1' })
  cefrLevel: CefrLevel;

  @ApiProperty({ type: WordTopicDto })
  topic: WordTopicDto;

  @ApiProperty({
    type: WordProgressDto,
    nullable: true,
    description:
      'Progreso del usuario actual con la palabra; null si nunca la estudió.',
  })
  progress: WordProgressDto | null;
}

/** Una página de palabras. */
export class WordPageDto {
  @ApiProperty({ type: [WordDto] })
  items: WordDto[];

  @ApiProperty({
    description: 'Palabras que cumplen los filtros.',
    example: 420,
  })
  total: number;

  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 20 })
  pageSize: number;
}
