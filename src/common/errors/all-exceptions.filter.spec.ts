import { jest } from '@jest/globals';
import {
  type ArgumentsHost,
  HttpStatus,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { IsInt, IsUUID, Min } from 'class-validator';
import { AllExceptionsFilter } from './all-exceptions.filter.js';
import { AppError } from './app-error.js';
import { createValidationPipe } from './validation.js';

class CreateThingDto {
  @IsUUID()
  topicId: string;

  @IsInt()
  @Min(1)
  size: number;
}

function createHost() {
  const json = jest.fn();
  const status = jest.fn(() => ({ json }));
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ method: 'GET', url: '/api/v1/algo' }),
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

async function validationErrorFor(body: unknown): Promise<unknown> {
  try {
    await createValidationPipe().transform(body, {
      type: 'body',
      metatype: CreateThingDto,
    });
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un error de validación');
}

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();
  let logError: jest.SpiedFunction<Logger['error']>;

  beforeEach(() => {
    logError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    logError.mockRestore();
  });

  it('envía el contenido de un AppError', () => {
    const { host, status, json } = createHost();

    filter.catch(
      new AppError(
        409,
        'EXERCISE_ALREADY_ANSWERED',
        'Este ejercicio ya fue respondido.',
      ),
      host,
    );

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith({
      statusCode: 409,
      code: 'EXERCISE_ALREADY_ANSWERED',
      message: 'Este ejercicio ya fue respondido.',
    });
    expect(logError).not.toHaveBeenCalled();
  });

  it('convierte un error del ValidationPipe en 400 VALIDATION_ERROR con details por campo', async () => {
    const { host, status, json } = createHost();
    const error = await validationErrorFor({
      topicId: 'no-es-uuid',
      size: 0,
      extra: true,
    });

    filter.catch(error, host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Los datos enviados no son válidos.',
      details: expect.arrayContaining([
        { field: 'topicId', messages: [expect.any(String)] },
        { field: 'size', messages: [expect.any(String)] },
        { field: 'extra', messages: [expect.any(String)] },
      ]) as unknown,
    });
  });

  it('convierte una HttpException de Nest con code derivado del estado', () => {
    const { host, status, json } = createHost();

    filter.catch(new NotFoundException('Cannot GET /api/v1/no-existe'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(json).toHaveBeenCalledWith({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'El recurso solicitado no existe.',
    });
  });

  it('convierte cualquier otro error en 500 INTERNAL_ERROR sin filtrar el detalle', () => {
    const { host, status, json } = createHost();
    const error = new Error('connection to db at 10.0.0.1 failed: secreto');

    filter.catch(error, host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Ocurrió un error inesperado. Intenta de nuevo más tarde.',
    });
    expect(JSON.stringify(json.mock.calls)).not.toContain('secreto');
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining('secreto'),
      error.stack,
    );
  });
});
