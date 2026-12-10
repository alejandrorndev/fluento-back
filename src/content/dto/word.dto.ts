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
}

/** Una página de palabras. */
export class WordPageDto {
  @ApiProperty({ type: [WordDto] })
  items: WordDto[];

  @ApiProperty({
    description: 'Palabras que cumplen los filtros.',
    example: 300,
  })
  total: number;

  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 20 })
  pageSize: number;
}
