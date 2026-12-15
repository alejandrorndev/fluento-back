import { ApiProperty } from '@nestjs/swagger';
import {
  AchievementDto,
  NEW_ACHIEVEMENTS_PROPERTY,
} from '../../achievements/dto/achievement.dto.js';
import { CEFR_LEVELS, type CefrLevel } from '../../common/cefr-level.js';
import { gameConfig } from '../../common/game.config.js';
import { AnswerStatsDto } from '../../gamification/dto/stats.dto.js';
import {
  DIALOGUE_CATEGORIES,
  DIALOGUE_CHOICE_QUALITIES,
  DIALOGUE_RUN_STATUSES,
  type DialogueCategory,
  type DialogueChoiceQuality,
  type DialogueRunStatus,
} from '../dialogues.enums.js';

const { pointsBest, pointsOk, firstCompletionBonus, threeStars, twoStars } =
  gameConfig.dialogues;

// ---------------------------------------------------------------------------
// Diálogos
// ---------------------------------------------------------------------------

/** Personaje con el que se conversa. */
export class DialogueCharacterDto {
  @ApiProperty({ example: 'Sarah' })
  name: string;

  @ApiProperty({ example: 'Reclutadora' })
  roleEs: string;

  @ApiProperty({ description: 'Emoji del personaje.', example: '👩‍💼' })
  avatar: string;
}

/** Un diálogo en `GET /dialogues`. */
export class DialogueSummaryDto {
  @ApiProperty({ example: 'job-interview-intro' })
  slug: string;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description: 'Posición en el catálogo.',
    example: 7,
  })
  order: number;

  @ApiProperty({ example: 'Entrevista: preséntate' })
  title: string;

  @ApiProperty({ enum: CEFR_LEVELS, example: 'B1' })
  cefrLevel: CefrLevel;

  @ApiProperty({
    enum: DIALOGUE_CATEGORIES,
    description: '`work`: trabajo en tecnología. `daily`: vida diaria.',
    example: 'work',
  })
  category: DialogueCategory;

  @ApiProperty({
    example: 'Una reclutadora te pide que hables de ti y de tu experiencia.',
  })
  summaryEs: string;

  @ApiProperty({ type: DialogueCharacterDto })
  character: DialogueCharacterDto;

  @ApiProperty({
    description:
      'Es del nivel del usuario (`cefrLevel` de `/me`). Todos los diálogos se pueden jugar; esto solo los destaca.',
    example: true,
  })
  recommended: boolean;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: 3,
    nullable: true,
    description:
      'Mejores estrellas en una partida completada; null si nunca lo completó.',
    example: null,
  })
  bestStars: number | null;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Veces que el usuario lo completó.',
    example: 0,
  })
  completions: number;
}

/** Respuesta de `GET /dialogues/:slug`. */
export class DialogueDetailDto extends DialogueSummaryDto {
  @ApiProperty({
    description:
      'Objetivo de la conversación, para mostrarlo durante la partida.',
    example: 'Preséntate y explica tu experiencia con seguridad.',
  })
  goalEs: string;
}

// ---------------------------------------------------------------------------
// Partida
// ---------------------------------------------------------------------------

/** Una opción del nodo actual: sin calidad ni feedback. */
export class DialogueChoiceDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'Id opaco, propio de la partida y del turno: es lo que se envía como `choiceId`.',
  })
  id: string;

  @ApiProperty({
    example: "Sure! I'm a QA engineer with five years of experience.",
  })
  textEn: string;
}

/** Lo que dice el personaje y, si no es el final, las opciones del usuario. */
export class DialogueNodeDto {
  @ApiProperty({ description: 'Id del nodo en el guion.', example: 'n1' })
  nodeId: string;

  @ApiProperty({
    example:
      'Hi! Thanks for coming in. Could you tell me a bit about yourself?',
  })
  textEn: string;

  @ApiProperty({
    description: 'Traducción, para el botón "Traducir".',
    example: '¡Hola! Gracias por venir. ¿Podrías contarme un poco sobre ti?',
  })
  textEs: string;

  @ApiProperty({
    description: 'Es el nodo final: la conversación terminó.',
    example: false,
  })
  end: boolean;

  @ApiProperty({
    type: [DialogueChoiceDto],
    description:
      'Las 3 opciones barajadas, sin calidad ni feedback. Vacía en un nodo final y en una partida que ya no está activa.',
  })
  choices: DialogueChoiceDto[];
}

/**
 * Una partida: respuesta de `POST /dialogues/:slug/runs`,
 * `GET /dialogue-runs/:id` y `POST /dialogue-runs/:id/abandon`.
 */
