import { ApiExtraModels, ApiProperty, getSchemaPath } from '@nestjs/swagger';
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
  GRAMMAR_ATTEMPT_STATUSES,
  GRAMMAR_EXERCISE_TYPES,
  GRAMMAR_LESSON_STATUSES,
  type GrammarAttemptStatus,
  type GrammarExerciseType,
  type GrammarLessonStatus,
} from '../grammar.enums.js';

const { passPercent, pointsPerCorrect, firstPassBonus } = gameConfig.grammar;

// ---------------------------------------------------------------------------
// Lecciones
// ---------------------------------------------------------------------------

/** Una lección en `GET /grammar/lessons`. */
export class GrammarLessonSummaryDto {
  @ApiProperty({ example: 'verb-to-be' })
  slug: string;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description:
      'Posición global (1..N). Dentro del camino (su nivel y el reto), cada una se abre al aprobar la anterior del camino.',
    example: 1,
  })
  order: number;

  @ApiProperty({ example: 'El verbo to be' })
  title: string;

  @ApiProperty({ enum: CEFR_LEVELS, example: 'A1' })
  cefrLevel: CefrLevel;

  @ApiProperty({
    example: 'Úsalo para decir quién eres, cómo estás y dónde estás.',
  })
  summaryEs: string;

  @ApiProperty({
    enum: GRAMMAR_LESSON_STATUSES,
    description:
      '`passed`: el usuario ya la aprobó. `available`: se puede abrir (repaso, o primera de su camino o con la anterior del camino aprobada). `locked`: falta aprobar la anterior del camino (`levelState` `available`/`challenge`) o está por encima de su nivel (`levelState: locked`).',
    example: 'available',
  })
  status: GrammarLessonStatus;

  @ApiProperty({
    enum: LEVEL_STATES,
    description:
      'Ventana de nivel de la lección: `available` (su nivel o inferior), `challenge` (el siguiente, reto) o `locked` (dos o más por encima; abrirla da 403 `CONTENT_LEVEL_LOCKED`).',
    example: 'available',
  })
  levelState: LevelState;

  @ApiProperty({
    description:
      'Lección de un nivel inferior al del usuario: repaso opcional, siempre abierta y fuera del camino secuencial. El camino (su nivel y el reto) va en orden; `false` en las demás.',
    example: false,
  })
  review: boolean;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    nullable: true,
    description:
      'Mejor puntaje (aciertos) de los intentos enviados; null si nunca envió uno.',
    example: null,
  })
  bestScore: number | null;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description: 'Ejercicios de la lección (10 en el contenido real).',
    example: 10,
  })
  total: number;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'Intento abierto (sin terminar) del usuario en esta lección, para continuarlo con `GET /grammar/attempts/{id}`; null si no hay.',
    example: null,
  })
  openAttemptId: string | null;
}

/** Tabla de una lección: cada fila tiene tantas celdas como encabezados. */
export class GrammarTableDto {
  @ApiProperty({ type: [String], example: ['Sujeto', 'Afirmativo'] })
  headers: string[];

  @ApiProperty({
    type: 'array',
    items: { type: 'array', items: { type: 'string' } },
    example: [['I', 'am']],
  })
  rows: string[][];
}

/** Ejemplo de una lección. */
export class GrammarExampleDto {
  @ApiProperty({
    description: 'Frase en inglés con la parte clave entre `{{` y `}}`.',
    example: 'She {{is}} a developer.',
  })
  en: string;

  @ApiProperty({ example: 'Ella es desarrolladora.' })
  es: string;
}

/** Respuesta de `GET /grammar/lessons/:slug`. */
export class GrammarLessonDto extends GrammarLessonSummaryDto {
  @ApiProperty({
    type: [String],
    description: 'Párrafos de la explicación, en español.',
  })
  explanationEs: string[];

  @ApiProperty({
    type: GrammarTableDto,
    nullable: true,
    description: 'Tabla de la lección; null si no tiene.',
  })
  table: GrammarTableDto | null;

  @ApiProperty({ type: [GrammarExampleDto] })
  examples: GrammarExampleDto[];
}

// ---------------------------------------------------------------------------
// Intento
// ---------------------------------------------------------------------------

/** Opción de `choice` o palabra de `order`, con id opaco propio del intento. */
export class GrammarTokenDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'Id opaco, propio del intento: es lo que se envía como `optionId` o en `wordIds`.',
  })
  id: string;

  @ApiProperty({ example: 'are' })
  text: string;
}

/** Completar el único hueco (`___`) de `promptEn` con una de 4 opciones. */
export class GrammarChoiceExerciseDto {
  @ApiProperty({ format: 'uuid' })
  exerciseId: string;

