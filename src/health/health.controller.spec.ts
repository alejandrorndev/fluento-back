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

  it('responde 200 si la base está arriba', async () => {
    const { controller, status, response } = setup({
      status: 'ok',
      database: 'up',
    });

    await expect(controller.check(response)).resolves.toEqual({
      status: 'ok',
      database: 'up',
    });
    expect(status).not.toHaveBeenCalled();
  });

  it('responde 503 si la base está caída', async () => {
    const { controller, status, response } = setup({
      status: 'error',
      database: 'down',
    });

    await expect(controller.check(response)).resolves.toEqual({
      status: 'error',
      database: 'down',
    });
    expect(status).toHaveBeenCalledWith(503);
  });
});
