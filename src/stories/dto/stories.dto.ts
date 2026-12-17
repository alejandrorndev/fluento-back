import { ApiProperty } from '@nestjs/swagger';
import {
  AchievementDto,
  NEW_ACHIEVEMENTS_PROPERTY,
} from '../../achievements/dto/achievement.dto.js';
import { CEFR_LEVELS, type CefrLevel } from '../../common/cefr-level.js';
import { gameConfig } from '../../common/game.config.js';
import { LEVEL_STATES, type LevelState } from '../../common/level-window.js';
import { AnswerStatsDto } from '../../gamification/dto/stats.dto.js';
import { ProgressUpdateDto } from '../../progress-award/dto/progress-update.dto.js';
import {
  STORY_ENDING_TYPES,
  STORY_RUN_STATUSES,
  type StoryEndingType,
  type StoryRunStatus,
} from '../stories.enums.js';

const { pointsPerCorrect, newEndingBonus } = gameConfig.stories;

// ---------------------------------------------------------------------------
// Historias
// ---------------------------------------------------------------------------

/** Un final de una historia. */
export class StoryEndingDto {
  @ApiProperty({
    description: 'Id del final, único en la historia.',
    example: 'saved',
  })
  id: string;

  @ApiProperty({ example: 'Final feliz' })
  titleEs: string;

  @ApiProperty({
    enum: STORY_ENDING_TYPES,
    description: '`good`: bueno. `neutral`: neutral. `bad`: malo.',
    example: 'good',
  })
  type: StoryEndingType;
}

/** Una historia en `GET /stories`. */
export class StorySummaryDto {
  @ApiProperty({ example: 'the-lost-laptop' })
  slug: string;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description: 'Posición en el catálogo.',
    example: 3,
  })
  order: number;

  @ApiProperty({ example: 'El portátil perdido' })
  title: string;

  @ApiProperty({ enum: CEFR_LEVELS, example: 'A2' })
  cefrLevel: CefrLevel;

  @ApiProperty({
    example:
      'Ana deja su portátil en el tren el día de una presentación importante.',
  })
  summaryEs: string;

  @ApiProperty({ description: 'Emoji de portada.', example: '💻' })
  cover: string;

  @ApiProperty({
    description:
      'Es del nivel del usuario (`cefrLevel` de `/me`); solo la destaca. Si se puede leer lo dice `levelState`.',
    example: true,
  })
  recommended: boolean;

  @ApiProperty({
    enum: LEVEL_STATES,
    description:
      'Estado según el nivel del usuario: `available` (su nivel o inferior), `challenge` (un nivel por encima: reto opcional) o `locked` (dos o más por encima: se ve con candado y la lectura no se puede empezar; 403 `CONTENT_LEVEL_LOCKED`). Una partida ya activa se puede terminar aunque la historia haya quedado `locked`.',
    example: 'available',
  })
  levelState: LevelState;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Finales que el usuario ya descubrió.',
    example: 1,
  })
  endingsFound: number;

  @ApiProperty({
    type: 'integer',
    minimum: 2,
    description: 'Finales que tiene la historia.',
    example: 4,
  })
  endingsTotal: number;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'Lectura activa del usuario en esta historia, para "Continuar" con `GET /story-runs/:id`; null si no hay.',
    example: null,
  })
  activeRunId: string | null;
}

/** Respuesta de `GET /stories/:slug`. */
export class StoryDetailDto extends StorySummaryDto {
  @ApiProperty({
    type: [StoryEndingDto],
    description:
      'Solo los finales descubiertos, en el orden en que se descubrieron. Los demás solo se cuentan (`endingsTotal - endingsFound`).',
  })
  endings: StoryEndingDto[];
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

/** Una opción de la pregunta: sin decir cuál es la correcta. */
export class StoryQuestionOptionDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'Id opaco, propio de la lectura y del nodo: es lo que se envía como `optionId` en `answer`.',
  })
  id: string;

  @ApiProperty({ example: 'She has a big presentation' })
  text: string;
}

/** Pregunta de comprensión del nodo: nunca trae la respuesta ni la explicación. */
export class StoryQuestionDto {
  @ApiProperty({ example: 'Why is today important for Ana?' })
  promptEn: string;

  @ApiProperty({
    type: [StoryQuestionOptionDto],
    description: 'Las 4 opciones, barajadas.',
  })
  options: StoryQuestionOptionDto[];
}

