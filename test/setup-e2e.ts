import { existsSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/app.setup.js';

/**
 * Apunta la app a la base de pruebas: `DATABASE_URL_TEST` (del entorno o del
 * `.env`) reemplaza a `DATABASE_URL` antes de que Nest lea la configuración.
 */
function useTestDatabase(): void {
  if (existsSync('.env')) {
    // No sobrescribe variables que ya estén definidas en el proceso.
    process.loadEnvFile('.env');
  }
  const testUrl = process.env.DATABASE_URL_TEST;
  if (!testUrl) {
    throw new Error('Falta la variable de entorno DATABASE_URL_TEST');
  }
  if (testUrl === process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL_TEST no puede ser la base de desarrollo');
  }
  process.env.DATABASE_URL = testUrl;
}

/**
 * Levanta la app completa contra `fluento-db-test`, con la misma
 * configuración HTTP que `main.ts`, y aplica las migraciones pendientes.
 *
 * TypeORM carga `src/migrations/*.ts` con un `import()` propio que no pasa
 * por el transformador de Jest: lo resuelve Node, que quita los tipos de forma
 * nativa. Por eso las migraciones solo usan sintaxis de TypeScript que se
 * puede borrar sin transformar (`import type`, sin decoradores ni `enum`).
 */
export async function createTestApp(): Promise<INestApplication<App>> {
  useTestDatabase();

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication<INestApplication<App>>({
    logger: ['error', 'warn'],
  });
  setupApp(app);
  await app.init();
  await app.get(DataSource).runMigrations();
  return app;
}
