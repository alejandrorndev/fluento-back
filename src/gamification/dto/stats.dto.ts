import { ApiProperty } from '@nestjs/swagger';

/** Respuesta de `GET /me/stats`; el panel (corte 5) la reutiliza en `stats`. */
export class MeStatsDto {
  @ApiProperty({ type: 'integer', minimum: 0, example: 420 })
  totalPoints: number;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description: 'Nivel de juego: floor(sqrt(totalPoints / 100)) + 1.',
    example: 3,
  })
  gameLevel: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Puntos con los que empieza el nivel actual.',
    example: 400,
  })
  pointsForCurrentLevel: number;

  @ApiProperty({
    type: 'integer',
    minimum: 100,
    description: 'Puntos con los que empieza el nivel siguiente.',
    example: 900,
  })
  pointsForNextLevel: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description:
      'Días seguidos con actividad (al menos una respuesta puntuada en cualquier módulo). 0 si no estudió ni hoy ni ayer (en la zona del usuario).',
    example: 4,
  })
  currentStreak: number;

  @ApiProperty({ type: 'integer', minimum: 0, example: 9 })
  longestStreak: number;

  @ApiProperty({
    description:
      'Ya tuvo actividad hoy: al menos una respuesta puntuada (en la zona del usuario).',
    example: false,
  })
  studiedToday: boolean;
}

/** Total del usuario tras una respuesta. */
export class AnswerStatsDto {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'Puntos totales del usuario, incluida esta respuesta.',
    example: 105,
  })
  totalPoints: number;

  @ApiProperty({ type: 'integer', minimum: 1, example: 2 })
  gameLevel: number;
}
