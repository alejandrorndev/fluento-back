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
import {
  WEEKDAY_LETTERS,
  type WeekdayLetter,
} from '../../gamification/week.rules.js';
import {
  DAILY_GOAL_IDS,
  type DailyGoalId,
} from '../../progress-award/daily-goals.rules.js';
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

/** Avance hacia la sugerencia de subir de nivel (inicio H). */
export class DashboardLevelProgressDto {
  @ApiProperty({
    enum: SELECTABLE_CEFR_LEVELS,
    nullable: true,
    description:
      'Nivel siguiente (el mismo de `levelUp.nextLevel`). null en B2 o más (no hay nivel seleccionable por encima); entonces el resto va en 0 (no se consulta).',
    example: 'A2',
  })
  nextLevel: SelectableCefrLevel | null;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    maximum: 100,
    description: [
      'Avance hacia la condición de `levelUp` (no mira el "Ahora no"):',
      '`floor(100 × ((1 − w) × min(1, consolidated / required) + w × grammarPassed / grammarTotal))`,',
      'con `w = 0.25` si el nivel tiene gramática y `w = 0` si no.',
      'Si `required` es 0 (nivel sin palabras del seed) la parte de palabras cuenta 0.',
      'Es 100 solo cuando se cumple la condición.',
    ].join(' '),
    example: 46,
  })
  percent: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Palabras del seed del nivel actual en caja >= 3 (consolidadas).',
    example: 120,
  })
  consolidated: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Consolidadas que pide la condición: `ceil(80 % × palabras del seed del nivel)`.',
    example: 240,
  })
  required: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Lecciones de gramática del nivel aprobadas.',
    example: 1,
  })
  grammarPassed: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Lecciones de gramática del nivel (0 si no tiene: no cuenta).',
    example: 4,
  })
  grammarTotal: number;
}

/** Un día de la semana del panel (inicio H). */
export class DashboardWeekDayDto {
  @ApiProperty({
    type: String,
    format: 'date',
    description: 'Fecha `YYYY-MM-DD` en la zona horaria del usuario.',
    example: '2026-12-14',
  })
  date: string;

  @ApiProperty({
    enum: WEEKDAY_LETTERS,
    enumName: 'WeekdayLetter',
    description:
      'Inicial del día en español: `L` lunes, `M` martes, `X` miércoles, `J` jueves, `V` viernes, `S` sábado, `D` domingo.',
    example: 'L',
  })
  weekday: WeekdayLetter;

  @ApiProperty({
    description:
      'Ese día contó para la racha: tuvo al menos una actividad (la primera respuesta puntuada del día en cualquier módulo), la misma definición que `stats.currentStreak`. Los días futuros son false.',
    example: true,
  })
  studied: boolean;

  @ApiProperty({
    description: 'Es hoy (zona horaria del usuario).',
    example: false,
  })
  isToday: boolean;
}

/** Una meta del día (inicio H). */
export class DashboardDailyGoalDto {
  @ApiProperty({
    enum: DAILY_GOAL_IDS,
    enumName: 'DailyGoalId',
    description: [
      'Meta del día (siempre en este orden):',
      '- `session`: completar hoy una sesión de estudio (de cualquier modo). Con una sesión completada hoy, `done = target` = sus ejercicios; si no, con una sesión abierta, sus ejercicios respondidos / sus ejercicios (sin reintentos; se cumple al completarla); si no, 0 / `gameConfig.dailyGoals.sessionExercises` (15).',
      '- `newWords`: palabras disponibles vistas por primera vez hoy / el cupo diario (`newWordsPerDay`), sin pasar de las que puede ver hoy (vistas hoy + disponibles sin ver). Con objetivo 0 está cumplida.',
      '- `dialogue`: diálogos completados hoy / 1.',
    ].join('\n'),
    example: 'session',
  })
  id: DailyGoalId;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Avance de hoy; nunca mayor que `target`.',
    example: 6,
  })
  done: number;

  @ApiProperty({ type: 'integer', minimum: 0, example: 15 })
  target: number;

  @ApiProperty({ description: 'La meta está cumplida hoy.', example: false })
  completed: boolean;
}

/** Metas del día (inicio H). Sin recompensa por meta: solo `dailyBonus`. */
export class DashboardDailyGoalsDto {
  @ApiProperty({
    type: [DashboardDailyGoalDto],
    description: 'Las 3 metas, en orden: `session`, `newWords`, `dialogue`.',
  })
  items: DashboardDailyGoalDto[];

  @ApiProperty({ type: 'integer', minimum: 0, maximum: 3, example: 1 })
  completedCount: number;

  @ApiProperty({
    type: 'integer',
    enum: [3],
    description: 'Número de metas: siempre 3.',
    example: 3,
  })
  total: number;
}

/** Bonus por cumplir las 3 metas del día (inicio H). */
export class DashboardDailyBonusDto {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Puntos del bonus (`gameConfig.dailyBonus.points`). Se suman una sola vez por día local, al cumplir la tercera meta (en la acción que la cumple; si no, al leer el panel).',
    example: 30,
  })
  points: number;

  @ApiProperty({
    description:
      'El bonus ya se otorgó hoy (ya está sumado en `stats.totalPoints`).',
    example: false,
  })
  awarded: boolean;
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
    type: [DashboardWeekDayDto],
    minItems: 7,
    maxItems: 7,
    description:
      'Semana actual del usuario (su zona horaria), de lunes a domingo: 7 días.',
  })
  week: DashboardWeekDayDto[];

  @ApiProperty({
    type: DashboardDailyGoalsDto,
    description: 'Metas del día (zona horaria del usuario).',
  })
  dailyGoals: DashboardDailyGoalsDto;

  @ApiProperty({
    type: DashboardDailyBonusDto,
    description: 'Bonus por cumplir las 3 metas del día.',
  })
  dailyBonus: DashboardDailyBonusDto;

  @ApiProperty({
    type: DashboardLevelUpDto,
    nullable: true,
    description:
      'Sugerencia de subir de nivel. null si no se cumple la condición, si ya está en B2 (no hay nivel seleccionable por encima) o si pulsó "Ahora no" (`POST /me/level-up/dismiss`) hace menos de 7 días.',
  })
  levelUp: DashboardLevelUpDto | null;

  @ApiProperty({
    type: DashboardLevelProgressDto,
    description:
      'Avance hacia la sugerencia de subir de nivel, con los mismos datos y umbrales que `levelUp`.',
  })
  levelProgress: DashboardLevelProgressDto;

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
