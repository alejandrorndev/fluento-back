import { Controller, HttpStatus, Post } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FakeClock } from '../common/clock/testing/fake-clock.js';
import { AppError } from '../common/errors/app-error.js';
import { ErrorCode } from '../common/errors/error-code.js';
import type { AppConfigType } from '../common/config/app.config.js';
import type { RateLimitRules } from './auth.config.js';
import { RateLimit } from './rate-limit.decorator.js';
import { RateLimitGuard, RateLimitPolicy } from './rate-limit.guard.js';
import { RateLimiter } from './rate-limiter.js';

const RULES: NonNullable<RateLimitRules> = {
  guest: { max: 2, windowMs: 60 * 60 * 1000 },
  recover: { max: 1, windowMs: 15 * 60 * 1000 },
  login: { max: 1, windowMs: 15 * 60 * 1000 },
};

@Controller('auth')
class FakeController {
  @Post('guest')
  @RateLimit('guest')
  guest(this: void): void {}

  @Post('recover')
  @RateLimit('recover')
  recover(this: void): void {}

  @Post('logout')
  logout(this: void): void {}

  @Post('password')
  @RateLimit('login', { by: 'user' })
  password(this: void): void {}
}

@RateLimit('login')
@Controller('login')
class ClassLevelController {
  @Post()
  login(this: void): void {}
}

interface FakeResponse {
  headers: Record<string, string>;
  setHeader(name: string, value: string): void;
}

