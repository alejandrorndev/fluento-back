import { ApiExtraModels, ApiProperty, getSchemaPath } from '@nestjs/swagger';
import {
  AchievementDto,
  NEW_ACHIEVEMENTS_PROPERTY,
} from '../../achievements/dto/achievement.dto.js';
import { CEFR_LEVELS, type CefrLevel } from '../../common/cefr-level.js';
import { gameConfig } from '../../common/game.config.js';
import {
  PARTS_OF_SPEECH,
  type PartOfSpeech,
} from '../../content/content.enums.js';
import { AnswerStatsDto } from '../../gamification/dto/stats.dto.js';
import { ProgressUpdateDto } from '../../progress-award/dto/progress-update.dto.js';
import { SESSION_STATUSES, type SessionStatus } from '../study.enums.js';

// ---------------------------------------------------------------------------
// Resultado de una respuesta
// ---------------------------------------------------------------------------

/** La palabra completa, que se revela al responder. */
export class AnswerWordDto {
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
      'Frase de ejemplo, sin marcas; null en una palabra propia sin ejemplo.',
    example: 'We had to postpone the meeting.',
  })
  exampleEn: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Traducción del ejemplo; null en una palabra propia sin ella.',
    example: 'Tuvimos que posponer la reunión.',
  })
  exampleEs: string | null;
}

/** Puntos de una respuesta (spec 4.5). */
export class AnswerPointsDto {
  @ApiProperty({ description: 'Puntos por el tipo de ejercicio.', example: 10 })
  base: number;

  @ApiProperty({
    description: 'Bono por cada 5 aciertos seguidos en la sesión.',
    example: 0,
  })
  streakBonus: number;

  @ApiProperty({ example: 10 })
  total: number;
}

/** Movimiento de caja de la palabra (spec 4.3). */
export class ReviewOutcomeDto {
  @ApiProperty({
    type: 'integer',
    nullable: true,
    minimum: 1,
    maximum: 5,
    description: 'Caja antes de responder; null si la palabra era nueva.',
    example: null,
  })
  previousBox: number | null;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: 5, example: 2 })
  newBox: number;

  @ApiProperty({
    format: 'date',
    description: 'Día (zona del usuario) en que la palabra vuelve.',
    example: '2026-12-12',
  })
  nextReviewOn: string;
}

/** Progreso de la sesión. */
export class SessionProgressDto {
  @ApiProperty({ description: 'Ejercicios respondidos.', example: 3 })
  answered: number;

  @ApiProperty({
    description: 'Ejercicios de la sesión, incluidos los reintentos.',
    example: 15,
  })
  total: number;

  @ApiProperty({ description: 'Aciertos seguidos en la sesión.', example: 2 })
  consecutiveCorrect: number;

  @ApiProperty({ description: 'Puntos ganados en la sesión.', example: 35 })
  pointsEarned: number;
}

/** Resultado de un ejercicio respondido. */
export class ExerciseResultDto {
  @ApiProperty({ format: 'uuid' })
  exerciseId: string;

  @ApiProperty()
  isCorrect: boolean;

  @ApiProperty({
    description: 'Lo que envió el usuario (id de la opción o texto).',
    example: 'postpone',
  })
  answerGiven: string;

  @ApiProperty({
    description:
      'En `choice`, el significado correcto; en `write`, el texto esperado: el marcado en el ejemplo, o `term` si la palabra no tiene ejemplo.',
    example: 'posponer',
  })
  correctAnswer: string;

  @ApiProperty({ type: AnswerWordDto })
  word: AnswerWordDto;

  @ApiProperty({ type: AnswerPointsDto })
  points: AnswerPointsDto;

  @ApiProperty({
    type: ReviewOutcomeDto,
    nullable: true,
    description: 'null en un reintento (no mueve la caja).',
  })
  review: ReviewOutcomeDto | null;
}

// ---------------------------------------------------------------------------
// Ejercicios
// ---------------------------------------------------------------------------

/** Tarjeta de presentación de una palabra nueva. */
export class PresentationDto {
  @ApiProperty({ example: 'posponer' })
  meaningEs: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Frase de ejemplo, sin marcas; null en una palabra propia sin ejemplo.',
    example: 'We had to postpone the meeting.',
  })
  exampleEn: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Traducción del ejemplo; null en una palabra propia sin ella.',
    example: 'Tuvimos que posponer la reunión.',
  })
  exampleEs: string | null;
}

