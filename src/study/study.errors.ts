import { HttpStatus } from '@nestjs/common';
import {
  AppError,
  ErrorCode,
  ValidationError,
} from '../common/errors/app-error.js';

/** Errores previstos de la sesión de estudio (spec 5.3). */
export const StudyErrors = {
  topicNotFound: () =>
    new AppError(
      HttpStatus.NOT_FOUND,
      ErrorCode.TOPIC_NOT_FOUND,
      'El tema no existe.',
    ),
  sessionNotFound: () =>
    new AppError(
      HttpStatus.NOT_FOUND,
      ErrorCode.SESSION_NOT_FOUND,
      'La sesión de estudio no existe.',
    ),
  exerciseNotFound: () =>
    new AppError(
      HttpStatus.NOT_FOUND,
      ErrorCode.EXERCISE_NOT_FOUND,
      'El ejercicio no pertenece a esta sesión.',
    ),
  nothingToStudy: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.NOTHING_TO_STUDY,
      'Ya estás al día: no hay repasos ni palabras nuevas por ahora.',
    ),
  exerciseAlreadyAnswered: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.EXERCISE_ALREADY_ANSWERED,
      'Este ejercicio ya fue respondido.',
    ),
  sessionAlreadyCompleted: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.SESSION_ALREADY_COMPLETED,
      'La sesión ya está completada.',
    ),
  sessionNotFinished: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.SESSION_NOT_FINISHED,
      'Aún hay ejercicios sin responder en la sesión.',
    ),
  invalidOption: () =>
    new ValidationError([
      {
        field: 'answer',
        messages: ['answer must be the id of one of the exercise options'],
      },
    ]),
};
