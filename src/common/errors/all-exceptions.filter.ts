import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppError, type ErrorResponseBody } from './app-error.js';
import { ErrorCode } from './error-code.js';

const GENERIC_HTTP_MESSAGE = 'No se pudo procesar la solicitud.';
const INTERNAL_MESSAGE =
  'Ocurrió un error inesperado. Intenta de nuevo más tarde.';

/** Mensajes en español para las excepciones HTTP que lanza Nest. */
const HTTP_MESSAGES: Partial<Record<number, string>> = {
  [HttpStatus.BAD_REQUEST]: 'La solicitud no es válida.',
  [HttpStatus.UNAUTHORIZED]: 'Se requiere autenticación.',
  [HttpStatus.FORBIDDEN]: 'No tienes permiso para realizar esta acción.',
  [HttpStatus.NOT_FOUND]: 'El recurso solicitado no existe.',
  [HttpStatus.METHOD_NOT_ALLOWED]: 'Método no permitido.',
  [HttpStatus.CONFLICT]:
    'La solicitud entra en conflicto con el estado actual.',
  [HttpStatus.PAYLOAD_TOO_LARGE]:
    'El cuerpo de la solicitud es demasiado grande.',
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: 'Tipo de contenido no admitido.',
  [HttpStatus.TOO_MANY_REQUESTS]: 'Demasiadas solicitudes. Intenta más tarde.',
  [HttpStatus.INTERNAL_SERVER_ERROR]: INTERNAL_MESSAGE,
  [HttpStatus.SERVICE_UNAVAILABLE]: 'El servicio no está disponible.',
};

/**
 * Convierte cualquier excepción al formato único de error de la API
 * (`{ statusCode, code, message, details? }`, spec 5.3):
 *
 * - `AppError` (incluido el `ValidationError` del `ValidationPipe`) → su contenido;
 * - `HttpException` de Nest → su código HTTP, con `code` derivado del estado;
 * - cualquier otra cosa → `500 INTERNAL_ERROR` con mensaje genérico, y el
 *   error completo al log.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const body = this.toBody(exception, http.getRequest<Request>());
    response.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown, request: Request): ErrorResponseBody {
    if (exception instanceof AppError) {
      return exception.toResponse();
    }

    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      if (statusCode >= 500) {
        this.logUnexpected(exception, request);
      }
      return {
        statusCode,
        code: codeForStatus(statusCode),
        message: HTTP_MESSAGES[statusCode] ?? GENERIC_HTTP_MESSAGE,
      };
    }

    this.logUnexpected(exception, request);
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: ErrorCode.INTERNAL_ERROR,
      message: INTERNAL_MESSAGE,
    };
  }

  private logUnexpected(exception: unknown, request: Request): void {
    const where = `${request.method} ${request.url}`;
    if (exception instanceof Error) {
      this.logger.error(`${where}: ${exception.message}`, exception.stack);
    } else {
      this.logger.error(`${where}: ${String(exception)}`);
    }
  }
}

/**
 * `code` de una `HttpException`: el nombre del estado HTTP (`NOT_FOUND`,
 * `FORBIDDEN`…). Un 400 es siempre una entrada inválida (por ejemplo, JSON
 * mal formado), así que usa `VALIDATION_ERROR`.
 */
function codeForStatus(statusCode: number): string {
  if (statusCode === Number(HttpStatus.BAD_REQUEST)) {
    return ErrorCode.VALIDATION_ERROR;
  }
  if (statusCode === Number(HttpStatus.INTERNAL_SERVER_ERROR)) {
    return ErrorCode.INTERNAL_ERROR;
  }
  const name = (HttpStatus as Record<number, string | undefined>)[statusCode];
  return name ?? 'HTTP_ERROR';
}