export class ExerciseOptionDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'Id opaco de la opción, propio del ejercicio; es lo que se envía como `answer`.',
  })
  id: string;

  @ApiProperty({ example: 'posponer' })
  text: string;
}

export class ChoiceExerciseWordDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'postpone' })
  term: string;

  @ApiProperty({ enum: PARTS_OF_SPEECH, example: 'verb' })
  partOfSpeech: PartOfSpeech;

  @ApiProperty({ enum: CEFR_LEVELS, example: 'B1' })
  cefrLevel: CefrLevel;
}

/** En `write` no se envía `term`: es la respuesta. */
export class WriteExerciseWordDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: PARTS_OF_SPEECH, example: 'noun' })
  partOfSpeech: PartOfSpeech;

  @ApiProperty({ enum: CEFR_LEVELS, example: 'B1' })
  cefrLevel: CefrLevel;
}

export class ChoicePromptDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Frase de ejemplo, sin marcas; null en una palabra propia sin ejemplo (se muestra solo `word.term`).',
    example: 'We had to postpone the meeting.',
  })
  exampleEn: string | null;
}

/**
 * Consigna de un `write`. Con ejemplo: la frase con hueco (`exampleEnWithBlank`)
 * e `instruction` null. Sin ejemplo (palabra propia): `exampleEnWithBlank`
 * null e `instruction` "Escribe en inglés: {meaningEs}".
 */
export class WritePromptDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Frase con la palabra reemplazada por `____`; null si la palabra no tiene ejemplo (ver `instruction`).',
    example: 'The ____ is on Friday.',
  })
  exampleEnWithBlank: string | null;

  @ApiProperty({ description: 'Pista en español.', example: 'fecha límite' })
  meaningEs: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Solo si la palabra no tiene ejemplo (`exampleEnWithBlank` null): "Escribe en inglés: {meaningEs}". La respuesta se compara con `term`. null cuando hay frase con hueco.',
    example: null,
  })
  instruction: string | null;
}

/** Pista de un `choice`: opciones incorrectas que el front puede tachar. */
export class ChoiceHintDto {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    description:
      'Ids (de `options[].id`) de opciones incorrectas que la pista tacha: 2 con las 4 opciones habituales; siempre deja al menos una incorrecta y nunca incluye la correcta. Estables: no cambian al recargar/reanudar, y un reintento (mismas opciones en otro orden) tacha las mismas.',
  })
  eliminatedOptionIds: string[];
}

/** Pista de un `write`, calculada sobre la respuesta esperada. */
export class WriteHintDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Primer carácter de la respuesta esperada (tal como se escribe, p. ej. "p" o "I"). null si la respuesta tiene un solo carácter (sería la respuesta entera).',
    example: 'p',
  })
  firstLetter: string | null;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Caracteres de la respuesta esperada sin contar espacios ("give up" → 6).',
    example: 9,
  })
  length: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Palabras de la respuesta esperada ("give up" → 2).',
    example: 1,
  })
  wordCount: number;

  @ApiProperty({
    type: 'integer',
    isArray: true,
    description:
      'Caracteres de cada palabra, en orden ("give up" → [4, 2]); sirve para dibujar los huecos.',
    example: [9],
  })
  wordLengths: number[];

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Traducción al español del ejemplo; null si la palabra no la tiene o si contiene la respuesta.',
    example: 'Tuvimos que posponer la reunión.',
  })
  exampleEs: string | null;
}

const HINT_DESCRIPTION = `Material de la pista; el front la muestra tras varios fallos (${gameConfig.hints.sessionMistakesThreshold} en la sesión o partida, \`gameConfig.hints.sessionMistakesThreshold\`). Nunca contiene la respuesta. Siempre presente, también en ejercicios creados antes de existir las pistas (se calcula al leer).`;

const exerciseCommon = {
  exerciseId: { format: 'uuid' },
  isNew: { description: 'La palabra no se había estudiado antes.' },
  isRetry: {
    description: 'Reintento de un ejercicio fallado; no da puntos.',
  },
  presentation: {
    type: PresentationDto,
    nullable: true,
    description: 'Solo si `isNew` y no es reintento; si no, null.',
  },
  result: {
    type: ExerciseResultDto,
    nullable: true,
    description: 'null mientras no se responde.',
  },
  needsHint: {
    description: `true si al usuario le cuesta esta palabra: su \`wrongCount\` en \`user_words\` llega a ${gameConfig.hints.wordWrongCountThreshold}. El front puede ofrecer la pista desde el principio. false en una palabra nueva.`,
  },
} as const;

