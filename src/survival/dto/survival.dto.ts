import { ApiExtraModels, ApiProperty } from '@nestjs/swagger';
import {
  AchievementDto,
  NEW_ACHIEVEMENTS_PROPERTY,
} from '../../achievements/dto/achievement.dto.js';

import { gameConfig } from '../../common/game.config.js';
import { ProgressUpdateDto } from '../../progress-award/dto/progress-update.dto.js';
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
    '`lost`: se quedó sin vidas. `cleared`: respondió todas sus palabras empezadas disponibles. `abandoned`: la terminó el usuario. null mientras está abierta.',
  example: null,
} as const;

const POINTS_AWARDED = {
  type: 'integer',
  minimum: 0,
  description: `Puntos que la partida ya acreditó al total del usuario: ${pointsPerCorrect} por acierto, al instante (corte 5.1). No hay bono al terminar.`,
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
    description: `El usuario tiene al menos ${unlockStartedWords} palabras empezadas disponibles para su nivel.`,
    example: false,
  })
  unlocked: boolean;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Palabras empezadas (con al menos una respuesta) disponibles para el nivel del usuario; las pausadas no cuentan.',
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
      'Logros que desbloqueó esta respuesta (sus puntos o, si la partida terminó, su récord), en el orden del catálogo. Vacío si ninguno.',
  })
  newAchievements: AchievementDto[];

  @ApiProperty({
    type: ProgressUpdateDto,
    description: `Progreso acreditado por esta respuesta: ${pointsPerCorrect} puntos si acierta, 0 si falla; toda respuesta cuenta como actividad del día (racha y bono diario).`,
  })
  progress: ProgressUpdateDto;
}

/** Respuesta de `POST /survival-runs/:id/abandon`: la partida terminada. */
export class SurvivalAbandonResultDto extends SurvivalRunDto {
  @ApiProperty({
    ...NEW_ACHIEVEMENTS_PROPERTY,
    description:
      'Logros que desbloqueó terminar la partida, en el orden del catálogo. Vacío si ninguno.',
  })
  newAchievements: AchievementDto[];

  @ApiProperty({
    type: ProgressUpdateDto,
    description:
      'Progreso al abandonar: los puntos ya se acreditaron en cada acierto, así que `pointsAwarded` es 0; no cuenta como actividad. Sirve para los logros.',
  })
  progress: ProgressUpdateDto;
}
