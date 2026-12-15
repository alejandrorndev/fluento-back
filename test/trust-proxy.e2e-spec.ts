import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import { createTestApp } from './setup-e2e.js';

const HOUR = 60 * 60 * 1000;
/** IPs de documentación (RFC 5737). */
const CLIENT = '203.0.113.7';
const OTHER_CLIENT = '198.51.100.9';
const VERCEL_A = '192.0.2.10';
const VERCEL_B = '192.0.2.11';

/**
 * Producción (Render detrás del rewrite de Vercel): Vercel reemplaza
 * X-Forwarded-For por la IP del cliente y el balanceador de Render le agrega
 * la de Vercel. Con TRUST_PROXY_HOPS=2, `req.ip` (y la clave del límite de
 * intentos) es la del cliente, no la del edge de Vercel.
 */
describe('Trust proxy con TRUST_PROXY_HOPS=2 (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let defaultUserId: string;

  const http = () => request(app.getHttpServer());
  const guestVia = (client: string, vercel: string, name: string) =>
    http()
      .post('/api/v1/auth/guest')
      .set('X-Forwarded-For', `${client}, ${vercel}`)
      .send({ name });

  beforeAll(async () => {
    process.env.TRUST_PROXY_HOPS = '2';
    app = await createTestApp({
      auth: 'real',
      rateLimits: { guest: { max: 1, windowMs: HOUR } },
    });
    delete process.env.TRUST_PROXY_HOPS;
    dataSource = app.get(DataSource);
    defaultUserId = app.get<AppConfigType>(appConfig.KEY).defaultUserId;
  });

  afterAll(async () => {
    await dataSource.query('TRUNCATE sessions');
    await dataSource.query('DELETE FROM users WHERE id <> $1', [defaultUserId]);
    await app.close();
  });

  it('la clave del límite es la IP del cliente, no la de Vercel', async () => {
    await guestVia(CLIENT, VERCEL_A, 'Cliente uno').expect(201);

    // Mismo cliente por otro edge de Vercel: ya gastó su intento.
    const limited = await guestVia(CLIENT, VERCEL_B, 'Cliente uno bis');
    expect(limited.status).toBe(429);
    expect(limited.body).toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });

    // Otro cliente por el mismo edge: tiene su propio contador.
    await guestVia(OTHER_CLIENT, VERCEL_A, 'Cliente dos').expect(201);
  });
});
