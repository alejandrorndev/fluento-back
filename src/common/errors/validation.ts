import {
  ValidationPipe,
  type ValidationError as ClassValidatorError,
} from '@nestjs/common';
import { type ErrorDetail, ValidationError } from './app-error.js';

/** Aplana los errores de `class-validator` a un detalle por campo (`a.b.c`). */
export function toErrorDetails(
  errors: ClassValidatorError[],
  parentPath = '',
): ErrorDetail[] {
  return errors.flatMap((error) => {
    const field = parentPath
      ? `${parentPath}.${error.property}`
      : error.property;
    const own: ErrorDetail[] = error.constraints
      ? [{ field, messages: Object.values(error.constraints) }]
      : [];
    return [...own, ...toErrorDetails(error.children ?? [], field)];
  });
}

/**
 * `ValidationPipe` global: descarta y rechaza propiedades no declaradas en el
 * DTO, transforma la entrada a sus tipos y responde `400 VALIDATION_ERROR`.
 */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors) => new ValidationError(toErrorDetails(errors)),
  });
}
