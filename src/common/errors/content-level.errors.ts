import { HttpStatus } from '@nestjs/common';
import type { CefrLevel } from '../cefr-level.js';
import { AppError, ErrorCode } from './app-error.js';

/**
 * Contenido por encima de la ventana del usuario (`locked`, fase 7): 403
 * `CONTENT_LEVEL_LOCKED` con el nivel que lo desbloquea en `details`.
 */
export function contentLevelLocked(requiredLevel: CefrLevel): AppError {
  return new AppError(
    HttpStatus.FORBIDDEN,
    ErrorCode.CONTENT_LEVEL_LOCKED,
    `Se desbloquea al llegar a ${requiredLevel}.`,
    { requiredLevel },
  );
}
