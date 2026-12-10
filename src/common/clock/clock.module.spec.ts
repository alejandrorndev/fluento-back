import { Test } from '@nestjs/testing';
import { CLOCK, type Clock } from './clock.js';
import { ClockModule } from './clock.module.js';
import { SystemClock } from './system-clock.js';

describe('ClockModule', () => {
  it('provee el reloj del sistema', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ClockModule],
    }).compile();

    const clock = moduleRef.get<Clock>(CLOCK);

    expect(clock).toBeInstanceOf(SystemClock);
    expect(clock.now()).toBeInstanceOf(Date);
    await moduleRef.close();
  });
});