export class DialogueRunDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'job-interview-intro' })
  dialogueSlug: string;

  @ApiProperty({
    enum: DIALOGUE_RUN_STATUSES,
    description:
      '`active`: se está jugando. `completed`: llegó a un final. `abandoned`: se abandonó o se empezó otra del mismo diálogo.',
    example: 'active',
  })
  status: DialogueRunStatus;

  @ApiProperty({ type: DialogueCharacterDto })
  character: DialogueCharacterDto;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Turnos ya jugados (opciones elegidas).',
    example: 0,
  })
  turnCount: number;

  @ApiProperty({
    type: DialogueNodeDto,
    description:
      'El nodo actual. En una partida completada es el final; en una abandonada, el nodo en el que se dejó (sin opciones).',
  })
  node: DialogueNodeDto;
}

/** Cierre de la partida, en el turno que llega a un final. */
export class DialogueRunSummaryDto {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Puntos de los turnos, sin el bono.',
    example: 25,
  })
  points: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: `Bono de ${firstCompletionBonus} la primera vez que se completa el diálogo; 0 en las demás.`,
    example: 10,
  })
  bonus: number;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: 3,
    description: `Estrellas de la partida según \`points / (${pointsBest} × turns)\`: 3 con ${threeStars} o más, 2 con ${twoStars} o más y 1 en otro caso.`,
    example: 3,
  })
  stars: number;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: 3,
    description: 'Mejores estrellas del diálogo, contando esta partida.',
    example: 3,
  })
  bestStars: number;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description: 'Turnos jugados.',
    example: 5,
  })
  turns: number;

  @ApiProperty({ type: 'integer', minimum: 0, example: 5 })
  bestCount: number;

  @ApiProperty({ type: 'integer', minimum: 0, example: 0 })
  okCount: number;

  @ApiProperty({ type: 'integer', minimum: 0, example: 0 })
  wrongCount: number;

  @ApiProperty({
    description:
      'Es la primera vez que el usuario completa este diálogo (lleva el bono).',
    example: true,
  })
  firstCompletion: boolean;
}

/** Respuesta de `POST /dialogue-runs/:id/choices`. */
export class DialogueTurnResultDto {
  @ApiProperty({ enum: DIALOGUE_CHOICE_QUALITIES, example: 'best' })
  quality: DialogueChoiceQuality;

  @ApiProperty({
    description: 'Por qué la opción elegida es (o no) adecuada.',
    example: 'Natural y claro: saludas, dices tu rol y tu experiencia.',
  })
  feedbackEs: string;

  @ApiProperty({
    description: 'Texto de la opción elegida.',
    example: "Sure! I'm a QA engineer with five years of experience.",
  })
  chosenTextEn: string;

  @ApiProperty({
    description:
      'Texto de la mejor opción del turno, para comparar cuando no se eligió (igual a `chosenTextEn` si se eligió).',
    example: "Sure! I'm a QA engineer with five years of experience.",
  })
  bestTextEn: string;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: `Puntos del turno: ${pointsBest} por \`best\`, ${pointsOk} por \`ok\` y 0 por \`wrong\`. Se suman al total del usuario cuando la partida se completa (junto con el bono); si se abandona, no se suman.`,
    example: 5,
  })
  pointsAwarded: number;

  @ApiProperty({
    type: DialogueNodeDto,
    description:
      'El siguiente nodo: la reacción del personaje y las nuevas opciones, o el final.',
  })
  node: DialogueNodeDto;

  @ApiProperty({
    description: 'La partida terminó (el siguiente nodo es un final).',
    example: false,
  })
  finished: boolean;

  @ApiProperty({
    type: DialogueRunSummaryDto,
    nullable: true,
    description: 'Cierre de la partida; null si aún no terminó.',
  })
  summary: DialogueRunSummaryDto | null;

  @ApiProperty({
    type: AnswerStatsDto,
    description:
      'Puntos totales y nivel del usuario tras el turno (con los puntos de la partida sumados si terminó).',
  })
  stats: AnswerStatsDto;

  @ApiProperty({
    ...NEW_ACHIEVEMENTS_PROPERTY,
    description:
      'Logros que desbloqueó la partida, en el orden del catálogo. Solo en el turno que la termina; vacío en los demás.',
  })
  newAchievements: AchievementDto[];
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

/** Siguiente diálogo para jugar, en el panel. */
export class DashboardDialogueNextDto {
  @ApiProperty({ example: 'coffee-order' })
  slug: string;

  @ApiProperty({ example: 'Pide un café' })
  title: string;

  @ApiProperty({ enum: CEFR_LEVELS, example: 'A1' })
  cefrLevel: CefrLevel;
}

/** Bloque `dialogues` de `GET /dashboard`. */
export class DashboardDialoguesDto {
  @ApiProperty({
    type: DashboardDialogueNextDto,
    nullable: true,
    description:
      'El primer diálogo recomendado (del nivel del usuario) sin completar, por `order`; si no hay, el primero sin completar. null si los completó todos o si no hay diálogos.',
  })
  next: DashboardDialogueNextDto | null;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Diálogos completados al menos una vez.',
    example: 1,
  })
  completed: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Diálogos en total.',
    example: 12,
  })
  total: number;
}
