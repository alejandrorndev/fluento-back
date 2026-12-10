/**
 * Catálogo de códigos de error de la API (spec, sección 5.3). Los códigos de
 * negocio se agregan en el corte que los usa.
 */
export const ErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  TOPIC_NOT_FOUND: 'TOPIC_NOT_FOUND',
  SESSION_NOT_FOUND: 'SESSION_NOT_FOUND',
  EXERCISE_NOT_FOUND: 'EXERCISE_NOT_FOUND',
  NOTHING_TO_STUDY: 'NOTHING_TO_STUDY',
  EXERCISE_ALREADY_ANSWERED: 'EXERCISE_ALREADY_ANSWERED',
  SESSION_ALREADY_COMPLETED: 'SESSION_ALREADY_COMPLETED',
  SESSION_NOT_FINISHED: 'SESSION_NOT_FINISHED',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
