import { jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { createTestApp } from './setup-e2e.js';

describe('Ping (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;

  beforeAll(async () => {
    // Autenticación y límites reales: /ping no debe depender de ninguno.
    app = await createTestApp({ auth: 'real', rateLimits: 'real' });
    dataSource = app.get(DataSource);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/ping responde 200 { pong: true } con Cache-Control: no-store', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/ping')
      .expect(200);

    expect(response.body).toEqual({ pong: true });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('no toca la base ni la sesión, aunque llegue una cookie', async () => {
    const query = jest.spyOn(dataSource, 'query');
    const createQueryRunner = jest.spyOn(dataSource, 'createQueryRunner');

    await request(app.getHttpServer())
      .get('/api/v1/ping')
      .set('Cookie', 'fluento_session=no-existe')
      .expect(200, { pong: true });

    expect(query).not.toHaveBeenCalled();
    expect(createQueryRunner).not.toHaveBeenCalled();
  });

  it('no tiene límite de intentos', async () => {
    for (let i = 0; i < 30; i += 1) {
      await request(app.getHttpServer()).get('/api/v1/ping').expect(200);
    }
  });

  it('GET /api/docs-json publica la ruta', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    const document = response.body as { paths: Record<string, unknown> };
    expect(Object.keys(document.paths)).toContain('/api/v1/ping');
  });
});
