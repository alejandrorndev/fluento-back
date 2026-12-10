import { join } from 'node:path';
import type { DataSourceOptions } from 'typeorm';
import { ENTITIES } from './entities.js';
import { SnakeNamingStrategy } from './snake-naming.strategy.js';

// Desde `src` (pruebas) se cargan archivos `.ts`; desde `dist`, los `.js`
// compilados (sin tomar los `.d.ts`).
const extension = import.meta.filename.endsWith('.ts') ? 'ts' : 'js';
const srcRoot = join(import.meta.dirname, '..');

/** Patrón de archivos de las migraciones, en `src` o en `dist`. */
export const MIGRATIONS_GLOB = join(srcRoot, 'migrations', `*.${extension}`);

/** Opciones de conexión compartidas por la app y la CLI de TypeORM. */
export function buildDataSourceOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    synchronize: false,
    migrationsRun: false,
    entities: ENTITIES,
    migrations: [MIGRATIONS_GLOB],
    namingStrategy: new SnakeNamingStrategy(),
    // `gen_random_uuid()` viene con PostgreSQL 13+; no hace falta instalar
    // extensiones.
    uuidExtension: 'pgcrypto',
    installExtensions: false,
  };
}
