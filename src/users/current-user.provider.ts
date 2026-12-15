import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError, ErrorCode } from '../common/errors/app-error.js';
import type { AuthenticatedRequest } from './authenticated-request.js';
import type { User } from './user.entity.js';

export const UNAUTHENTICATED_MESSAGE =
  'Necesitas iniciar sesión para continuar.';

/**
 * Único punto que resuelve el usuario actual: el que el `SessionGuard` dejó
 * en `req.user` a partir de la cookie de sesión. Los controladores no cambian.
 */
@Injectable()
export class CurrentUserProvider {
  getCurrentUser(request: AuthenticatedRequest): Promise<User> {
    if (!request.user) {
      return Promise.reject(unauthenticated());
    }
    return Promise.resolve(request.user);
  }
}

/** 401 UNAUTHENTICATED: no hay una sesión vigente. */
export function unauthenticated(): AppError {
  return new AppError(
    HttpStatus.UNAUTHORIZED,
    ErrorCode.UNAUTHENTICATED,
    UNAUTHENTICATED_MESSAGE,
  );
}
