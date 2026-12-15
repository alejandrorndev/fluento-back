import { ApiExtraModels, ApiProperty } from '@nestjs/swagger';
import {
  AchievementDto,
  NEW_ACHIEVEMENTS_PROPERTY,
} from '../../achievements/dto/achievement.dto.js';

import { gameConfig } from '../../common/game.config.js';
import {
  ChoiceExerciseDto,
  EXERCISE_SCHEMA,
  type ExerciseDto,
  WriteExerciseDto,
} from '../../study/dto/study-session.dto.js';
import {
  SURVIVAL_FINISHED_REASONS,
  SURVIVAL_RUN_STATUSES,
  type SurvivalFinishedReason,
  type SurvivalRunStatus,
} from '../survival.enums.js';

const { lives, unlockStartedWords, pointsPerCorrect } = gameConfig.survival;

const FINISHED_REASON = {
  enum: SURVIVAL_FINISHED_REASONS,
  nullable: true,
  description:
    '`lost`: se quedó sin vidas. `cleared`: respondió todas sus palabras empezadas. `abandoned`: la terminó el usuario. null mientras está abierta.',
  example: null,
} as const;

const POINTS_AWARDED = {
  type: 'integer',
  minimum: 0,
  description: `Puntos sumados al total del usuario al terminar la partida (${pointsPerCorrect} por acierto). 0 mientras está abierta.`,
  example: 0,
} as const;

const BEST_SCORE = {
  type: 'integer',
  minimum: 0,
  description: 'Récord: aciertos de la mejor partida terminada del usuario.',
  example: 12,
} as const;

/** Respuesta de `GET /survival`. */
export class SurvivalStatusDto {
  @ApiProperty({
    description: `El usuario ya empezó al menos ${unlockStartedWords} palabras.`,
    example: false,
  })
  unlocked: boolean;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Palabras empezadas (con al menos una respuesta).',
    example: 12,
  })
  startedWords: number;

  @ApiProperty({
    type: 'integer',
    description: 'Palabras empezadas necesarias para desbloquear el modo.',
    example: unlockStartedWords,
  })
  requiredWords: number;

  @ApiProperty(BEST_SCORE)
  bestScore: number;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Partida abierta, para retomarla; null si no hay.',
    example: null,
  })
  openRunId: string | null;
}

/** Una partida de Supervivencia. */
@ApiExtraModels(ChoiceExerciseDto, WriteExerciseDto)
export class SurvivalRunDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({
    enum: SURVIVAL_RUN_STATUSES,
    example: 'open',
  })
  status: SurvivalRunStatus;

  @ApiProperty(FINISHED_REASON)
  finishedReason: SurvivalFinishedReason | null;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    maximum: lives,
    description: 'Vidas que quedan.',
    example: 4,
  })
  lives: number;

  @ApiProperty({
    type: 'integer',
    description: 'Vidas al empezar.',
    example: lives,
  })
  maxLives: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Aciertos de la partida.',
    example: 7,
  })
  score: number;

  @ApiProperty(BEST_SCORE)
  bestScore: number;

  @ApiProperty({
    ...EXERCISE_SCHEMA,
    nullable: true,
    description:
      'Ejercicio vigente, sin responder (mismo formato que en la sesión de estudio; `isNew` e `isRetry` siempre false, `presentation` y `result` siempre null). null si la partida terminó.',
  })
  exercise: ExerciseDto | null;

  @ApiProperty(POINTS_AWARDED)
  pointsAwarded: number;
}

/** La palabra del ejercicio respondido, que se revela al responder. */
export class SurvivalCorrectAnswerDto {
  @ApiProperty({ example: 'postpone' })
  term: string;

  @ApiProperty({ example: 'posponer' })
  meaningEs: string;

  @ApiProperty({
    description:
      'Lo que había que responder: en `choice`, el significado (igual a `meaningEs`); en `write`, el texto esperado en la frase (puede ser una forma de `term`, p. ej. "postponed") o `term` si la palabra no tiene ejemplo.',
    example: 'posponer',
  })
  text: string;
}

/** Respuesta de `POST /survival-runs/:id/answers`. */
@ApiExtraModels(ChoiceExerciseDto, WriteExerciseDto)
export class SurvivalAnswerResultDto {
  @ApiProperty({ description: 'La respuesta fue correcta.' })
  correct: boolean;

  @ApiProperty({ type: SurvivalCorrectAnswerDto })
  correctAnswer: SurvivalCorrectAnswerDto;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    maximum: lives,
    description: 'Vidas que quedan tras esta respuesta.',
    example: 4,
  })
  lives: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Aciertos de la partida tras esta respuesta.',
    example: 7,
  })
  score: number;

  @ApiProperty({ description: 'La partida terminó con esta respuesta.' })
  finished: boolean;

  @ApiProperty(FINISHED_REASON)
  finishedReason: SurvivalFinishedReason | null;

  @ApiProperty(POINTS_AWARDED)
  pointsAwarded: number;

  @ApiProperty({
    description:
      'La partida terminó y su puntaje supera el récord anterior (empatarlo no cuenta). false si no terminó.',
    example: false,
  })
  isNewRecord: boolean;

  @ApiProperty({
    ...EXERCISE_SCHEMA,
    nullable: true,
    description:
      'Siguiente ejercicio (el nuevo vigente); null si la partida terminó.',
  })
  nextExercise: ExerciseDto | null;

  @ApiProperty({
    ...NEW_ACHIEVEMENTS_PROPERTY,
    description:
      'Logros que desbloqueó terminar la partida, en el orden del catálogo. Vacío si ninguno o si la partida no terminó.',
  })
  newAchievements: AchievementDto[];
}

/** Respuesta de `POST /survival-runs/:id/abandon`: la partida terminada. */
export class SurvivalAbandonResultDto extends SurvivalRunDto {
  @ApiProperty({
    ...NEW_ACHIEVEMENTS_PROPERTY,
    description:
      'Logros que desbloqueó terminar la partida, en el orden del catálogo. Vacío si ninguno.',
  })
  newAchievements: AchievementDto[];
}
