import { HttpStatus } from '@nestjs/common';
import {
  AppError,
  ErrorCode,
  ValidationError,
} from '../common/errors/app-error.js';
import type { NothingToStudyReason } from './study.enums.js';

const NOTHING_TO_STUDY_MESSAGES: Record<NothingToStudyReason, string> = {
  'up-to-date': 'Ya estás al día: no hay repasos ni palabras nuevas por ahora.',
  'level-exhausted':
    'Ya empezaste todas las palabras disponibles de tu nivel y no hay repasos pendientes.',
  'extra-limit':
    'Ya practicaste todas las palabras nuevas extra de hoy. Vuelve mañana.',
  'no-challenge':
    'No quedan palabras del nivel siguiente para una sesión reto.',
  'challenge-limit': 'Ya practicaste las palabras reto de hoy. Vuelve mañana.',
};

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
  nothingToStudy: (reason: NothingToStudyReason) =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.NOTHING_TO_STUDY,
      NOTHING_TO_STUDY_MESSAGES[reason],
      { reason },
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
