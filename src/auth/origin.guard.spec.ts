import { HttpStatus } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { AppConfigType } from '../common/config/app.config.js';
import { AppError } from '../common/errors/app-error.js';
import { ErrorCode } from '../common/errors/error-code.js';
import { OriginGuard } from './origin.guard.js';

const CORS_ORIGIN = 'http://localhost:5173';

function contextFor(
  method: string,
  origin?: string,
  type = 'http',
): ExecutionContext {
  const headers: Record<string, string> = {};
  if (origin !== undefined) headers.origin = origin;
  return {
    getType: () => type,
    switchToHttp: () => ({ getRequest: () => ({ method, headers }) }),
  } as unknown as ExecutionContext;
}

const guard = new OriginGuard({ corsOrigin: CORS_ORIGIN } as AppConfigType);

describe('OriginGuard', () => {
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    'rechaza %s con un Origin distinto de CORS_ORIGIN (403 FORBIDDEN_ORIGIN)',
    (method) => {
      let error: unknown;
      try {
        guard.canActivate(contextFor(method, 'https://evil.example'));
      } catch (caught) {
        error = caught;
      }

      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).statusCode).toBe(HttpStatus.FORBIDDEN);
      expect((error as AppError).code).toBe(ErrorCode.FORBIDDEN_ORIGIN);
    },
  );

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    'deja pasar %s con el Origin exacto',
    (method) => {
      expect(guard.canActivate(contextFor(method, CORS_ORIGIN))).toBe(true);
    },
  );

  it.each(['POST', 'DELETE'])('deja pasar %s sin header Origin', (method) => {
    expect(guard.canActivate(contextFor(method))).toBe(true);
  });

  it.each(['GET', 'HEAD', 'OPTIONS'])(
    'no revisa %s aunque el Origin sea otro',
    (method) => {
      expect(
        guard.canActivate(contextFor(method, 'https://evil.example')),
      ).toBe(true);
    },
  );

  it('acepta el método en minúsculas', () => {
    expect(() =>
      guard.canActivate(contextFor('post', 'https://evil.example')),
    ).toThrow(AppError);
  });

  it.each([
    ['con barra final', `${CORS_ORIGIN}/`],
    ['con otro puerto', 'http://localhost:5174'],
    ['con otro esquema', 'https://localhost:5173'],
    ['en mayúsculas', CORS_ORIGIN.toUpperCase()],
    ['"null"', 'null'],
    ['vacío', ''],
  ])('exige coincidencia exacta: rechaza un Origin %s', (_label, origin) => {
    expect(() => guard.canActivate(contextFor('POST', origin))).toThrow(
      AppError,
    );
  });

  it('no aplica fuera de HTTP', () => {
    expect(
      guard.canActivate(contextFor('POST', 'https://evil.example', 'rpc')),
    ).toBe(true);
  });
});
