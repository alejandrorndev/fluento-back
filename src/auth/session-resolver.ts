import { Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { User } from '../users/user.entity.js';
import type { AuthSession } from './auth-session.js';
import { readSessionToken } from './session-cookie.js';
import { SessionsService } from './sessions.service.js';

/** Usuario (y sesión, si vino de una cookie) de un request. */
export interface ResolvedRequestUser {
  user: User;
  session: AuthSession | null;
}

/**
 * Resuelve el usuario de un request. La app usa `CookieSessionResolver`; las
 * pruebas e2e lo reemplazan (`createTestApp`) por uno que devuelve el usuario
 * fijo, sin cookie.
 */
export interface SessionResolver {
  resolve(req: Request, res: Response): Promise<ResolvedRequestUser | null>;
}

export const SESSION_RESOLVER = Symbol('SESSION_RESOLVER');

@Injectable()
export class CookieSessionResolver implements SessionResolver {
  constructor(private readonly sessions: SessionsService) {}

  async resolve(
    req: Request,
    res: Response,
  ): Promise<ResolvedRequestUser | null> {
    const token = readSessionToken(req);
    if (!token) return null;
    return this.sessions.resolve(token, res);
  }
}
