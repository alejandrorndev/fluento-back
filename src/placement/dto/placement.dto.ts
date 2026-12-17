import { ApiProperty } from '@nestjs/swagger';
import { CEFR_LEVELS, type CefrLevel } from '../../common/cefr-level.js';
import {
  PLACEMENT_APPLIED,
  PLACEMENT_ATTEMPT_STATUSES,
  type PlacementApplied,
  type PlacementAttemptStatus,
} from '../placement-attempt.types.js';
import {
  PLACEMENT_LEVELS,
  PLACEMENT_SKILLS,
  PLACEMENT_STAGES,
  type PlacementLevel,
  type PlacementSkill,
  type PlacementStage,
} from '../placement.enums.js';
import type { PlacementSuggestion } from '../placement.rules.js';

/*
 * DTO explícitos del examen de nivel. Ningún DTO anterior a `finish` lleva
 * la respuesta, si una opción es correcta ni el nivel de cada pregunta.
 */

const SUGGESTIONS: readonly PlacementSuggestion[] = ['raise', 'lower', 'same'];

/** Una opción de una pregunta (barajada, con id opaco propio del intento). */
export class PlacementOptionDto {
  @ApiProperty({ format: 'uuid' })
  optionId: string;

  @ApiProperty({ example: 'goes' })
  text: string;
}

/** Una pregunta tal como la ve el usuario: sin respuesta ni nivel. */
export class PlacementItemDto {
  @ApiProperty({ example: 's1a-01' })
  id: string;

  @ApiProperty({
    enum: PLACEMENT_SKILLS,
    description:
      '`grammar` (hueco `___` en `prompt`), `vocabulary`, `reading` (con `passage`) o `listening` (con `audioText`, que se lee con la voz del navegador y no se muestra; 2 reproducciones como mucho).',
    example: 'grammar',
  })
  skill: PlacementSkill;

  @ApiProperty({ example: 'She ___ to work every day.' })
  prompt: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Solo en `reading`: el texto que se lee.',
    example: null,
  })
  passage: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Solo en `listening`: lo que dice la voz. No se muestra en pantalla.',
    example: null,
  })
  audioText: string | null;

  @ApiProperty({
    type: [PlacementOptionDto],
    description: 'Las 4 opciones, barajadas.',
  })
  options: PlacementOptionDto[];
}

export class PlacementLevelScoreDto {
  @ApiProperty({ enum: PLACEMENT_LEVELS, example: 'A2' })
  level: PlacementLevel;

  @ApiProperty({ type: 'integer', minimum: 0, example: 7 })
  correct: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Preguntas de ese nivel (0 si no se preguntó).',
    example: 9,
  })
  asked: number;
}

export class PlacementSkillScoreDto {
  @ApiProperty({ enum: PLACEMENT_SKILLS, example: 'grammar' })
  skill: PlacementSkill;

  @ApiProperty({ type: 'integer', minimum: 0, example: 5 })
  correct: number;

  @ApiProperty({ type: 'integer', minimum: 1, example: 8 })
  asked: number;
}

/** Resultado de un intento terminado. */
export class PlacementResultDto {
  @ApiProperty({
    enum: PLACEMENT_LEVELS,
    description: 'Nivel estimado. Ningún nivel aprobado → `A1`.',
    example: 'A2',
  })
  level: PlacementLevel;

  @ApiProperty({
    description: '"B2 o superior" si `capped`; si no, el nivel.',
    example: 'A2',
  })
  label: string;

  @ApiProperty({
    description:
      'Aprobó el nivel más alto del bloque alto (B2): el examen no mide más arriba.',
    example: false,
  })
  capped: boolean;

  @ApiProperty({
    type: [PlacementLevelScoreDto],
    description: 'Los cuatro niveles, de A1 a B2.',
  })
  perLevel: PlacementLevelScoreDto[];

  @ApiProperty({
    type: [PlacementSkillScoreDto],
    description:
      'Solo las habilidades preguntadas (sin escucha no aparece `listening`).',
  })
  perSkill: PlacementSkillScoreDto[];

  @ApiProperty({
    description:
      '`false` si el examen se hizo sin voz: la escucha se cambió por lectura.',
    example: true,
  })
  listeningIncluded: boolean;

  @ApiProperty({
    enum: CEFR_LEVELS,
    description: 'Nivel del usuario al terminar el examen.',
    example: 'A1',
  })
  currentLevel: CefrLevel;

