import { ApiProperty } from '@nestjs/swagger';
import { DashboardAchievementsDto } from '../../achievements/dto/achievement.dto.js';
import { CEFR_LEVELS, type CefrLevel } from '../../common/cefr-level.js';
import { MeStatsDto } from '../../gamification/dto/stats.dto.js';
import { DashboardDialoguesDto } from '../../dialogues/dto/dialogues.dto.js';
import { DashboardGrammarDto } from '../../grammar/dto/grammar.dto.js';
import { DashboardListeningDto } from '../../listening/dto/listening.dto.js';
import { DashboardPronunciationDto } from '../../pronunciation/dto/pronunciation.dto.js';
import { DashboardStoriesDto } from '../../stories/dto/stories.dto.js';

/** El usuario actual, resumido para el saludo. */
export class DashboardUserDto {
  @ApiProperty({ example: 'Estudiante' })
  name: string;

  @ApiProperty({ enum: CEFR_LEVELS, example: 'B1' })
  cefrLevel: CefrLevel;

  @ApiProperty({
    description:
      'El usuario ya eligió su nivel (`PATCH /me`). Si es false, la app le pregunta antes de estudiar.',
    example: true,
  })
  levelChosen: boolean;
}

/** Lo que toca estudiar hoy (en la zona del usuario). */
export class DashboardTodayDto {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Palabras con el repaso pendiente (`nextReviewOn <= hoy`).',
    example: 12,
  })
  dueReviews: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Palabras nuevas que se pueden estudiar hoy: el menor entre el cupo diario restante y las palabras nunca vistas.',
    example: 10,
  })
  newWordsAvailable: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Palabras que el usuario nunca vio (las del seed y sus palabras propias), sin filtro de tema y sin mirar el cupo diario. Si es mayor que 0 se puede pedir una sesión `extra` para aprender más.',
    example: 335,
  })
  unseenWords: number;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Id de la sesión abierta; null si no hay.',
    example: null,
  })
  openSessionId: string | null;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description:
      'Solo si `dueReviews` es 0: el día del próximo repaso (`YYYY-MM-DD`). null si hay repasos pendientes o si no hay ninguno programado.',
    example: null,
  })
  nextReviewOn: string | null;
}

/** Progreso del vocabulario. */
export class DashboardVocabularyDto {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Vocabulario del usuario: las palabras del seed más sus palabras propias.',
    example: 420,
  })
  total: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Palabras empezadas (estudiadas al menos una vez).',
    example: 85,
  })
  started: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Palabras dominadas: en la caja 5.',
    example: 12,
  })
  mastered: number;
}

/** Respuesta de `GET /dashboard`. */
export class DashboardDto {
  @ApiProperty({ type: DashboardUserDto })
  user: DashboardUserDto;

  @ApiProperty({
    type: MeStatsDto,
    description: 'Lo mismo que `GET /me/stats`.',
  })
  stats: MeStatsDto;

  @ApiProperty({ type: DashboardTodayDto })
  today: DashboardTodayDto;

  @ApiProperty({ type: DashboardVocabularyDto })
  vocabulary: DashboardVocabularyDto;

  @ApiProperty({
    type: DashboardGrammarDto,
    description: 'Gramática: próxima lección para practicar y avance.',
  })
  grammar: DashboardGrammarDto;

  @ApiProperty({
    type: DashboardDialoguesDto,
    description: 'Diálogos: el siguiente para jugar y el avance.',
  })
  dialogues: DashboardDialoguesDto;

  @ApiProperty({
    type: DashboardStoriesDto,
    description: 'Historias: finales descubiertos y la siguiente para leer.',
  })
  stories: DashboardStoriesDto;

  @ApiProperty({
    type: DashboardListeningDto,
    description: 'Escuchar: sesiones completadas y mejor puntaje.',
  })
  listening: DashboardListeningDto;

  @ApiProperty({
    type: DashboardPronunciationDto,
    description: 'Pronunciar: sesiones completadas e ítems excelentes.',
  })
  pronunciation: DashboardPronunciationDto;

  @ApiProperty({
    type: DashboardAchievementsDto,
    description:
      'Logros desbloqueados del catálogo. Solo lee: no evalúa ni desbloquea.',
  })
  achievements: DashboardAchievementsDto;
}
