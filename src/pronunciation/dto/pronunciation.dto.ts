import { ApiProperty } from '@nestjs/swagger';
import {
  AchievementDto,
  NEW_ACHIEVEMENTS_PROPERTY,
} from '../../achievements/dto/achievement.dto.js';
import { gameConfig } from '../../common/game.config.js';
import type { PronunciationQuality } from '../../common/speech/score.js';
import { AnswerStatsDto } from '../../gamification/dto/stats.dto.js';
import { ProgressUpdateDto } from '../../progress-award/dto/progress-update.dto.js';
import {
  PRONUNCIATION_ITEM_KINDS,
  PRONUNCIATION_QUALITIES,
  PRONUNCIATION_SESSION_STATUSES,
  type PronunciationItemKind,
  type PronunciationSessionStatus,
} from '../pronunciation.enums.js';

const {
  maxAttempts,
  excellentThreshold,
  goodThreshold,
  pointsExcellent,
  pointsGood,
  dailyPointsCap,
} = gameConfig.pronunciation;

const QUALITY_DESCRIPTION = `\`excellent\` con ${excellentThreshold} o más, \`good\` con ${goodThreshold} o más, si no \`retry\`.`;

const SCORE = {
  type: 'number',
  minimum: 0,
  maximum: 1,
  description:
    'Palabras del objetivo emparejadas / palabras del objetivo, con 2 decimales.',
  example: 0.83,
} as const;

/** Una palabra del objetivo, para colorearla. */
export class ScoredWordDto {
  @ApiProperty({
    description:
      'La palabra del texto original del objetivo, con su puntuación pegada.',
    example: 'tomorrow.',
  })
  word: string;

  @ApiProperty({
    description: 'Todos sus tokens normalizados se emparejaron.',
    example: true,
  })
  matched: boolean;
}

/** Un ítem de la sesión, con su avance. */
export class PronunciationItemDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Id opaco, propio de la sesión.',
  })
  itemId: string;

  @ApiProperty({ enum: PRONUNCIATION_ITEM_KINDS, example: 'word' })
  kind: PronunciationItemKind;

  @ApiProperty({
    description: 'Lo que se escucha y se dice, en inglés.',
    example: 'luggage',
  })
  textEn: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Significado (palabra) o traducción (ejemplo del vocabulario); null si no se conoce (líneas de diálogo).',
    example: 'equipaje',
  })
  textEs: string | null;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    maximum: maxAttempts,
    description: `Intentos que quedan (${maxAttempts} por ítem); 0 si se saltó.`,
    example: maxAttempts,
  })
  attemptsLeft: number;

  @ApiProperty({
    ...SCORE,
    nullable: true,
    description: 'Puntaje del mejor intento; null sin intentos.',
    example: null,
  })
  bestScore: number | null;

  @ApiProperty({
    enum: PRONUNCIATION_QUALITIES,
    nullable: true,
    description: `Calidad del mejor intento; null sin intentos. ${QUALITY_DESCRIPTION}`,
    example: null,
  })
  bestQuality: PronunciationQuality | null;

  @ApiProperty({
    type: [ScoredWordDto],
    nullable: true,
    description:
      'Palabras coloreadas del mejor intento, para retomar; null sin intentos.',
  })
  bestWords: ScoredWordDto[] | null;

  @ApiProperty({
    description:
      '"No puedo hablar ahora": el ítem quedó terminado (conserva su mejor intento, si lo hubo).',
    example: false,
  })
  skipped: boolean;
}

/** Una sesión de Pronunciar. */
export class PronunciationSessionDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: PRONUNCIATION_SESSION_STATUSES, example: 'active' })
  status: PronunciationSessionStatus;

  @ApiProperty({
    type: [PronunciationItemDto],
    description: `Hasta ${gameConfig.pronunciation.words} palabras y luego ${gameConfig.pronunciation.phrases} frases (8 con contenido suficiente).`,
  })
  items: PronunciationItemDto[];
}

/** Respuesta de `POST /pronunciation/sessions/:id/attempts`. */
export class PronunciationAttemptResultDto {
  @ApiProperty({ format: 'uuid' })
  itemId: string;

  @ApiProperty({
    ...SCORE,
    description: `${SCORE.description} De este intento (su mejor alternativa).`,
  })
  score: number;