function contextFor(
  controller: object,
  handler: (...args: never[]) => unknown,
  ip: string | null = '203.0.113.7',
  userId?: string,
): { context: ExecutionContext; response: FakeResponse } {
  const response: FakeResponse = {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
  };
  const request = {
    ip: ip ?? undefined,
    socket: { remoteAddress: '10.0.0.1' },
    user: userId ? { id: userId } : undefined,
  };
  const context = {
    getHandler: () => handler,
    getClass: () => controller,
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;
  return { context, response };
}

function setup(rules: RateLimitRules = RULES, rateLimitEnabled = true) {
  const clock = new FakeClock(new Date('2026-12-15T12:00:00Z'));
  const policy = new RateLimitPolicy(new RateLimiter(), clock, rules, {
    rateLimitEnabled,
  } as AppConfigType);
  const guard = new RateLimitGuard(new Reflector(), policy);
  return { clock, guard, policy };
}

function rejection(fn: () => unknown): AppError {
  try {
    fn();
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('No se lanzó ningún error');
}

const guestHandler = FakeController.prototype.guest;
const recoverHandler = FakeController.prototype.recover;

describe('RateLimitPolicy', () => {
  it('assertOpen no cuenta; record cuenta sin rechazar; luego assertOpen da 429', () => {
    const { policy } = setup();
    const response = contextFor(FakeController, recoverHandler).response;

    expect(() =>
      policy.assertOpen('recover', 'global', response as never),
    ).not.toThrow();
    policy.record('recover', 'global');
    policy.record('recover', 'global');

    expect(() =>
      policy.assertOpen('recover', 'global', response as never),
    ).toThrow(AppError);
    expect(response.headers['Retry-After']).toBe('900');
  });

  it('una regla ausente no limita', () => {
    const { policy } = setup({ guest: RULES.guest });
    expect(policy.rule('recover')).toBeNull();
    expect(policy.rule('guest')).toEqual(RULES.guest);
  });
});

describe('RateLimitGuard', () => {
  it('deja pasar hasta el límite y luego responde 429 con Retry-After', () => {
    const { guard } = setup();

    expect(
      guard.canActivate(contextFor(FakeController, guestHandler).context),
    ).toBe(true);
    expect(
      guard.canActivate(contextFor(FakeController, guestHandler).context),
    ).toBe(true);

    const { context, response } = contextFor(FakeController, guestHandler);
    const error = rejection(() => guard.canActivate(context));

    expect(error.statusCode).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(error.code).toBe(ErrorCode.TOO_MANY_ATTEMPTS);
    expect(response.headers['Retry-After']).toBe('3600');
  });

  it('usa el reloj inyectado: pasada la ventana vuelve a permitir', () => {
    const { clock, guard } = setup();
    guard.canActivate(contextFor(FakeController, recoverHandler).context);

    clock.set(new Date('2026-12-15T12:10:00Z'));
    const { context, response } = contextFor(FakeController, recoverHandler);
    rejection(() => guard.canActivate(context));
    expect(response.headers['Retry-After']).toBe('300');

    clock.set(new Date('2026-12-15T12:15:00Z'));
    expect(
      guard.canActivate(contextFor(FakeController, recoverHandler).context),
    ).toBe(true);
  });

  it('cuenta por IP', () => {
    const { guard } = setup();
    guard.canActivate(contextFor(FakeController, recoverHandler).context);

    expect(
      guard.canActivate(
        contextFor(FakeController, recoverHandler, '198.51.100.1').context,
      ),
    ).toBe(true);
  });

  it('agrupa IPv6 por /64: otra dirección del mismo /64 ya no pasa', () => {
    const { guard } = setup();
    guard.canActivate(
      contextFor(FakeController, recoverHandler, '2001:db8:1:2::1').context,
    );

    expect(() =>
      guard.canActivate(
        contextFor(FakeController, recoverHandler, '2001:db8:1:2:ffff::9')
          .context,
      ),
    ).toThrow(AppError);
    expect(
      guard.canActivate(
        contextFor(FakeController, recoverHandler, '2001:db8:1:3::1').context,
      ),
    ).toBe(true);
  });

  it("con { by: 'user' } cuenta por usuario, no por IP", () => {
    const { guard } = setup();
    const handler = FakeController.prototype.password;
    guard.canActivate(
      contextFor(FakeController, handler, '203.0.113.7', 'u-1').context,
    );

    // Mismo usuario desde otra IP: bloqueado.
    expect(() =>
      guard.canActivate(
        contextFor(FakeController, handler, '198.51.100.9', 'u-1').context,
      ),
    ).toThrow(AppError);
    // Otro usuario desde la misma IP: pasa.
    expect(
      guard.canActivate(
        contextFor(FakeController, handler, '203.0.113.7', 'u-2').context,
      ),
    ).toBe(true);
  });

  it('cuenta por ruta: cada regla tiene su contador', () => {
    const { guard } = setup();
    guard.canActivate(contextFor(FakeController, recoverHandler).context);

    expect(
      guard.canActivate(contextFor(FakeController, guestHandler).context),
    ).toBe(true);
  });

  it('sin req.ip usa la dirección del socket', () => {
    const { guard } = setup();
    guard.canActivate(contextFor(FakeController, recoverHandler, null).context);

    expect(() =>
      guard.canActivate(
        contextFor(FakeController, recoverHandler, null).context,
      ),
    ).toThrow(AppError);
    expect(
      guard.canActivate(contextFor(FakeController, recoverHandler).context),
    ).toBe(true);
  });

  it('lee la regla del controlador si el método no tiene una', () => {
    const { guard } = setup();
    const handler = ClassLevelController.prototype.login;
    guard.canActivate(contextFor(ClassLevelController, handler).context);

    expect(() =>
      guard.canActivate(contextFor(ClassLevelController, handler).context),
    ).toThrow(AppError);
  });

  it('no limita una ruta sin @RateLimit', () => {
    const { guard } = setup();
    const handler = FakeController.prototype.logout;

    for (let i = 0; i < 20; i++) {
      expect(
        guard.canActivate(contextFor(FakeController, handler).context),
      ).toBe(true);
    }
  });

  it('con AUTH_RATE_LIMIT_ENABLED=false no limita nada', () => {
    const { guard } = setup(RULES, false);

    for (let i = 0; i < 20; i++) {
      expect(
        guard.canActivate(contextFor(FakeController, recoverHandler).context),
      ).toBe(true);
    }
  });

  it('con las reglas en null no limita nada (pruebas e2e)', () => {
    const { guard } = setup(null);

    for (let i = 0; i < 20; i++) {
      expect(
        guard.canActivate(contextFor(FakeController, recoverHandler).context),
      ).toBe(true);
    }
  });
});
