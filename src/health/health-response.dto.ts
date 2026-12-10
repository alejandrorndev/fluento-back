import { ApiProperty } from '@nestjs/swagger';

export type HealthStatus = 'ok' | 'error';
export type DatabaseStatus = 'up' | 'down';

/** Estado de la API y de su base de datos. */
export class HealthResponseDto {
  @ApiProperty({ enum: ['ok', 'error'], example: 'ok' })
  status: HealthStatus;

  @ApiProperty({ enum: ['up', 'down'], example: 'up' })
  database: DatabaseStatus;
}
