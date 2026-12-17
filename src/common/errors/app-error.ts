import { HttpStatus } from '@nestjs/common';
import { ErrorCode } from './error-code.js';

export { ErrorCode } from './error-code.js';

/** Errores de un campo de la entrada. */
export interface ErrorDetail {
  field: string;
  messages: string[];
}

/**
 * Detalles de un error: los errores por campo en `VALIDATION_ERROR`, o un
 * objeto con datos del error de negocio (p. ej. `{ requiredLevel }`).
 */
export type ErrorDetails = ErrorDetail[] | Record<string, unknown>;

/** Cuerpo de toda respuesta de error de la API. */
export interface ErrorResponseBody {
  statusCode: number;
  code: string;
  message: string;
  details?: ErrorDetails;
}

/**
 * Error previsto de la aplicación. El filtro global lo envía tal cual al
 * cliente, así que `message` debe estar en español y ser apto para mostrarse.
 */
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: ErrorDetails,
  ) {
    super(message);
    this.name = 'AppError';
  }

  toResponse(): ErrorResponseBody {
    return {
      statusCode: this.statusCode,
      code: this.code,
      message: this.message,
      ...(this.details ? { details: this.details } : {}),
    };
  }
}

/** Entrada inválida (`400 VALIDATION_ERROR`) con los errores de cada campo. */
export class ValidationError extends AppError {
  constructor(details: ErrorDetail[]) {
    super(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_ERROR,
      'Los datos enviados no son válidos.',
      details,
    );
    this.name = 'ValidationError';
  }
}
