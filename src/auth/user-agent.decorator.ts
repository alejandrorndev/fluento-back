import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

/**
 * El `User-Agent` de la petición (opcional). Se usa un decorador propio en vez de
 * `@Headers('user-agent')` porque Swagger documentaría esa cabecera como obligatoria
 * y el cliente generado del front exigiría enviarla.
 */
export const UserAgent = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | undefined =>
    ctx.switchToHttp().getRequest<Request>().headers['user-agent'],
);
