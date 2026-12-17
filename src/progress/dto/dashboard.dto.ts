import { ApiProperty } from '@nestjs/swagger';
import { DashboardAchievementsDto } from '../../achievements/dto/achievement.dto.js';
import {
  CEFR_LEVELS,
  type CefrLevel,
  SELECTABLE_CEFR_LEVELS,
  type SelectableCefrLevel,
} from '../../common/cefr-level.js';
import { MeStatsDto } from '../../gamification/dto/stats.dto.js';
import { DashboardDialoguesDto } from '../../dialogues/dto/dialogues.dto.js';
import { DashboardGrammarDto } from '../../grammar/dto/grammar.dto.js';
import { DashboardListeningDto } from '../../listening/dto/listening.dto.js';
import { DashboardPronunciationDto } from '../../pronunciation/dto/pronunciation.dto.js';
import { DashboardStoriesDto } from '../../stories/dto/stories.dto.js';
import { LEVEL_SOURCES, type LevelSource } from '../../users/level-source.js';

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

  @ApiProperty({
    enum: LEVEL_SOURCES,
    enumName: 'LevelSource',
    nullable: true,
    description:
      'De dónde salió el nivel: `default` (lo puso la app), `manual` (lo eligió el usuario) o `placement` (examen de nivel). Lo mismo que `GET /me`.',
    example: 'default',
  })
  levelSource: LevelSource | null;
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
      'Palabras nuevas que se pueden estudiar hoy: el menor entre el cupo diario restante y `unseenWords` (solo palabras disponibles para su nivel).',
    example: 10,
  })
  newWordsAvailable: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Palabras disponibles que el usuario nunca vio: las del seed de su nivel o inferiores y sus palabras propias (de cualquier nivel), sin filtro de tema y sin mirar el cupo diario. Si es mayor que 0 se puede pedir una sesión `extra` para aprender más.',
    example: 335,
  })
  unseenWords: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Palabras empezadas que están en pausa: del seed dos o más niveles por encima del usuario (p. ej. tras bajar de nivel). Las del nivel reto (uno por encima) no están en pausa: siguen en el repaso. Las pausadas no salen en repasos ni cuentan en `dueReviews`; vuelven al subir de nivel.',
    example: 0,
  })
  pausedWords: number;

  @ApiProperty({
    description:
      'Ya vio todas las palabras disponibles para su nivel (`unseenWords = 0`): toca repasar para consolidar, probar un reto o subir de nivel. No implica `levelUp`.',
    example: false,
  })
  levelExhausted: boolean;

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

/** Sugerencia de subir de nivel (fase 7, D5). */
export class DashboardLevelUpDto {
  @ApiProperty({
    enum: SELECTABLE_CEFR_LEVELS,
    description: 'Nivel al que se sugiere subir: el siguiente seleccionable.',
    example: 'A2',
  })
  nextLevel: SelectableCefrLevel;

  @ApiProperty({
    enum: ['mastery'],
    description:
      '`mastery`: al menos el 80 % de las palabras del seed de su nivel en caja >= 3 y toda la gramática de su nivel aprobada (o el nivel no tiene gramática).',
    example: 'mastery',
  })
  reason: 'mastery';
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
    type: DashboardLevelUpDto,
    nullable: true,
    description:
      'Sugerencia de subir de nivel. null si no se cumple la condición, si ya está en B2 (no hay nivel seleccionable por encima) o si pulsó "Ahora no" (`POST /me/level-up/dismiss`) hace menos de 7 días.',
  })
  levelUp: DashboardLevelUpDto | null;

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
