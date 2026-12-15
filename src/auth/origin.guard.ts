import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { appConfig, type AppConfigType } from '../common/config/app.config.js';
import { AppError, ErrorCode } from '../common/errors/app-error.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Protección CSRF básica que se suma a `SameSite=Lax`: una mutación
 * (POST, PUT, PATCH o DELETE) con header `Origin` distinto de `CORS_ORIGIN`
 * responde 403 `FORBIDDEN_ORIGIN`. Sin header `Origin` (curl, pruebas,
 * peticiones del mismo origen que no lo mandan) se deja pasar.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(@Inject(appConfig.KEY) private readonly config: AppConfigType) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') {
      return true;
    }
    const request = context.switchToHttp().getRequest<Request>();
    if (!MUTATING_METHODS.has(request.method.toUpperCase())) {
      return true;
    }
    const origin = request.headers.origin;
    if (origin === undefined || origin === this.config.corsOrigin) {
      return true;
    }
    throw new AppError(
      HttpStatus.FORBIDDEN,
      ErrorCode.FORBIDDEN_ORIGIN,
      'La solicitud viene de un origen no permitido.',
    );
  }
}
