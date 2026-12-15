import { ApiProperty, type ApiPropertyOptions } from '@nestjs/swagger';
import {
  ACHIEVEMENT_CODES,
  type AchievementCode,
} from '../achievements.catalog.js';

/**
 * Un logro del catálogo. Es lo que traen en `newAchievements` las respuestas
 * de las acciones que pueden desbloquear logros.
 */
export class AchievementDto {
  @ApiProperty({ enum: ACHIEVEMENT_CODES, example: 'first-session' })
  code: AchievementCode;

  @ApiProperty({ example: 'Primer paso' })
  name: string;

  @ApiProperty({ example: 'Completa tu primera sesión de estudio.' })
  description: string;

  @ApiProperty({ description: 'Emoji del logro.', example: '👣' })
  icon: string;
}

/** Avance hacia un logro de umbral. */
export class AchievementProgressDto {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Lo logrado, sin pasar de `target`.',
    example: 7,
  })
  current: number;

  @ApiProperty({ type: 'integer', minimum: 1, example: 10 })
  target: number;
}

/** Un logro del catálogo con su estado para el usuario. */
export class AchievementItemDto extends AchievementDto {
  @ApiProperty({
    format: 'date-time',
    nullable: true,
    type: String,
    description: 'Cuándo se desbloqueó; null si aún no.',
    example: null,
  })
  unlockedAt: string | null;

  @ApiProperty({
    type: AchievementProgressDto,
    nullable: true,
    description:
      'Avance en los logros de umbral (palabras, racha, nivel, lecciones…). null en los binarios (primera sesión, sesión sin errores, primera lección).',
  })
  progress: AchievementProgressDto | null;
}

/** Respuesta de `GET /achievements`. */
export class AchievementsDto {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Logros desbloqueados.',
    example: 7,
  })
  unlocked: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Logros del catálogo.',
    example: 20,
  })
  total: number;

  @ApiProperty({
    type: [AchievementItemDto],
    description: 'Todo el catálogo, en su orden.',
  })
  items: AchievementItemDto[];
}

/** Bloque `achievements` del panel. */
export class DashboardAchievementsDto {
  @ApiProperty({ type: 'integer', minimum: 0, example: 7 })
  unlocked: number;

  @ApiProperty({ type: 'integer', minimum: 0, example: 20 })
  total: number;
}

/** Propiedad `newAchievements` de las respuestas que desbloquean logros. */
export const NEW_ACHIEVEMENTS_PROPERTY: ApiPropertyOptions = {
  type: [AchievementDto],
  description:
    'Logros que desbloqueó esta acción, en el orden del catálogo. Vacío si ninguno.',
};