/** Una opción de la decisión: sin decir a dónde lleva. */
export class StoryDecisionOptionDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'Id opaco, propio de la lectura y del nodo: es lo que se envía como `optionId` en `decide`.',
  })
  id: string;

  @ApiProperty({ example: 'Call the train company.' })
  textEn: string;
}

/** Decisión del nodo. */
export class StoryDecisionDto {
  @ApiProperty({
    example: "Ana's laptop is on the train. What should she do?",
  })
  promptEn: string;

  @ApiProperty({
    type: [StoryDecisionOptionDto],
    description: 'Las 2 o 3 opciones, barajadas.',
  })
  options: StoryDecisionOptionDto[];
}

/** Un nodo de la historia tal como lo ve el usuario. */
export class StoryNodeDto {
  @ApiProperty({ description: 'Id del nodo en el guion.', example: 's1' })
  nodeId: string;

  @ApiProperty({
    type: [String],
    description:
      'De 1 a 3 párrafos, crudos: el vocabulario va marcado como `{{palabra|traducción|tipo}}`, con `tipo` uno de `noun`, `verb`, `adjective`, `adverb` o `phrase`.',
    example: [
      'Ana {{gets on|sube a|phrase}} the train at 8 a.m. She has a big {{presentation|presentación|noun}} today.',
    ],
  })
  paragraphsEn: string[];

  @ApiProperty({
    type: StoryQuestionDto,
    nullable: true,
    description: 'Pregunta de comprensión; null si el nodo no tiene.',
  })
  question: StoryQuestionDto | null;

  @ApiProperty({
    type: StoryDecisionDto,
    nullable: true,
    description:
      'Decisión; null en un final y en una lectura que ya no está activa.',
  })
  decision: StoryDecisionDto | null;

  @ApiProperty({
    type: StoryEndingDto,
    nullable: true,
    description: 'El final, si el nodo lo es; null en los demás.',
  })
  ending: StoryEndingDto | null;
}

/** La pregunta del nodo actual ya respondida, para retomar la lectura. */
export class StoryRunAnswerDto {
  @ApiProperty({ format: 'uuid', description: 'La opción elegida.' })
  optionId: string;

  @ApiProperty({ example: true })
  correct: boolean;

  @ApiProperty({ format: 'uuid', description: 'La opción correcta.' })
  correctOptionId: string;

  @ApiProperty({ example: 'She has a big presentation' })
  correctAnswer: string;

  @ApiProperty({
    example: 'El texto dice: “she has a big presentation today.”',
  })
  explanationEs: string;
}

/**
 * Una lectura: respuesta de `POST /stories/:slug/runs`,
 * `GET /story-runs/:id` y `POST /story-runs/:id/abandon`.
 */
export class StoryRunDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'the-lost-laptop' })
  storySlug: string;

  @ApiProperty({
    enum: STORY_RUN_STATUSES,
    description:
      '`active`: se está leyendo. `completed`: llegó a un final. `abandoned`: se abandonó o se empezó otra de la misma historia.',
    example: 'active',
  })
  status: StoryRunStatus;

  @ApiProperty({
    type: StoryNodeDto,
    description:
      'El nodo actual. En una lectura completada es el final; en una abandonada, el nodo en el que se dejó (sin decisión).',
  })
  node: StoryNodeDto;

  @ApiProperty({
    type: StoryRunAnswerDto,
    nullable: true,
    description:
      'Resultado de la pregunta del nodo actual si ya se respondió; null si no tiene pregunta o aún no se responde (entonces `decide` responde `STORY_QUESTION_PENDING`).',
  })
  answer: StoryRunAnswerDto | null;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Preguntas acertadas en la lectura hasta ahora.',
    example: 1,
  })
  correctAnswers: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Preguntas respondidas en la lectura hasta ahora.',
    example: 1,
  })
  questions: number;
}

/** Respuesta de `POST /story-runs/:id/answer`. */
export class StoryAnswerResultDto {
  @ApiProperty({ example: true })
  correct: boolean;

  @ApiProperty({ format: 'uuid', description: 'La opción correcta.' })
  correctOptionId: string;

  @ApiProperty({
    description: 'Texto de la opción correcta.',
    example: 'She has a big presentation',
  })
  correctAnswer: string;

