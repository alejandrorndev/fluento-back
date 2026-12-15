import { HttpStatus } from '@nestjs/common';
import {
  AppError,
  ErrorCode,
  ValidationError,
} from '../common/errors/app-error.js';

/** Errores previstos de Pronunciar (fase 4, corte 13). */
export const PronunciationErrors = {
  sessionNotFound: () =>
    new AppError(
      HttpStatus.NOT_FOUND,
      ErrorCode.PRONUNCIATION_SESSION_NOT_FOUND,
      'La sesión de pronunciación no existe.',
    ),
  sessionFinished: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.PRONUNCIATION_SESSION_FINISHED,
      'Esta sesión de pronunciación ya terminó. Empieza una nueva para seguir practicando.',
    ),
  noAttemptsLeft: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.PRONUNCIATION_NO_ATTEMPTS_LEFT,
      'Ya no quedan intentos para este ítem.',
    ),
  noContent: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.PRONUNCIATION_NO_CONTENT,
      'No hay contenido para armar una sesión de pronunciación.',
    ),
  /** `itemId` que no es un ítem de la sesión (`400 VALIDATION_ERROR`). */
  invalidItem: () =>
    new ValidationError([
      { field: 'itemId', messages: ['no es un ítem de la sesión'] },
    ]),
};
