import { Injectable } from '@nestjs/common';
import type { Clock } from './clock.js';

/** Reloj real del sistema. */
@Injectable()
export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}