  @ApiProperty({
    enum: SUGGESTIONS,
    description:
      '`raise`: el resultado es mayor que `currentLevel`; `lower`: menor (bajar pide confirmar que las palabras de niveles superiores quedarán en pausa); `same`: igual.',
    example: 'raise',
  })
  suggestion: PlacementSuggestion;
}

/** Un intento, para empezarlo o retomarlo. */
export class PlacementAttemptDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({
    enum: PLACEMENT_ATTEMPT_STATUSES,
    description:
      '`stage1`/`stage2`: abierto en esa etapa. `finished`: terminado (con `result`). `abandoned`: quedó abierto más de 24 horas sin terminar.',
    example: 'stage1',
  })
  status: PlacementAttemptStatus;

  @ApiProperty({
    enum: PLACEMENT_STAGES,
    type: 'integer',
    nullable: true,
    description: 'Etapa en curso (1 o 2); null si no está abierto.',
    example: 1,
  })
  stage: PlacementStage | null;

  @ApiProperty({ example: true })
  listeningIncluded: boolean;

  @ApiProperty({
    type: [PlacementItemDto],
    description:
      'Preguntas de la etapa en curso, de la más fácil a la más difícil ([] si no está abierto).',
  })
  items: PlacementItemDto[];

  @ApiProperty({
    type: [String],
    description:
      'Ids de las preguntas de `items` ya respondidas (sin decir si se acertó). La siguiente es la primera de `items` que no está aquí.',
    example: [],
  })
  answeredItemIds: string[];

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Respuestas dadas en todo el intento (para "Pregunta N de M").',
    example: 0,
  })
  answeredCount: number;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description: 'Preguntas del examen completo (24 con el banco real).',
    example: 24,
  })
  totalItems: number;

  @ApiProperty({
    description:
      'Ya se respondieron todas las preguntas: falta `POST /placement/attempts/{id}/finish`.',
    example: false,
  })
  readyToFinish: boolean;

  @ApiProperty({ format: 'date-time' })
  startedAt: Date;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: null,
  })
  finishedAt: Date | null;

  @ApiProperty({
    type: PlacementResultDto,
    nullable: true,
    description: 'Solo en `finished`.',
  })
  result: PlacementResultDto | null;

  @ApiProperty({
    enum: PLACEMENT_APPLIED,
    nullable: true,
    description:
      'Qué hizo el usuario con el resultado: `accepted`, `declined` o null (aún no decide).',
    example: null,
  })
  applied: PlacementApplied | null;
}

/** Respuesta de `POST /placement/attempts/:id/answers`. */
export class PlacementAnswerResultDto {
  @ApiProperty({
    enum: PLACEMENT_STAGES,
    type: 'integer',
    description:
      'Etapa en curso después de esta respuesta: pasa a 2 al responder la última pregunta de la etapa 1.',
    example: 1,
  })
  stage: PlacementStage;

  @ApiProperty({
    type: [PlacementItemDto],
    nullable: true,
    description:
      'Solo cuando esta respuesta cerró la etapa 1: las preguntas de la etapa 2. Null en el resto.',
  })
  items: PlacementItemDto[] | null;

  @ApiProperty({ type: 'integer', minimum: 1, example: 1 })
  answeredCount: number;

  @ApiProperty({ type: 'integer', minimum: 1, example: 24 })
  totalItems: number;

  @ApiProperty({
    description: 'Ya se respondieron todas: falta `finish`.',
    example: false,
  })
  readyToFinish: boolean;
}

/** Último intento terminado, en `GET /placement/status`. */
export class PlacementLastResultDto {
  @ApiProperty({ format: 'uuid' })
  attemptId: string;

  @ApiProperty({ format: 'date-time' })
  finishedAt: Date;

  @ApiProperty({
    enum: PLACEMENT_APPLIED,
    nullable: true,
    example: null,
  })
  applied: PlacementApplied | null;

  @ApiProperty({ type: PlacementResultDto })
  result: PlacementResultDto;
}

/** Respuesta de `GET /placement/status`. */
export class PlacementStatusDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'Intento abierto para retomarlo ("Continuar el examen"); null si no hay.',
    example: null,
  })
  openAttemptId: string | null;

  @ApiProperty({
    type: PlacementLastResultDto,
    nullable: true,
    description: 'El último intento terminado; null si nunca terminó uno.',
  })
  lastResult: PlacementLastResultDto | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'Null si puede empezar un examen ya; si no, desde cuándo (7 días después del último terminado).',
    example: null,
  })
  canStartAt: Date | null;
}
