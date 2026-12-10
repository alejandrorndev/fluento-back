import { join } from 'node:path';
import type { DataSourceOptions } from 'typeorm';
import { SnakeNamingStrategy } from './snake-naming.strategy.js';

// Desde `src` (pruebas) se cargan archivos `.ts`; desde `dist`, los `.js`
// compilados (sin tomar los `.d.ts`).
const extension = import.meta.filename.endsWith('.ts') ? 'ts' : 'js';
const srcRoot = join(import.meta.dirname, '..');

/** Opciones de conexión compartidas por la app y la CLI de TypeORM. */
export function buildDataSourceOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    synchronize: false,
    migrationsRun: false,
    entities: [join(srcRoot, '**', `*.entity.${extension}`)],
    migrations: [join(srcRoot, 'migrations', `*.${extension}`)],
    namingStrategy: new SnakeNamingStrategy(),
  };
}
