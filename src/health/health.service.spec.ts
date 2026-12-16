import { jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'node:fs';
import { DataSource } from 'typeorm';
import { appConfig } from '../common/config/app.config.js';
import { HealthService } from './health.service.js';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as {
  version: string;
};

describe('HealthService', () => {
  const query = jest.fn<DataSource['query']>();

  async function setup(gitCommit: string | null = 'a1b2c3d') {
    const moduleRef = await Test.createTestingModule({
      providers: [
        HealthService,
        { provide: DataSource, useValue: { query } },
        { provide: appConfig.KEY, useValue: { gitCommit } },
      ],
    }).compile();
    return moduleRef.get(HealthService);
  }

  beforeEach(() => {
    query.mockReset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('devuelve up, la versión de package.json y el commit si la base responde', async () => {
    query.mockResolvedValue([{ '?column?': 1 }]);
    const service = await setup();

    await expect(service.check()).resolves.toEqual({
      status: 'ok',
      database: 'up',
      version,
      commit: 'a1b2c3d',
    });
    expect(query).toHaveBeenCalledWith('SELECT 1');
  });

  it('devuelve down, con versión y commit, si la base falla', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    query.mockRejectedValue(new Error('ECONNREFUSED'));
    const service = await setup();

    await expect(service.check()).resolves.toEqual({
      status: 'error',
      database: 'down',
      version,
      commit: 'a1b2c3d',
    });
  });

  it('commit es null fuera de Render', async () => {
    query.mockResolvedValue([{ '?column?': 1 }]);
    const service = await setup(null);

    await expect(service.check()).resolves.toMatchObject({ commit: null });
  });
});