  @ApiProperty({ enum: ['choice'], example: 'choice' })
  type: 'choice';

  @ApiProperty({
    description: 'Frase con un único hueco `___`.',
    example: 'They ___ at the office.',
  })
  promptEn: string;

  @ApiProperty({
    type: [GrammarTokenDto],
    description: 'Cuatro opciones, barajadas en cada intento.',
  })
  options: GrammarTokenDto[];
}

/** Ordenar las palabras (barajadas) para formar la frase que pide `promptEs`. */
export class GrammarOrderExerciseDto {
  @ApiProperty({ format: 'uuid' })
  exerciseId: string;

  @ApiProperty({ enum: ['order'], example: 'order' })
  type: 'order';

  @ApiProperty({ example: 'Ordena: Ella está cansada.' })
  promptEs: string;

  @ApiProperty({
    type: [GrammarTokenDto],
    description:
      'Palabras barajadas (de 3 a 8). Pueden repetirse textos: cada ficha tiene su id.',
  })
  words: GrammarTokenDto[];
}

/** Un ejercicio del intento; se distingue por `type`. */
export type GrammarExerciseDto =
  GrammarChoiceExerciseDto | GrammarOrderExerciseDto;

/** Esquema OpenAPI de `GrammarExerciseDto`: `oneOf` con discriminador `type`. */
export const GRAMMAR_EXERCISE_SCHEMA = {
  oneOf: [
    { $ref: getSchemaPath(GrammarChoiceExerciseDto) },
    { $ref: getSchemaPath(GrammarOrderExerciseDto) },
  ],
  discriminator: {
    propertyName: 'type',
    mapping: {
      choice: getSchemaPath(GrammarChoiceExerciseDto),
      order: getSchemaPath(GrammarOrderExerciseDto),
    },
  },
};

/** Respuesta de `POST /grammar/lessons/:slug/attempts`: sin respuestas. */
@ApiExtraModels(GrammarChoiceExerciseDto, GrammarOrderExerciseDto)
export class GrammarAttemptDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'verb-to-be' })
  lessonSlug: string;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description: 'Ejercicios del intento (10 en el contenido real).',
    example: 10,
  })
  total: number;

  @ApiProperty({
    enum: GRAMMAR_ATTEMPT_STATUSES,
    description:
      '`open`: se puede seguir respondiendo. `submitted`: ya se terminó.',
    example: 'open',
  })
  status: GrammarAttemptStatus;

  @ApiProperty({
    type: 'array',
    items: GRAMMAR_EXERCISE_SCHEMA,
    description:
      'Ejercicios en el orden de la lección, sin respuestas. Se responden uno a uno con `POST /grammar/attempts/{id}/answers`.',
  })
  exercises: GrammarExerciseDto[];

  @ApiProperty({
    type: () => [GrammarExerciseResultDto],
    description:
      'Resultados de los ejercicios ya respondidos, en el orden del intento ([] en un intento nuevo). Para continuar: el siguiente es el primero de `exercises` que no está aquí.',
  })
  results: GrammarExerciseResultDto[];

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Puntos ya ganados en el intento: por acierto y, si ya se terminó, el bono.',
    example: 15,
  })
  attemptPoints: number;
}

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

/** Resultado de un ejercicio del intento enviado. */
export class GrammarExerciseResultDto {
  @ApiProperty({ format: 'uuid' })
  exerciseId: string;

  @ApiProperty({ enum: GRAMMAR_EXERCISE_TYPES, example: 'choice' })
  type: GrammarExerciseType;

  @ApiProperty()
  correct: boolean;

  @ApiProperty({
    description:
      'Lo que respondió el usuario, como texto: la opción elegida o la frase armada con las palabras.',
    example: 'is',
  })
  answerGiven: string;

  @ApiProperty({
    description:
      'En `choice`, la opción correcta; en `order`, la frase esperada (`answer` del contenido).',
    example: 'are',
  })
  correctAnswer: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Por qué es así. Siempre presente en `choice`; en `order` puede ser null.',
    example: 'Con they se usa are.',
  })
  explanationEs: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Traducción al español de la frase completa. Solo en ejercicios `choice`; null en `order` o en intentos antiguos (creados antes de que existiera). Solo llega ya respondido el ejercicio: nunca en `exercises`.',
    example: 'Ellos están en la oficina.',
  })
  translationEs: string | null;
}

