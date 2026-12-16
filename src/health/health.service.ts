import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { APP_VERSION } from '../common/app-version.js';
import { appConfig, type AppConfigType } from '../common/config/app.config.js';
import type { HealthResponseDto } from './health-response.dto.js';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly dataSource: DataSource,
    @Inject(appConfig.KEY) private readonly config: AppConfigType,
  ) {}

  /**
   * Comprueba la base de datos con `SELECT 1`. La versión y el commit van
   * siempre, también con la base caída.
   */
  async check(): Promise<HealthResponseDto> {
    const build = { version: APP_VERSION, commit: this.config.gitCommit };
    try {
      await this.dataSource.query('SELECT 1');
      return { status: 'ok', database: 'up', ...build };
    } catch (error) {
      this.logger.warn(
        `La base de datos no responde: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { status: 'error', database: 'down', ...build };
    }
  }
}
