import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { appConfig, type AppConfigType } from '../common/config/app.config.js';
import { buildDataSourceOptions } from './data-source.options.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [appConfig.KEY],
      useFactory: (config: AppConfigType) =>
        buildDataSourceOptions(config.databaseUrl, {
          migrationsRun: config.migrationsRun,
        }),
    }),
  ],
})
export class DatabaseModule {}
