import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import type { AuthenticatedRequest } from '../users/authenticated-request.js';
import { unauthenticated } from '../users/current-user.provider.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';
import { SESSION_RESOLVER, type SessionResolver } from './session-resolver.js';

/**
 * Guard global: salvo en las rutas `@Public()`, exige una sesión vigente y
 * deja el usuario en `req.user` y la sesión en `req.authSession`. Sin sesión
 * responde 401 UNAUTHENTICATED.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(SESSION_RESOLVER) private readonly resolver: SessionResolver,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(
      IS_PUBLIC_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (isPublic) return true;

    const http = context.switchToHttp();
    const req = http.getRequest<AuthenticatedRequest>();
    const resolved = await this.resolver.resolve(
      req,
      http.getResponse<Response>(),
    );
    if (!resolved) throw unauthenticated();
    req.user = resolved.user;
    req.authSession = resolved.session;
    return true;
  }
}
