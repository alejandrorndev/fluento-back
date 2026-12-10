/**
 * Catálogo de códigos de error de la API (spec, sección 5.3). Los códigos de
 * negocio se agregan en el corte que los usa.
 */
export const ErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  TOPIC_NOT_FOUND: 'TOPIC_NOT_FOUND',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
