import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthenticatedRequest } from '../users/authenticated-request.js';
import type { AuthSession } from './auth-session.js';

/** La sesión del request actual (`req.authSession`), o null. */
export function currentSessionOf(
  req: AuthenticatedRequest,
): AuthSession | null {
  return req.authSession ?? null;
}

/**
 * Inyecta la sesión actual: `handler(@CurrentSession() session: AuthSession | null)`.
 * Es null en rutas públicas y con el usuario fijo de las pruebas e2e.
 */
export const CurrentSession = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthSession | null =>
    currentSessionOf(context.switchToHttp().getRequest<AuthenticatedRequest>()),
);
