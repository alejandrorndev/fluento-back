import { HttpStatus } from '@nestjs/common';
import {
  AppError,
  ErrorCode,
  ValidationError,
} from '../common/errors/app-error.js';

/** Errores previstos de Historias (fase 3, corte 11). */
export const StoryErrors = {
  storyNotFound: () =>
    new AppError(
      HttpStatus.NOT_FOUND,
      ErrorCode.STORY_NOT_FOUND,
      'La historia no existe.',
    ),
  runNotFound: () =>
    new AppError(
      HttpStatus.NOT_FOUND,
      ErrorCode.STORY_RUN_NOT_FOUND,
      'La lectura de la historia no existe.',
    ),
  runFinished: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.STORY_RUN_FINISHED,
      'Esta lectura ya terminó. Empieza una nueva para volver a leer la historia.',
    ),
  questionAlreadyAnswered: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.STORY_QUESTION_ALREADY_ANSWERED,
      'Ya respondiste la pregunta de esta parte de la historia.',
    ),
  questionPending: () =>
    new AppError(
      HttpStatus.BAD_REQUEST,
      ErrorCode.STORY_QUESTION_PENDING,
      'Responde la pregunta antes de decidir.',
    ),
  /** `optionId` que no es una opción del nodo actual (`400 VALIDATION_ERROR`). */
  invalidOption: (what: 'pregunta' | 'decisión') =>
    new ValidationError([
      {
        field: 'optionId',
        messages: [`no es una opción de la ${what} del nodo actual`],
      },
    ]),
};
