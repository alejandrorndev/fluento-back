import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AchievementDto,
  NEW_ACHIEVEMENTS_PROPERTY,
} from '../../achievements/dto/achievement.dto.js';
import { gameConfig } from '../../common/game.config.js';
import { AnswerStatsDto } from '../../gamification/dto/stats.dto.js';
import { ProgressUpdateDto } from '../../progress-award/dto/progress-update.dto.js';
import {
  LISTENING_ITEM_TYPES,
  LISTENING_SESSION_STATUSES,
  type ListeningItemType,
  type ListeningSessionStatus,
} from '../listening.enums.js';

const {
  items,
  chooseItems,
  dictationItems,
  pointsChoose,
  pointsDictation,
  perfectBonus,
  dictationMaxWords,
  typoCharsPerEdit,
} = gameConfig.listening;

/** Una opción de un ítem `choose`. */
export class ListeningOptionDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Id opaco, propio de la sesión.',
  })
  id: string;

  @ApiProperty({ description: 'Término en inglés.', example: 'postpone' })
  text: string;
}

/** Resultado de responder un ítem (`POST .../answers`, y `answer` al retomar). */
export class ListeningAnswerResultDto {
  @ApiProperty({ format: 'uuid' })
  itemId: string;

  @ApiProperty({
    description: 'Correcto; un `almost` también cuenta como correcto.',
    example: true,
  })
  correct: boolean;

  @ApiProperty({
    description: `Solo en un \`dictation\`: aceptado con pequeños errores (distancia de Levenshtein entre los textos normalizados, mayor que 0 y hasta \`floor(largo del esperado / ${typoCharsPerEdit})\`). Cuenta como correcto.`,
    example: false,
  })
  almost: boolean;

  @ApiProperty({
    description:
      'Solo en un `dictation`: se respondió vacío ("No lo entendí"). No es correcto (0 puntos) pero tampoco cuenta como fallo de la sesión.',
    example: false,
  })
  skipped: boolean;

  @ApiProperty({
    description:
      'Lo que se oía: el término (`choose`) o el texto del dictado (`dictation`).',
    example: 'We had to postpone the meeting until Friday.',
  })
  expected: string;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: `Lo que vale el ítem: ${pointsChoose} por \`choose\` correcto y ${pointsDictation} por \`dictation\` correcto; 0 si es incorrecto. Se acredita al total al responder (corte 5.1).`,
    example: pointsDictation,
  })
  pointsAwarded: number;

  @ApiPropertyOptional({
    description:
      'Nota en español. Solo en un `almost`: "Casi: revisa la ortografía.".',
    example: 'Casi: revisa la ortografía.',
  })
  feedbackEs?: string;

  @ApiProperty({
    type: 'string',
    format: 'uuid',
    nullable: true,
    description: 'La opción correcta en un `choose`; null en un `dictation`.',
  })
  correctOptionId: string | null;

  @ApiProperty({
    description: 'El término de la palabra.',
    example: 'postpone',
  })
  term: string;

  @ApiProperty({ description: 'Traducción del término.', example: 'posponer' })
  meaningEs: string;

  @ApiProperty({
    type: 'string',
    format: 'uuid',
    nullable: true,
    description: 'La opción elegida (`choose`); null en un `dictation`.',
  })
  optionId: string | null;

  @ApiProperty({
    type: 'string',
    nullable: true,
    description:
      'Lo que escribió el usuario (`dictation`, puede ser vacío); null en un `choose`.',
  })
  text: string | null;
}

/** Respuesta de `POST /listening/sessions/:id/answers` (corte 5.1). */
export class ListeningAnswerResponseDto extends ListeningAnswerResultDto {
  @ApiProperty({
    type: ProgressUpdateDto,
    description:
      'Progreso acreditado por esta respuesta: sus puntos (`pointsAwarded`, 0 si es incorrecta o saltada), racha y bono diario si es la primera actividad del día, y logros.',
  })
  progress: ProgressUpdateDto;
}

/** Un ítem de la sesión. */
export class ListeningItemDto {
  @ApiProperty({ format: 'uuid' })
  itemId: string;

  @ApiProperty({ enum: LISTENING_ITEM_TYPES, example: 'choose' })
  type: ListeningItemType;

  @ApiProperty({
    description: `Texto para el TTS; **no se muestra**. En un \`choose\` es el término; en un \`dictation\`, la frase de ejemplo si tiene ${dictationMaxWords} palabras o menos, si no el término.`,
    example: 'postpone',
  })
  audioText: string;

