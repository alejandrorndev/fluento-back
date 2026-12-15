import { ApiProperty } from '@nestjs/swagger';
import { AchievementDto } from '../../achievements/dto/achievement.dto.js';

/**
 * Progreso otorgado por una acción (corte 5.1): puntos, bono diario, racha y
 * logros nuevos. Va en `progress` de toda respuesta que puntúa o completa.
 */
export class ProgressUpdateDto {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Puntos de esta acción, sin el bono diario.',
    example: 10,
  })
  pointsAwarded: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Bono diario: mayor que 0 solo en la primera actividad del día (zona del usuario).',
    example: 30,
  })
  dailyBonus: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Puntos totales del usuario tras esta acción.',
    example: 140,
  })
  totalPoints: number;

  @ApiProperty({ type: 'integer', minimum: 1, example: 2 })
  gameLevel: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Racha actual tras esta acción (0 si no estudió ni hoy ni ayer).',
    example: 4,
  })
  currentStreak: number;

  @ApiProperty({
    description:
      '`true` solo en la acción que movió la racha hoy (la primera actividad del día).',
    example: true,
  })
  streakExtended: boolean;

  @ApiProperty({
    type: [AchievementDto],
    description: 'Logros desbloqueados por esta acción.',
  })
  newAchievements: AchievementDto[];
}
