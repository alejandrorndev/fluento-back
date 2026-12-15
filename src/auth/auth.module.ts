import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/user.entity.js';
import { UsersModule } from '../users/users.module.js';
import {
  AUTH_RATE_LIMITS,
  authConfig,
  type RateLimitRules,
} from './auth.config.js';
import { AuthController } from './auth.controller.js';
import { GuestsService } from './guests.service.js';
import { MeRecoveryCodeController } from './me-recovery-code.controller.js';
import { OriginGuard } from './origin.guard.js';
import { RateLimitGuard, RateLimitPolicy } from './rate-limit.guard.js';
import { RateLimiter } from './rate-limiter.js';
import { recoveryRandomProvider } from './recovery-code.js';
import { Session } from './session.entity.js';
import { CookieSessionResolver, SESSION_RESOLVER } from './session-resolver.js';
import { SessionGuard } from './session.guard.js';
import { SessionsService } from './sessions.service.js';

/**
 * Invitados y sesiones (fase 5, corte 14). Registra los guards globales en
 * este orden: `OriginGuard` (CSRF básico) y luego `SessionGuard`.
 */
@Module({
  imports: [TypeOrmModule.forFeature([Session, User]), UsersModule],
  controllers: [AuthController, MeRecoveryCodeController],
  providers: [
    SessionsService,
    GuestsService,
    CookieSessionResolver,
    { provide: SESSION_RESOLVER, useExisting: CookieSessionResolver },
    recoveryRandomProvider,
    RateLimiter,
    RateLimitGuard,
    RateLimitPolicy,
    // `RateLimitGuard` además respeta `AUTH_RATE_LIMIT_ENABLED=false`.
    {
      provide: AUTH_RATE_LIMITS,
      useValue: authConfig.rateLimits satisfies RateLimitRules,
    },
    { provide: APP_GUARD, useClass: OriginGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
  exports: [
    SessionsService,
    GuestsService,
    RateLimiter,
    RateLimitGuard,
    RateLimitPolicy,
    AUTH_RATE_LIMITS,
  ],
})
export class AuthModule {}
