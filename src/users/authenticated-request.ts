import type { Request } from 'express';
import type { AuthSession } from '../auth/auth-session.js';
import type { User } from './user.entity.js';

/**
 * Request después del `SessionGuard`: `user` es el usuario de la sesión y
 * `authSession` la sesión (null si el usuario no vino de una cookie, p. ej.
 * el usuario fijo de las pruebas e2e).
 */
export type AuthenticatedRequest = Request & {
  user?: User;
  authSession?: AuthSession | null;
};
