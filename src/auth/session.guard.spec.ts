import { jest } from '@jest/globals';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest } from '../users/authenticated-request.js';
import type { User } from '../users/user.entity.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';
import type {
  ResolvedRequestUser,
  SessionResolver,
} from './session-resolver.js';
import { SessionGuard } from './session.guard.js';

const USER = { id: 'u-1', name: 'Ana' } as User;
const SESSION = { id: 's-1', userId: 'u-1', expiresAt: new Date(0) };

function contextFor(
  req: AuthenticatedRequest,
  isPublic = false,
  type = 'http',
): ExecutionContext {
  class Handler {}
  const handler = () => undefined;
  if (isPublic) Reflect.defineMetadata(IS_PUBLIC_KEY, true, handler);
  return {
    getType: () => type,
    getHandler: () => handler,
    getClass: () => Handler,
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => ({}),
    }),
  } as unknown as ExecutionContext;
}

function setup(resolved: ResolvedRequestUser | null) {
  const resolve = jest.fn<SessionResolver['resolve']>(() =>
    Promise.resolve(resolved),
  );
  return { guard: new SessionGuard(new Reflector(), { resolve }), resolve };
}

describe('SessionGuard', () => {
  it('con sesión deja el usuario y la sesión en el request', async () => {
    const { guard } = setup({ user: USER, session: SESSION });
    const req = {} as AuthenticatedRequest;

    await expect(guard.canActivate(contextFor(req))).resolves.toBe(true);
    expect(req.user).toBe(USER);
    expect(req.authSession).toBe(SESSION);
  });

  it('sin sesión responde 401 UNAUTHENTICATED', async () => {
    const { guard } = setup(null);

    await expect(
      guard.canActivate(contextFor({} as AuthenticatedRequest)),
    ).rejects.toMatchObject({ statusCode: 401, code: 'UNAUTHENTICATED' });
  });

  it('una ruta @Public() pasa sin buscar la sesión', async () => {
    const { guard, resolve } = setup(null);

    await expect(
      guard.canActivate(contextFor({} as AuthenticatedRequest, true)),
    ).resolves.toBe(true);
    expect(resolve).not.toHaveBeenCalled();
  });

  it('no aplica fuera de HTTP', async () => {
    const { guard, resolve } = setup(null);

    await expect(
      guard.canActivate(contextFor({} as AuthenticatedRequest, false, 'rpc')),
    ).resolves.toBe(true);
    expect(resolve).not.toHaveBeenCalled();
  });
});
