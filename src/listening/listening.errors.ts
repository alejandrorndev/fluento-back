import { HttpStatus } from '@nestjs/common';
import {
  AppError,
  ErrorCode,
  ValidationError,
} from '../common/errors/app-error.js';

/** Errores previstos de Escuchar (fase 4, corte 12). */
export const ListeningErrors = {
  sessionNotFound: () =>
    new AppError(
      HttpStatus.NOT_FOUND,
      ErrorCode.LISTENING_SESSION_NOT_FOUND,
      'La sesión de Escuchar no existe.',
    ),
  sessionFinished: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.LISTENING_SESSION_FINISHED,
      'Esta sesión de Escuchar ya terminó. Empieza una nueva.',
    ),
  itemAlreadyAnswered: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.LISTENING_ITEM_ALREADY_ANSWERED,
      'Ya respondiste este ítem.',
    ),
  notEnoughWords: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.LISTENING_NOT_ENOUGH_WORDS,
      'No hay palabras suficientes para una sesión de Escuchar.',
    ),
  /** `itemId` que no es un ítem de la sesión (`400 VALIDATION_ERROR`). */
  invalidItem: () =>
    new ValidationError([
      { field: 'itemId', messages: ['no es un ítem de esta sesión'] },
    ]),
  /** `optionId` ausente o que no es una opción del ítem `choose`. */
  invalidOption: () =>
    new ValidationError([
      { field: 'optionId', messages: ['no es una opción de este ítem'] },
    ]),
  /** Un `dictation` sin `text`. */
  missingText: () =>
    new ValidationError([
      { field: 'text', messages: ['es obligatorio en un ítem de dictado'] },
    ]),
  /** El campo no corresponde al tipo del ítem (`text` en un `choose` u `optionId` en un `dictation`). */
  fieldNotAllowed: (field: 'optionId' | 'text', type: 'choose' | 'dictation') =>
    new ValidationError([
      { field, messages: [`no corresponde a un ítem ${type}`] },
    ]),
};
