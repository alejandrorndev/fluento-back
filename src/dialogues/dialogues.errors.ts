import { HttpStatus } from '@nestjs/common';
import {
  AppError,
  ErrorCode,
  ValidationError,
} from '../common/errors/app-error.js';

/** Errores previstos de Diálogos (fase 3, corte 10). */
export const DialogueErrors = {
  dialogueNotFound: () =>
    new AppError(
      HttpStatus.NOT_FOUND,
      ErrorCode.DIALOGUE_NOT_FOUND,
      'El diálogo no existe.',
    ),
  runNotFound: () =>
    new AppError(
      HttpStatus.NOT_FOUND,
      ErrorCode.DIALOGUE_RUN_NOT_FOUND,
      'La partida del diálogo no existe.',
    ),
  runFinished: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.DIALOGUE_RUN_FINISHED,
      'Esta partida ya terminó. Empieza una nueva para volver a jugar el diálogo.',
    ),
  /** `choiceId` que no es una opción del nodo actual (`400 VALIDATION_ERROR`). */
  invalidChoice: () =>
    new ValidationError([
      {
        field: 'choiceId',
        messages: ['no es una opción del nodo actual de la partida'],
      },
    ]),
};