/** Opción múltiple: elegir el significado (cajas 1–2). */
export class ChoiceExerciseDto {
  @ApiProperty(exerciseCommon.exerciseId)
  exerciseId: string;

  @ApiProperty({ enum: ['choice'], example: 'choice' })
  type: 'choice';

  @ApiProperty(exerciseCommon.isNew)
  isNew: boolean;

  @ApiProperty(exerciseCommon.isRetry)
  isRetry: boolean;

  @ApiProperty()
  answered: boolean;

  @ApiProperty({ type: ChoiceExerciseWordDto })
  word: ChoiceExerciseWordDto;

  @ApiProperty({ type: ChoicePromptDto })
  prompt: ChoicePromptDto;

  @ApiProperty({
    type: [ExerciseOptionDto],
    description: 'Cuatro significados mezclados.',
  })
  options: ExerciseOptionDto[];

  @ApiProperty(exerciseCommon.presentation)
  presentation: PresentationDto | null;

  @ApiProperty(exerciseCommon.result)
  result: ExerciseResultDto | null;

  @ApiProperty({ type: ChoiceHintDto, description: HINT_DESCRIPTION })
  hint: ChoiceHintDto;

  @ApiProperty(exerciseCommon.needsHint)
  needsHint: boolean;
}

/**
 * Escritura (cajas 3–5): completar la frase o, si la palabra no tiene ejemplo,
 * escribirla a partir de su significado (`prompt.instruction`).
 */
export class WriteExerciseDto {
  @ApiProperty(exerciseCommon.exerciseId)
  exerciseId: string;

  @ApiProperty({ enum: ['write'], example: 'write' })
  type: 'write';

  @ApiProperty(exerciseCommon.isNew)
  isNew: boolean;

  @ApiProperty(exerciseCommon.isRetry)
  isRetry: boolean;

  @ApiProperty()
  answered: boolean;

  @ApiProperty({ type: WriteExerciseWordDto })
  word: WriteExerciseWordDto;

  @ApiProperty({ type: WritePromptDto })
  prompt: WritePromptDto;

  @ApiProperty({
    type: [ExerciseOptionDto],
    nullable: true,
    description: 'Siempre null en `write`.',
    example: null,
  })
  options: ExerciseOptionDto[] | null;

  @ApiProperty(exerciseCommon.presentation)
  presentation: PresentationDto | null;

  @ApiProperty(exerciseCommon.result)
  result: ExerciseResultDto | null;

  @ApiProperty({ type: WriteHintDto, description: HINT_DESCRIPTION })
  hint: WriteHintDto;

  @ApiProperty(exerciseCommon.needsHint)
  needsHint: boolean;
}

/** Un ejercicio de la sesión; se distingue por `type`. */
export type ExerciseDto = ChoiceExerciseDto | WriteExerciseDto;

/** Esquema OpenAPI de `ExerciseDto`: `oneOf` con discriminador `type`. */
export const EXERCISE_SCHEMA = {
  oneOf: [
    { $ref: getSchemaPath(ChoiceExerciseDto) },
    { $ref: getSchemaPath(WriteExerciseDto) },
  ],
  discriminator: {
    propertyName: 'type',
    mapping: {
      choice: getSchemaPath(ChoiceExerciseDto),
      write: getSchemaPath(WriteExerciseDto),
    },
  },
};

// ---------------------------------------------------------------------------
// Respuesta y resumen
// ---------------------------------------------------------------------------

/** Respuesta de `POST /study-sessions/:id/answers`. */
@ApiExtraModels(ChoiceExerciseDto, WriteExerciseDto)
export class AnswerResultDto extends ExerciseResultDto {
  @ApiProperty({
    ...EXERCISE_SCHEMA,
    nullable: true,
    description:
      'Reintento agregado al final del plan al fallar (máximo uno por palabra); si no, null.',
  })
  retryExercise: ExerciseDto | null;

  @ApiProperty({ type: SessionProgressDto })
  sessionProgress: SessionProgressDto;

