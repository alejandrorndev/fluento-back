import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { HealthResponseDto } from './health-response.dto.js';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(private readonly dataSource: DataSource) {}

  /** Comprueba la base de datos con `SELECT 1`. */
  async check(): Promise<HealthResponseDto> {
    try {
      await this.dataSource.query('SELECT 1');
      return { status: 'ok', database: 'up' };
    } catch (error) {
      this.logger.warn(
        `La base de datos no responde: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { status: 'error', database: 'down' };
    }
  }
}
