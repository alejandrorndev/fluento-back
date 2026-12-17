import { ApiProperty } from '@nestjs/swagger';
import {
  AchievementDto,
  NEW_ACHIEVEMENTS_PROPERTY,
} from '../../achievements/dto/achievement.dto.js';
import { CEFR_LEVELS, type CefrLevel } from '../../common/cefr-level.js';
import { LEVEL_STATES, type LevelState } from '../../common/level-window.js';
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
    type: String,
    nullable: true,
    description:
      'Frase de ejemplo, sin marcas. Siempre presente en las palabras del seed; null en una palabra propia sin ejemplo.',
    example: 'We had to postpone the meeting until Friday.',
  })
  exampleEn: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Traducción del ejemplo. Siempre presente en las palabras del seed; null en una palabra propia sin ella.',
    example: 'Tuvimos que posponer la reunión hasta el viernes.',
  })
  exampleEs: string | null;

  @ApiProperty({ enum: PARTS_OF_SPEECH, example: 'verb' })
  partOfSpeech: PartOfSpeech;

  @ApiProperty({ enum: CEFR_LEVELS, example: 'B1' })
  cefrLevel: CefrLevel;

  @ApiProperty({
    enum: LEVEL_STATES,
    description:
      'Estado según el nivel del usuario: `available` (su nivel o inferior, o palabra propia), `challenge` (un nivel por encima) o `locked` (dos o más por encima).',
    example: 'available',
  })
  levelState: LevelState;

  @ApiProperty({ type: WordTopicDto })
  topic: WordTopicDto;

  @ApiProperty({
    description:
      'Palabra propia del usuario actual (tema `my-words`); se puede editar y borrar en `/my-words`.',
    example: false,
  })
  isMine: boolean;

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

/** Respuesta de `POST /my-words`: la palabra creada. */
export class CreatedMyWordDto extends WordDto {
  @ApiProperty(NEW_ACHIEVEMENTS_PROPERTY)
  newAchievements: AchievementDto[];
}
