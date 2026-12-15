import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { appConfig, type AppConfigType } from '../common/config/app.config.js';
import { AppError, ErrorCode } from '../common/errors/app-error.js';
import type { AuthenticatedRequest } from '../users/authenticated-request.js';
import {
  AUTH_RATE_LIMITS,
  type RateLimitName,
  type RateLimitRule,
  type RateLimitRules,
} from './auth.config.js';
import { ipRateLimitKey } from './client-ip.js';
import {
  RATE_LIMIT_KEY,
  type RateLimitMetadata,
} from './rate-limit.decorator.js';
import { RateLimiter } from './rate-limiter.js';

export const TOO_MANY_ATTEMPTS_MESSAGE =
  'Demasiados intentos. Espera un momento y vuelve a intentarlo.';

/** Pone `Retry-After` y devuelve el 429 TOO_MANY_ATTEMPTS para lanzar. */
export function tooManyAttempts(
  response: Response,
  retryAfterSeconds: number,
): AppError {
  response.setHeader('Retry-After', String(retryAfterSeconds));
  return new AppError(
    HttpStatus.TOO_MANY_REQUESTS,
    ErrorCode.TOO_MANY_ATTEMPTS,
    TOO_MANY_ATTEMPTS_MESSAGE,
  );
}

/**
 * Reglas activas de los límites: `null` si están apagados
 * (`AUTH_RATE_LIMIT_ENABLED=false` o reglas en `null`).
 */
@Injectable()
export class RateLimitPolicy {
  constructor(
    private readonly limiter: RateLimiter,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(AUTH_RATE_LIMITS) private readonly rules: RateLimitRules,
    @Inject(appConfig.KEY) private readonly config: AppConfigType,
  ) {}

  /** La regla `name`, o null si no limita. */
  rule(name: RateLimitName): RateLimitRule | null {
    if (!this.rules || !this.config.rateLimitEnabled) return null;
    return this.rules[name] ?? null;
  }

  /** Cuenta un intento con la regla `name`; 429 si ya no quedan. */
  hit(name: RateLimitName, subject: string, response: Response): void {
    const rule = this.rule(name);
    if (!rule) return;
    const result = this.limiter.hit(
      `${name}:${subject}`,
      rule,
      this.clock.now().getTime(),
    );
    if (!result.allowed) {
      throw tooManyAttempts(response, result.retryAfterSeconds);
    }
  }

  /** 429 si la regla `name` ya está agotada para `subject`, sin contar. */
  assertOpen(name: RateLimitName, subject: string, response: Response): void {
    const rule = this.rule(name);
    if (!rule) return;
    const retryAfter = this.limiter.blockedFor(
      `${name}:${subject}`,
      rule,
      this.clock.now().getTime(),
    );
    if (retryAfter !== null) throw tooManyAttempts(response, retryAfter);
  }

  /** Cuenta un intento sin rechazar este request (p. ej. un fallo ya ocurrido). */
  record(name: RateLimitName, subject: string): void {
    const rule = this.rule(name);
    if (!rule) return;
    this.limiter.hit(`${name}:${subject}`, rule, this.clock.now().getTime());
  }
}

/**
 * Límite de intentos por ruta (la regla de `@RateLimit(name, { by })`): por
 * IP (IPv6 por /64) o por usuario de la sesión. Al superarlo responde 429
 * `TOO_MANY_ATTEMPTS` con `Retry-After` en segundos. No limita sin
 * `@RateLimit`, con `AUTH_RATE_LIMIT_ENABLED=false` ni con las reglas en `null`.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly policy: RateLimitPolicy,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const meta = this.reflector.getAllAndOverride<
      RateLimitMetadata | undefined
    >(RATE_LIMIT_KEY, [context.getHandler(), context.getClass()]);
    if (!meta) return true;
    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    this.policy.hit(
      meta.name,
      subjectOf(request, meta),
      http.getResponse<Response>(),
    );
    return true;
  }
}

/** `user:<id>` o `ip:<ip o /64>`. Sin usuario, cae a la IP. */
function subjectOf(
  request: AuthenticatedRequest,
  meta: RateLimitMetadata,
): string {
  if (meta.by === 'user' && request.user) return `user:${request.user.id}`;
  return `ip:${ipRateLimitKey(request.ip ?? request.socket?.remoteAddress)}`;
}
