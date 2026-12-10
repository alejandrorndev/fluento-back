import type { Clock } from '../clock.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Reloj para pruebas: devuelve la hora fijada y se puede adelantar. */
export class FakeClock implements Clock {
  private current: Date;

  constructor(initial: Date = new Date('2026-01-01T12:00:00Z')) {
    this.current = new Date(initial.getTime());
  }

  now(): Date {
    return new Date(this.current.getTime());
  }

  set(date: Date): void {
    this.current = new Date(date.getTime());
  }

  advanceDays(days: number): void {
    this.current = new Date(this.current.getTime() + days * MS_PER_DAY);
  }
}
