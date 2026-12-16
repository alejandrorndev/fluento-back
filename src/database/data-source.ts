import { existsSync } from 'node:fs';
import { DataSource } from 'typeorm';
import { buildAppConfig } from '../common/config/app.config.js';
import { buildDataSourceOptions } from './data-source.options.js';

// Solo lo usa la CLI de TypeORM (scripts `migration:*`), fuera de Nest, así
// que carga el `.env` por su cuenta. `pnpm deploy:seed` lo salta
// (FLUENTO_SKIP_DOTENV=1): ahí solo cuentan las variables de su archivo.
if (process.env.FLUENTO_SKIP_DOTENV !== '1' && existsSync('.env')) {
  process.loadEnvFile('.env');
}

const { databaseUrl } = buildAppConfig(process.env);
if (!databaseUrl) {
  throw new Error('Falta la variable de entorno DATABASE_URL');
}

export default new DataSource(buildDataSourceOptions(databaseUrl));