  @ApiProperty({
    type: AnswerStatsDto,
    description: 'Puntos totales y nivel del usuario tras esta respuesta.',
  })
  stats: AnswerStatsDto;

  @ApiProperty({
    type: ProgressUpdateDto,
    description:
      'Progreso otorgado por esta respuesta: puntos, bono diario y racha si es la primera actividad del día, y logros nuevos.',
  })
  progress: ProgressUpdateDto;
}

export class MissedWordDto {
  @ApiProperty({ example: 'deadline' })
  term: string;

  @ApiProperty({ example: 'fecha límite' })
  meaningEs: string;
}

/** Resumen de una sesión completada (spec 5.1). */
export class SessionSummaryDto {
  @ApiProperty({
    type: 'integer',
    description:
      'Puntos de la sesión (sumados al responder). Desde el corte 5.1 no incluye bono diario.',
    example: 215,
  })
  pointsEarned: number;

  @ApiProperty({
    type: 'integer',
    description:
      'Bono de primera sesión del día. Desde el corte 5.1 siempre 0: el bono diario lo da la primera respuesta del día (ver `progress` de la respuesta).',
    example: 30,
  })
  dailyBonus: number;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description: 'Nivel de juego antes de los puntos de esta sesión.',
    example: 2,
  })
  levelBefore: number;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description: 'Nivel de juego al completar la sesión.',
    example: 3,
  })
  levelAfter: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Racha mostrada al completar. Desde el corte 5.1 completar no mueve la racha (la mueve la primera respuesta del día): igual a `streakAfter`.',
    example: 3,
  })
  streakBefore: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Racha mostrada al completar.',
    example: 4,
  })
  streakAfter: number;

  @ApiProperty({
    description:
      'Desde el corte 5.1 siempre `false`: completar no mueve la racha.',
    example: false,
  })
  isNewStreakRecord: boolean;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Puntos totales del usuario al completar.',
    example: 615,
  })
  totalPoints: number;

  @ApiProperty({ description: 'Aciertos, sin contar reintentos.', example: 13 })
  correctCount: number;

  @ApiProperty({ description: 'Fallos, sin contar reintentos.', example: 2 })
  wrongCount: number;

  @ApiProperty({ description: 'Palabras nuevas de la sesión.', example: 6 })
  newWords: number;

  @ApiProperty({
    type: [MissedWordDto],
    description: 'Palabras falladas en su primer intento, en orden del plan.',
  })
  missedWords: MissedWordDto[];
}

/** Respuesta de `POST /study-sessions/:id/complete`. */
export class CompleteSessionResponseDto {
  @ApiProperty({ type: SessionSummaryDto })
  summary: SessionSummaryDto;

  @ApiProperty({
    ...NEW_ACHIEVEMENTS_PROPERTY,
    description:
      'Logros que desbloqueó completar la sesión, en el orden del catálogo. Vacío si ninguno, y siempre vacío si la sesión ya estaba completada. Igual a `progress.newAchievements`.',
  })
  newAchievements: AchievementDto[];

  @ApiProperty({
    type: ProgressUpdateDto,
    description:
      'Progreso al completar: sin puntos, sin bono diario y sin mover la racha (`pointsAwarded` 0, `dailyBonus` 0, `streakExtended` false); solo logros.',
  })
  progress: ProgressUpdateDto;
}

/** Una sesión de estudio con sus ejercicios. */
@ApiExtraModels(ChoiceExerciseDto, WriteExerciseDto)
export class StudySessionDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: SESSION_STATUSES, example: 'open' })
  status: SessionStatus;

  @ApiProperty({ format: 'uuid', nullable: true, type: String, example: null })
  topicId: string | null;

  @ApiProperty({ format: 'date-time' })
  startedAt: string;

  @ApiProperty({
    format: 'date-time',
    nullable: true,
    type: String,
    example: null,
  })
  completedAt: string | null;

  @ApiProperty({ type: SessionProgressDto })
  progress: SessionProgressDto;

  @ApiProperty({
    type: 'array',
    items: EXERCISE_SCHEMA,
    description:
      'En el orden del plan; los reintentos al final, en el orden en que se agregaron.',
  })
  exercises: ExerciseDto[];

  @ApiProperty({
    type: SessionSummaryDto,
    nullable: true,
    description: 'Solo en una sesión completada; si no, null.',
  })
  summary: SessionSummaryDto | null;
}
