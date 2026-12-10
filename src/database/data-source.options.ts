import type { DataSourceOptions } from 'typeorm';
import { ENTITIES } from './entities.js';
import { MIGRATIONS } from './migrations.js';
import { SnakeNamingStrategy } from './snake-naming.strategy.js';

/**
 * Opciones de conexión compartidas por la app y la CLI de TypeORM.
 * `migrationsRun` solo lo activa la app en desarrollo (`DB_MIGRATIONS_RUN`).
 */
export function buildDataSourceOptions(
  url: string,
  { migrationsRun = false }: { migrationsRun?: boolean } = {},
): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    synchronize: false,
    migrationsRun,
    entities: ENTITIES,
    migrations: MIGRATIONS,
    namingStrategy: new SnakeNamingStrategy(),
    // `gen_random_uuid()` viene con PostgreSQL 13+; no hace falta instalar
    // extensiones.
    uuidExtension: 'pgcrypto',
    installExtensions: false,
  };
}
