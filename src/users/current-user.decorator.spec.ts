import { Controller, Get, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AllExceptionsFilter } from '../common/errors/all-exceptions.filter.js';
import { AppError } from '../common/errors/app-error.js';
import { createValidationPipe } from '../common/errors/validation.js';
import { CurrentUser, CurrentUserPipe } from './current-user.decorator.js';
import { CurrentUserProvider } from './current-user.provider.js';
import type { User } from './user.entity.js';

@Controller('me')
class MeController {
  @Get()
  me(@CurrentUser() user: User): { id: string; name: string } {
    return { id: user.id, name: user.name };
  }
}

describe('@CurrentUser()', () => {
  let app: INestApplication<App>;
  let current: (request: unknown) => Promise<User>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [MeController],
      providers: [
        CurrentUserPipe,
        {
          provide: CurrentUserProvider,
          useValue: {
            getCurrentUser: (request: unknown) => current(request),
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    // Igual que la app real: el ValidationPipe global no debe tocar el usuario.
    app.useGlobalPipes(createValidationPipe());
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('inyecta el usuario de CurrentUserProvider, que recibe el request', async () => {
    let received: unknown;
    current = (req) => {
      received = req;
      return Promise.resolve({ id: 'u-1', name: 'Estudiante' } as User);
    };

    const response = await request(app.getHttpServer()).get('/me').expect(200);

    expect(response.body).toEqual({ id: 'u-1', name: 'Estudiante' });
    expect(received).toMatchObject({ method: 'GET' });
  });

  it('propaga el error del proveedor', async () => {
    current = () =>
      Promise.reject(new AppError(500, 'INTERNAL_ERROR', 'Ejecuta pnpm seed.'));

    const response = await request(app.getHttpServer()).get('/me').expect(500);

    expect(response.body).toEqual({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Ejecuta pnpm seed.',
    });
  });
});
