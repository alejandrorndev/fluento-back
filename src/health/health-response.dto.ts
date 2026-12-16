import { ApiProperty } from '@nestjs/swagger';

export type HealthStatus = 'ok' | 'error';
export type DatabaseStatus = 'up' | 'down';

/** Estado de la API y de su base de datos, con la versión desplegada. */
export class HealthResponseDto {
  @ApiProperty({ enum: ['ok', 'error'], example: 'ok' })
  status: HealthStatus;

  @ApiProperty({ enum: ['up', 'down'], example: 'up' })
  database: DatabaseStatus;

  @ApiProperty({
    description: 'Versión de la API (la de `package.json`).',
    example: '0.6.0',
  })
  version: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Commit desplegado (7 primeros caracteres de `RENDER_GIT_COMMIT`), o null fuera de Render.',
    example: 'a1b2c3d',
  })
  commit: string | null;
}
