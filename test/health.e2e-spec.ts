import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp } from './setup-e2e.js';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as {
  version: string;
};

describe('Salud y documentación (e2e)', () => {
  let app: INestApplication<App>;
  const previousCommit = process.env.RENDER_GIT_COMMIT;

  beforeAll(async () => {
    // Fuera de Render (local, CI) no hay RENDER_GIT_COMMIT.
    delete process.env.RENDER_GIT_COMMIT;
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
    if (previousCommit !== undefined) {
      process.env.RENDER_GIT_COMMIT = previousCommit;
    }
  });

  it('GET /api/v1/health responde 200 con la base arriba, la versión y commit null', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);

    expect(response.body).toEqual({
      status: 'ok',
      database: 'up',
      version,
      commit: null,
    });
  });

  it('una ruta inexistente responde 404 con el formato único de error', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/no-existe')
      .expect(404);

    expect(response.body).toEqual({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: expect.any(String) as unknown,
    });
  });

  it('GET /api/docs-json publica la ruta de salud', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    const document = response.body as { paths: Record<string, unknown> };
    expect(Object.keys(document.paths)).toContain('/api/v1/health');
  });
});

describe('Salud en Render (e2e)', () => {
  let app: INestApplication<App>;
  const previousCommit = process.env.RENDER_GIT_COMMIT;

  beforeAll(async () => {
    process.env.RENDER_GIT_COMMIT = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
    if (previousCommit === undefined) {
      delete process.env.RENDER_GIT_COMMIT;
    } else {
      process.env.RENDER_GIT_COMMIT = previousCommit;
    }
  });

  it('GET /api/v1/health incluye los 7 primeros caracteres de RENDER_GIT_COMMIT', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);

    expect(response.body).toEqual({
      status: 'ok',
      database: 'up',
      version,
      commit: 'a1b2c3d',
    });
  });
});
