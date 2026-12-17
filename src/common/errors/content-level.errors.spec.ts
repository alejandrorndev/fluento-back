import { HttpStatus } from '@nestjs/common';
import { AppError, ErrorCode } from './app-error.js';
import { contentLevelLocked } from './content-level.errors.js';

describe('contentLevelLocked', () => {
  it('responde 403 CONTENT_LEVEL_LOCKED con el nivel requerido', () => {
    const error = contentLevelLocked('B1');

    expect(error).toBeInstanceOf(AppError);
    expect(error.toResponse()).toEqual({
      statusCode: HttpStatus.FORBIDDEN,
      code: ErrorCode.CONTENT_LEVEL_LOCKED,
      message: 'Se desbloquea al llegar a B1.',
      details: { requiredLevel: 'B1' },
    });
  });
});