/** Respuesta de `POST /grammar/attempts/:id/answers`. */
export class GrammarAnswerResultDto {
  @ApiProperty({
    type: GrammarExerciseResultDto,
    description:
      'Corrección del ejercicio: si acertó, lo respondido, la respuesta correcta y la explicación.',
  })
  result: GrammarExerciseResultDto;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: `Puntos de esta respuesta: ${pointsPerCorrect} si acertó, 0 si no (ya sumados al total; igual a \`progress.pointsAwarded\`).`,
    example: pointsPerCorrect,
  })
  pointsAwarded: number;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description: 'Ejercicios respondidos del intento, contando este.',
    example: 3,
  })
  answered: number;

  @ApiProperty({ type: 'integer', minimum: 1, example: 10 })
  total: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Puntos ganados en el intento hasta ahora.',
    example: 15,
  })
  attemptPoints: number;

  @ApiProperty({
    type: ProgressUpdateDto,
    description:
      'Progreso otorgado: puntos, racha y bono diario (en la primera respuesta del día, acierte o no) y logros.',
  })
  progress: ProgressUpdateDto;
}

/** Lección que se abrió al aprobar por primera vez. */
export class GrammarUnlockedLessonDto {
  @ApiProperty({ example: 'articles' })
  slug: string;

  @ApiProperty({ example: 'Artículos a / an / the' })
  title: string;
}

/** Respuesta de `POST /grammar/attempts/:id/submit`. */
export class GrammarAttemptResultDto {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Aciertos del intento.',
    example: 8,
  })
  score: number;

  @ApiProperty({ type: 'integer', minimum: 1, example: 10 })
  total: number;

  @ApiProperty({
    description: `Aprobado: ${passPercent} % de aciertos o más.`,
    example: true,
  })
  passed: boolean;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: `Puntos sumados al total en esta llamada (igual a \`progress.pointsAwarded\`): el bono de ${firstPassBonus} si es la primera vez que aprueba la lección y, si se enviaron respuestas en el cuerpo, ${pointsPerCorrect} por cada acierto de esas. Los aciertos ya respondidos con \`/answers\` no se vuelven a sumar.`,
    example: firstPassBonus,
  })
  pointsAwarded: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: `Puntos del intento completo: ${pointsPerCorrect} por acierto más el bono, si lo hubo.`,
    example: 60,
  })
  attemptPoints: number;

  @ApiProperty({
    description:
      'Es la primera vez que el usuario aprueba esta lección (lleva el bono).',
    example: true,
  })
  firstPass: boolean;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Mejor puntaje de la lección, contando este intento.',
    example: 8,
  })
  bestScore: number;

  @ApiProperty({
    type: GrammarUnlockedLessonDto,
    nullable: true,
    description:
      'Lección siguiente de su camino (su nivel y el reto), que se abrió con esta aprobación. null si no se aprobó por primera vez, si era la última del camino, si la siguiente ya estaba aprobada o si la aprobada era de repaso.',
  })
  unlockedLesson: GrammarUnlockedLessonDto | null;

  @ApiProperty({
    type: [GrammarExerciseResultDto],
    description: 'Un resultado por ejercicio, en el orden del intento.',
  })
  results: GrammarExerciseResultDto[];

  @ApiProperty({
    type: AnswerStatsDto,
    description: 'Puntos totales y nivel del usuario tras sumar los puntos.',
  })
  stats: AnswerStatsDto;
  @ApiProperty(NEW_ACHIEVEMENTS_PROPERTY)
  newAchievements: AchievementDto[];

  @ApiProperty({
    type: ProgressUpdateDto,
    description:
      'Progreso otorgado al terminar (solo el bono; `stats` y `newAchievements` coinciden con él).',
  })
  progress: ProgressUpdateDto;
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

/** Próxima lección para practicar, en el panel. */
export class DashboardGrammarNextLessonDto {
  @ApiProperty({ example: 'articles' })
  slug: string;

  @ApiProperty({ example: 'Artículos a / an / the' })
  title: string;

  @ApiProperty({ enum: CEFR_LEVELS, example: 'A1' })
  cefrLevel: CefrLevel;

  @ApiProperty({ type: 'integer', minimum: 1, example: 2 })
  order: number;
}

/** Bloque `grammar` de `GET /dashboard`. */
export class DashboardGrammarDto {
  @ApiProperty({
    type: DashboardGrammarNextLessonDto,
    nullable: true,
    description:
      'La primera lección disponible sin aprobar de su camino (su nivel y el reto, por `order`), sin contar el repaso; null si no queda ninguna.',
  })
  nextLesson: DashboardGrammarNextLessonDto | null;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Lecciones aprobadas.',
    example: 1,
  })
  passed: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Lecciones en total.',
    example: 12,
  })
  total: number;
}
