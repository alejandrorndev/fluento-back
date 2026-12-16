import { jest } from '@jest/globals';
import type { Response } from 'express';
import { HealthController } from './health.controller.js';
import type { HealthResponseDto } from './health-response.dto.js';
import type { HealthService } from './health.service.js';

describe('HealthController', () => {
  function setup(result: HealthResponseDto) {
    const service = { check: jest.fn(() => Promise.resolve(result)) };
    const status = jest.fn();
    const controller = new HealthController(
      service as unknown as HealthService,
    );
    return { controller, status, response: { status } as unknown as Response };
  }

  it('responde 200 si la base está arriba, con versión y commit', async () => {
    const body: HealthResponseDto = {
      status: 'ok',
      database: 'up',
      version: '0.6.0',
      commit: 'a1b2c3d',
    };
    const { controller, status, response } = setup(body);

    await expect(controller.check(response)).resolves.toEqual(body);
    expect(status).not.toHaveBeenCalled();
  });

  it('responde 503 si la base está caída, también con versión y commit', async () => {
    const body: HealthResponseDto = {
      status: 'error',
      database: 'down',
      version: '0.6.0',
      commit: null,
    };
    const { controller, status, response } = setup(body);

    await expect(controller.check(response)).resolves.toEqual(body);
    expect(status).toHaveBeenCalledWith(503);
  });
});
