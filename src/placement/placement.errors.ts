import { HttpStatus } from '@nestjs/common';
import {
  AppError,
  ErrorCode,
  ValidationError,
} from '../common/errors/app-error.js';

/** Errores previstos del examen de nivel (fase 7, corte 7.3). */
export const PlacementErrors = {
  /** 409 con `details.canStartAt` (ISO 8601). */
  cooldown: (canStartAt: Date) =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.PLACEMENT_COOLDOWN,
      'Ya hiciste el examen hace poco. Podrás repetirlo más adelante.',
      { canStartAt: canStartAt.toISOString() },
    ),
  attemptNotFound: () =>
    new AppError(
      HttpStatus.NOT_FOUND,
      ErrorCode.PLACEMENT_ATTEMPT_NOT_FOUND,
      'El examen no existe.',
    ),
  /**
   * Responder un intento terminado o abandonado, o terminar uno abandonado:
   * ya no está abierto. El mismo 404 en `answers` y `finish`.
   */
  attemptClosed: () =>
    new AppError(
      HttpStatus.NOT_FOUND,
      ErrorCode.PLACEMENT_ATTEMPT_NOT_FOUND,
      'Este examen ya no está abierto. Empieza uno nuevo.',
    ),
  itemNotInStage: () =>
    new AppError(
      HttpStatus.BAD_REQUEST,
      ErrorCode.PLACEMENT_ITEM_NOT_IN_STAGE,
      'La pregunta no es de la etapa actual del examen.',
    ),
  alreadyAnswered: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.PLACEMENT_ALREADY_ANSWERED,
      'Esta pregunta ya se respondió.',
    ),
  /** 409 con `details.answered` y `details.total`. */
  incomplete: (answered: number, total: number) =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.PLACEMENT_INCOMPLETE,
      'Aún faltan preguntas por responder.',
      { answered, total },
    ),
  notFinished: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.PLACEMENT_INCOMPLETE,
      'Termina el examen antes de aplicar el resultado.',
    ),
  alreadyApplied: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.PLACEMENT_ALREADY_APPLIED,
      'Ya decidiste qué hacer con el resultado de este examen.',
    ),
  /**
   * 503: el banco activo no alcanza para armar una etapa (falta un ítem o un
   * sustituto). Es un problema del contenido: el intento no se crea o sigue
   * en la etapa 1.
   */
  bankUnavailable: () =>
    new AppError(
      HttpStatus.SERVICE_UNAVAILABLE,
      ErrorCode.PLACEMENT_UNAVAILABLE,
      'El examen de nivel no está disponible en este momento. Inténtalo más tarde.',
    ),
  invalidOption: () =>
    new ValidationError([
      {
        field: 'optionId',
        messages: ['optionId no es una opción de la pregunta'],
      },
    ]),
};