  @ApiProperty({
    example: 'El texto dice: “she has a big presentation today.”',
  })
  explanationEs: string;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: `Puntos de la respuesta: ${pointsPerCorrect} si es correcta y 0 si no. Se acreditan al total del usuario en esta misma respuesta (también si después se abandona la lectura).`,
    example: pointsPerCorrect,
  })
  pointsAwarded: number;

  @ApiProperty({
    type: AnswerStatsDto,
    description:
      'Puntos totales y nivel del usuario tras la respuesta (igual que en `progress`).',
  })
  stats: AnswerStatsDto;

  @ApiProperty({
    type: ProgressUpdateDto,
    description:
      'Progreso acreditado por la respuesta: sus puntos, racha, bono diario y logros. Toda respuesta cuenta como actividad, también una incorrecta (0 puntos).',
  })
  progress: ProgressUpdateDto;
}

/** Cierre de la lectura, en el `decide` que llega a un final. */
export class StoryRunSummaryDto {
  @ApiProperty({ example: 'saved' })
  endingId: string;

  @ApiProperty({ example: 'Final feliz' })
  endingTitleEs: string;

  @ApiProperty({ enum: STORY_ENDING_TYPES, example: 'good' })
  endingType: StoryEndingType;

  @ApiProperty({
    description: 'Es la primera vez que el usuario llega a este final.',
    example: true,
  })
  newEnding: boolean;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: `Puntos de las preguntas: ${pointsPerCorrect} por acierto. Sin el bono. Ya se acreditaron respuesta a respuesta: es solo para mostrar.`,
    example: 10,
  })
  points: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: `Bono de ${newEndingBonus} si es un final nuevo; 0 si ya lo había descubierto. Es lo único que se acredita al llegar al final.`,
    example: newEndingBonus,
  })
  bonus: number;

  @ApiProperty({ type: 'integer', minimum: 0, example: 2 })
  correctAnswers: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Preguntas respondidas en la lectura.',
    example: 3,
  })
  questions: number;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description: 'Finales descubiertos de la historia, contando este.',
    example: 1,
  })
  endingsFound: number;

  @ApiProperty({ type: 'integer', minimum: 2, example: 4 })
  endingsTotal: number;
}

/** Respuesta de `POST /story-runs/:id/decide`. */
export class StoryDecisionResultDto {
  @ApiProperty({
    type: StoryNodeDto,
    description: 'El siguiente nodo, o el final.',
  })
  node: StoryNodeDto;

  @ApiProperty({
    description: 'La lectura terminó (el siguiente nodo es un final).',
    example: false,
  })
  finished: boolean;

  @ApiProperty({
    type: StoryRunSummaryDto,
    nullable: true,
    description: 'Cierre de la lectura; null si aún no terminó.',
  })
  summary: StoryRunSummaryDto | null;

  @ApiProperty({
    type: AnswerStatsDto,
    description:
      'Puntos totales y nivel del usuario tras la decisión (con el bono acreditado si llegó a un final).',
  })
  stats: AnswerStatsDto;

  @ApiProperty({
    ...NEW_ACHIEVEMENTS_PROPERTY,
    description:
      'Logros que desbloqueó la lectura, en el orden del catálogo (igual que `progress.newAchievements`). Solo en el `decide` que llega a un final; vacío en los demás.',
  })
  newAchievements: AchievementDto[];

  @ApiProperty({
    type: ProgressUpdateDto,
    description:
      'Al llegar a un final: progreso acreditado por el bono de final nuevo (0 si ya lo conocía; cuenta como actividad), con racha, bono diario y logros. En una decisión intermedia, que no se puntúa: el estado actual, sin otorgar nada (`pointsAwarded` 0, `dailyBonus` 0, `streakExtended` false, `newAchievements` vacío).',
  })
  progress: ProgressUpdateDto;
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

/** Siguiente historia para leer, en el panel. */
export class DashboardStoryNextDto {
  @ApiProperty({ example: 'the-lost-laptop' })
  slug: string;

  @ApiProperty({ example: 'El portátil perdido' })
  title: string;

  @ApiProperty({
    description:
      'Es un reto: un nivel por encima del usuario (`levelState = challenge`).',
    example: false,
  })
  isChallenge: boolean;
}

/** Bloque `stories` de `GET /dashboard`. */
export class DashboardStoriesDto {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Finales descubiertos, sumando todas las historias.',
    example: 3,
  })
  endingsFound: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Finales que hay, sumando todas las historias.',
    example: 24,
  })
  endingsTotal: number;

  @ApiProperty({
    type: DashboardStoryNextDto,
    nullable: true,
    description:
      'Entre las que aún tienen finales por descubrir y no están `locked`: la primera recomendada (del nivel del usuario) sin ningún final, por `order`; si no hay, la `available` con menos finales descubiertos; si no, la `challenge` con menos finales (con `isChallenge`). null si no queda ninguna.',
  })
  next: DashboardStoryNextDto | null;
}
