import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ClockModule } from './common/clock/clock.module.js';
import { appConfig } from './common/config/app.config.js';
import { envValidationSchema } from './common/config/env.validation.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [appConfig],
      validationSchema: envValidationSchema,
    }),
    DatabaseModule,
    ClockModule,
    HealthModule,
  ],
})
export class AppModule {}
