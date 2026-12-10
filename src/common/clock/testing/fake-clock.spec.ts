import { FakeClock } from './fake-clock.js';

describe('FakeClock', () => {
  it('devuelve la fecha fijada', () => {
    const clock = new FakeClock();
    const date = new Date('2026-12-10T08:00:00Z');

    clock.set(date);

    expect(clock.now()).toEqual(date);
  });

  it('avanza días', () => {
    const clock = new FakeClock(new Date('2026-12-10T08:00:00Z'));

    clock.advanceDays(3);

    expect(clock.now()).toEqual(new Date('2026-12-13T08:00:00Z'));
  });

  it('no se altera si se modifica la fecha devuelta', () => {
    const clock = new FakeClock(new Date('2026-12-10T08:00:00Z'));

    clock.now().setUTCFullYear(2000);

    expect(clock.now()).toEqual(new Date('2026-12-10T08:00:00Z'));
  });
});
