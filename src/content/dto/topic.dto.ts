import { ApiProperty } from '@nestjs/swagger';
import { TOPIC_CATEGORIES, type TopicCategory } from '../content.enums.js';

/** Un tema con su cantidad de palabras. */
export class TopicDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'meetings' })
  slug: string;

  @ApiProperty({ example: 'Reuniones' })
  name: string;

  @ApiProperty({ enum: TOPIC_CATEGORIES, example: 'work' })
  category: TopicCategory;

  @ApiProperty({ example: 25 })
  totalWords: number;
}
