import { SetMetadata } from '@nestjs/common';
import type { RateLimitName } from './auth.config.js';

export const RATE_LIMIT_KEY = 'fluento:rateLimit';

/** Por qué se cuenta: la IP del cliente (IPv6 por /64) o el usuario de la sesión. */
export type RateLimitBy = 'ip' | 'user';

export interface RateLimitOptions {
  /** `ip` por defecto. `user` exige una ruta con sesión (no `@Public()`). */
  by?: RateLimitBy;
}

/** Lo que guarda `@RateLimit` en la metadata de la ruta. */
export interface RateLimitMetadata {
  name: RateLimitName;
  by: RateLimitBy;
}

/**
 * Aplica a la ruta la regla `name` de `authConfig.rateLimits`. Va junto a
 * `@UseGuards(RateLimitGuard)`. Ej.: `@RateLimit('passwordCheck', { by: 'user' })`.
 */
export const RateLimit = (
  name: RateLimitName,
  options: RateLimitOptions = {},
): MethodDecorator & ClassDecorator =>
  SetMetadata(RATE_LIMIT_KEY, {
    name,
    by: options.by ?? 'ip',
  } satisfies RateLimitMetadata);
