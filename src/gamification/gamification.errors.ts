import { HttpStatus } from '@nestjs/common';
import { AppError, ErrorCode } from '../common/errors/app-error.js';

export const USER_STATS_MISSING_MESSAGE =
  'El usuario no tiene estadísticas de juego. Ejecuta `pnpm seed` para crearlas.';

/** Errores de las estadísticas de juego. */
export const GamificationErrors = {
  /** Toda fila de `users` debe tener su `user_stats`: es un error interno. */
  statsMissing: () =>
    new AppError(
      HttpStatus.INTERNAL_SERVER_ERROR,
      ErrorCode.INTERNAL_ERROR,
      USER_STATS_MISSING_MESSAGE,
    ),
};
