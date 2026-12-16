import { Test } from '@nestjs/testing';
import { PingController } from './ping.controller.js';

describe('PingController', () => {
  it('responde { pong: true } sin dependencias', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [PingController],
    }).compile();

    expect(moduleRef.get(PingController).ping()).toEqual({ pong: true });
  });
});