  @ApiProperty({
    enum: PRONUNCIATION_QUALITIES,
    description: `Calidad de este intento. ${QUALITY_DESCRIPTION}`,
    example: 'good',
  })
  quality: PronunciationQuality;

  @ApiProperty({
    type: [ScoredWordDto],
    description: 'Las palabras del objetivo en este intento.',
  })
  words: ScoredWordDto[];

  @ApiProperty({
    description:
      'La alternativa ganadora tal como llegó ("Lo que entendí: …").',
    example: 'could you tell me about your self',
  })
  transcript: string;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    maximum: maxAttempts,
    example: 2,
  })
  attemptsLeft: number;

  @ApiProperty({
    ...SCORE,
    description: 'Puntaje del mejor intento del ítem hasta ahora.',
  })
  bestScore: number;

  @ApiProperty({
    enum: PRONUNCIATION_QUALITIES,
    description:
      'Calidad del mejor intento del ítem hasta ahora (la que cuenta).',
    example: 'good',
  })
  bestQuality: PronunciationQuality;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: `Puntos que acreditó este intento (corte 5.1): la primera vez que el ítem se puntúa, lo que vale su calidad (${pointsExcellent} \`excellent\`, ${pointsGood} \`good\`, 0 \`retry\`); si sube su mejor calidad, solo la diferencia; si no, 0. Con el tope diario de ${dailyPointsCap}.`,
    example: 2,
  })
  pointsAwarded: number;

  @ApiProperty({
    type: ProgressUpdateDto,
    description:
      'Progreso acreditado por este intento; todo intento cuenta como actividad del día (racha y bono diario), aunque no dé puntos.',
  })
  progress: ProgressUpdateDto;
}

/** Cierre de una sesión. */
export class PronunciationSummaryDto {
  @ApiProperty({ type: 'integer', minimum: 0, example: 4 })
  excellent: number;

  @ApiProperty({ type: 'integer', minimum: 0, example: 2 })
  good: number;

  @ApiProperty({ type: 'integer', minimum: 0, example: 1 })
  retry: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Ítems sin ningún intento (saltados o no). `excellent + good + retry + skipped` = ítems de la sesión; un ítem saltado con intentos cuenta por su mejor calidad.',
    example: 1,
  })
  skipped: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: `Puntos ganados antes del tope: ${pointsExcellent} por \`excellent\` y ${pointsGood} por \`good\`.`,
    example: 24,
  })
  pointsEarned: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Puntos que acreditó la sesión, ya en cada intento y con el tope diario; completar no suma nada más.',
    example: 24,
  })
  pointsAwarded: number;

  @ApiProperty({
    description:
      'Los puntos de Pronunciar acreditados hoy (día local) llegaron al tope.',
    example: false,
  })
  capReached: boolean;

  @ApiProperty({ type: 'integer', example: dailyPointsCap })
  dailyPointsCap: number;
}

/** Respuesta de `POST /pronunciation/sessions/:id/complete`. */
export class PronunciationCompleteResultDto {
  @ApiProperty({ type: PronunciationSummaryDto })
  summary: PronunciationSummaryDto;

  @ApiProperty({
    type: AnswerStatsDto,
    description: 'Puntos totales y nivel del usuario tras completar.',
  })
  stats: AnswerStatsDto;

  @ApiProperty({
    ...NEW_ACHIEVEMENTS_PROPERTY,
    description:
      'Logros que desbloqueó completar la sesión, en el orden del catálogo. Vacío si ninguno.',
  })
  newAchievements: AchievementDto[];

  @ApiProperty({
    type: ProgressUpdateDto,
    description:
      'Progreso al completar: Pronunciar no tiene bono, así que `pointsAwarded` es 0; sirve para los logros.',
  })
  progress: ProgressUpdateDto;
}

/** Bloque `pronunciation` de `GET /dashboard`. */
export class DashboardPronunciationDto {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Sesiones de Pronunciar completadas.',
    example: 3,
  })
  sessionsCompleted: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Ítems `excellent`, sumando las sesiones completadas.',
    example: 17,
  })
  excellentTotal: number;

  @ApiProperty({
    type: 'string',
    format: 'uuid',
    nullable: true,
    description:
      'La sesión `active` del usuario, para "Continuar" con `GET /pronunciation/sessions/:id`; null si no hay.',
  })
  activeSessionId: string | null;
}