  @ApiProperty({
    type: [ListeningOptionDto],
    description:
      '4 opciones barajadas en un `choose` (sin decir cuál es la correcta); vacío en un `dictation`.',
  })
  options: ListeningOptionDto[];

  @ApiProperty({
    type: ListeningAnswerResultDto,
    nullable: true,
    description: 'El resultado si ya se respondió (para retomar); null si no.',
  })
  answer: ListeningAnswerResultDto | null;
}

/** Cierre de una sesión completada. */
export class ListeningSummaryDto {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Ítems correctos (incluidos los `almost`; los no respondidos cuentan como incorrectos y los saltados van aparte, en `skipped`).',
    example: 9,
  })
  correct: number;

  @ApiProperty({ type: 'integer', minimum: 1, example: items })
  total: number;

  @ApiProperty({ type: 'integer', minimum: 0, example: 6 })
  chooseCorrect: number;

  @ApiProperty({ type: 'integer', minimum: 0, example: chooseItems })
  chooseTotal: number;

  @ApiProperty({ type: 'integer', minimum: 0, example: 3 })
  dictationCorrect: number;

  @ApiProperty({ type: 'integer', minimum: 0, example: dictationItems })
  dictationTotal: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Dictados aceptados como `almost`.',
    example: 1,
  })
  almostCount: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Dictados saltados con "No lo entendí": ni aciertos ni fallos (`correct + skipped + wrong = total`).',
    example: 0,
  })
  skipped: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Ítems fallados: ni correctos ni saltados (los no respondidos cuentan como fallados).',
    example: 1,
  })
  wrong: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Puntos de los ítems, sin el bono; ya se acreditaron al responder cada uno.',
    example: 54,
  })
  points: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: `Bono de ${perfectBonus} si la sesión es perfecta; 0 si no.`,
    example: 0,
  })
  perfectBonus: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      '`points + perfectBonus`: lo que dio la sesión en total (los ítems al responder, el bono al completar).',
    example: 54,
  })
  pointsAwarded: number;

  @ApiProperty({
    description: `Todos los ítems correctos (${items}/${items}); un dictado saltado impide la sesión perfecta.`,
    example: false,
  })
  perfect: boolean;
}

/** Una sesión de Escuchar. */
export class ListeningSessionDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: LISTENING_SESSION_STATUSES, example: 'active' })
  status: ListeningSessionStatus;

  @ApiProperty({
    type: [ListeningItemDto],
    description: `Los ${items} ítems (${chooseItems} \`choose\` y ${dictationItems} \`dictation\`), en el orden de la sesión.`,
  })
  items: ListeningItemDto[];

  @ApiProperty({ type: 'integer', minimum: 0, example: 3 })
  answeredCount: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Ítems correctos hasta ahora.',
    example: 2,
  })
  correctCount: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Dictados saltados con "No lo entendí" hasta ahora.',
    example: 0,
  })
  skippedCount: number;

  @ApiProperty({ type: 'integer', minimum: 1, example: items })
  total: number;

  @ApiProperty({
    type: ListeningSummaryDto,
    nullable: true,
    description: 'El cierre, si la sesión está completada; null si no.',
  })
  summary: ListeningSummaryDto | null;
}

/** Respuesta de `POST /listening/sessions/:id/complete`. */
export class ListeningCompleteResultDto {
  @ApiProperty({ type: ListeningSummaryDto })
  summary: ListeningSummaryDto;

  @ApiProperty({
    type: AnswerStatsDto,
    description: 'Puntos totales y nivel del usuario tras completar.',
  })
  stats: AnswerStatsDto;

  @ApiProperty(NEW_ACHIEVEMENTS_PROPERTY)
  newAchievements: AchievementDto[];

  @ApiProperty({
    type: ProgressUpdateDto,
    description:
      'Progreso acreditado al completar: solo el bono de sesión perfecta (`pointsAwarded` = `summary.perfectBonus`); los puntos de los ítems ya se acreditaron al responder.',
  })
  progress: ProgressUpdateDto;
}

/** Bloque `listening` del panel. */
export class DashboardListeningDto {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Sesiones de Escuchar completadas.',
    example: 3,
  })
  sessionsCompleted: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    nullable: true,
    description: `Mejor puntaje (ítems correctos, 0–${items}) de una sesión completada; null si no hay.`,
    example: 9,
  })
  bestScore: number | null;

  @ApiProperty({
    type: 'string',
    format: 'uuid',
    nullable: true,
    description:
      'La sesión `active` del usuario, para "Continuar" con `GET /listening/sessions/:id`; null si no hay.',
  })
  activeSessionId: string | null;
}
