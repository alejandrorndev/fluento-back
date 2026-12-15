import { HttpStatus } from '@nestjs/common';
import {
  AppError,
  ErrorCode,
  type ErrorDetail,
  ValidationError,
} from '../common/errors/app-error.js';
import type { AnswerProblem } from './grammar.rules.js';

/** Errores previstos de Gramática (fase 2, corte 8; corte 5.1). */
export const GrammarErrors = {
  lessonNotFound: () =>
    new AppError(
      HttpStatus.NOT_FOUND,
      ErrorCode.GRAMMAR_LESSON_NOT_FOUND,
      'La lección de gramática no existe.',
    ),
  lessonLocked: () =>
    new AppError(
      HttpStatus.FORBIDDEN,
      ErrorCode.GRAMMAR_LESSON_LOCKED,
      'Esta lección está bloqueada: aprueba la lección anterior para abrirla.',
    ),
  attemptNotFound: () =>
    new AppError(
      HttpStatus.NOT_FOUND,
      ErrorCode.GRAMMAR_ATTEMPT_NOT_FOUND,
      'El intento de gramática no existe.',
    ),
  attemptSubmitted: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.GRAMMAR_ATTEMPT_SUBMITTED,
      'Este intento ya se envió. Empieza uno nuevo para volver a practicar.',
    ),
  exerciseNotFound: () =>
    new AppError(
      HttpStatus.NOT_FOUND,
      ErrorCode.EXERCISE_NOT_FOUND,
      'El ejercicio no pertenece a este intento.',
    ),
  exerciseAlreadyAnswered: () =>
    new AppError(
      HttpStatus.CONFLICT,
      ErrorCode.EXERCISE_ALREADY_ANSWERED,
      'Este ejercicio ya fue respondido.',
    ),
  /** Respuestas que no corresponden al intento (`400 VALIDATION_ERROR`). */
  invalidAnswers: (problems: readonly AnswerProblem[]) => {
    const byField = new Map<string, string[]>();
    for (const { field, message } of problems) {
      byField.set(field, [...(byField.get(field) ?? []), message]);
    }
    const details: ErrorDetail[] = [...byField].map(([field, messages]) => ({
      field,
      messages,
    }));
    return new ValidationError(details);
  },
};
