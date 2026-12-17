import { jest } from '@jest/globals';
import type { Request, Response } from 'express';
import { type DataSource, type EntityManager, QueryFailedError } from 'typeorm';
import type { AchievementsService } from '../achievements/achievements.service.js';
import { FakeClock } from '../common/clock/testing/fake-clock.js';
import type { User } from '../users/user.entity.js';
import {
  AccountService,
  EMAIL_UNIQUE_INDEX,
  INVALID_CREDENTIALS_MESSAGE,
} from './account.service.js';
import type { PasswordHasher } from './password-hasher.js';
import type { SessionsService } from './sessions.service.js';

const NOW = new Date('2026-12-15T15:00:00Z');
const RES = {} as Response;
const REQ = {} as Request;
const SESSION = { id: 's-1', userId: 'u-1', expiresAt: NOW };
const ACHIEVEMENT = {
  code: 'account-created' as const,
  name: 'Cuenta creada',
  description: 'Crea tu cuenta para guardar tu progreso.',
  icon: '🔐',
};

const guest = {
  id: 'u-1',
  name: 'Ana',
  cefrLevel: 'B1',
  levelChosenAt: null,
  kind: 'guest',
  email: null,
  passwordHash: null,
  recoveryCodeHash: 'code-hash',
  registeredAt: null,
} as User;

const registered = {
  ...guest,
  kind: 'registered',
  email: 'ana@example.com',
  passwordHash: 'h:clave-actual',
  recoveryCodeHash: null,
  registeredAt: NOW,
} as User;

interface Options {
  /** Fila que ve el `SELECT ... FOR UPDATE` del registro. */
  locked?: User | null;
  /** Otro usuario ya usa el correo. */
  emailTaken?: boolean;
  /** Usuario que encuentra el login. */
  loginUser?: User | null;
  /** El update choca con el índice único (carrera). */
  uniqueViolation?: boolean;
}

function setup(options: Options = {}) {
  const update = jest.fn(() => {
    if (options.uniqueViolation) {
      return Promise.reject(
        new QueryFailedError('UPDATE users', [], {
          code: '23505',
          constraint: EMAIL_UNIQUE_INDEX,
        } as unknown as Error),
      );
    }
    return Promise.resolve({});
  });
  const query = jest.fn(() =>
    Promise.resolve(options.emailTaken ? [{ '?column?': 1 }] : []),
  );
  const findOne = jest.fn(() =>
    Promise.resolve(options.locked === undefined ? guest : options.locked),
  );
  const deleteRows = jest.fn(() => Promise.resolve({}));
  const getOne = jest.fn(() => Promise.resolve(options.loginUser ?? null));
  const queryBuilder = {
    where: jest.fn(() => queryBuilder),
    andWhere: jest.fn(() => queryBuilder),
    getOne,
  };
  const manager = {
    update,
    query,
    findOne,
    delete: deleteRows,
    createQueryBuilder: jest.fn(() => queryBuilder),
  } as unknown as EntityManager;
  const dataSource = {
    manager,
    transaction: jest.fn((work: (m: EntityManager) => Promise<unknown>) =>
      work(manager),
    ),
  } as unknown as DataSource;
  const sessions = {
    create: jest.fn(() => Promise.resolve(SESSION)),
    destroyAllForUser: jest.fn(() => Promise.resolve()),
    destroyFromRequest: jest.fn(() => Promise.resolve()),
    clearCookie: jest.fn(),
  };
  const evaluate = jest.fn(() => Promise.resolve([ACHIEVEMENT]));
  const hasher = {
    hash: jest.fn((password: string) => Promise.resolve(`h:${password}`)),
    verify: jest.fn((hash: string, password: string) =>
      Promise.resolve(hash === `h:${password}`),
    ),
    verifyNobody: jest.fn(() => Promise.resolve(false as const)),
  };
  const service = new AccountService(
    dataSource,
    sessions as unknown as SessionsService,
    { evaluate } as unknown as AchievementsService,
    hasher as unknown as PasswordHasher,
    new FakeClock(NOW),
  );
  return {
    service,
    update,
    query,
    findOne,
    deleteRows,
    queryBuilder,
    sessions,
    evaluate,
    hasher,
  };
}

describe('AccountService.register', () => {
  const body = { email: 'ana@example.com', password: 'una-clave-larga' };

  it('convierte al mismo usuario, anula el código, evalúa logros y rota la sesión', async () => {
    const { service, update, sessions, evaluate, findOne } = setup();

    const result = await service.register(guest, body, RES, 'UA');

    expect(findOne).toHaveBeenCalledWith(expect.anything(), {
      where: { id: 'u-1' },
      lock: { mode: 'pessimistic_write' },
    });
    expect(update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'u-1' },
      {
        kind: 'registered',
        email: 'ana@example.com',
        passwordHash: 'h:una-clave-larga',
        registeredAt: NOW,
        recoveryCodeHash: null,
      },
    );
    expect(evaluate).toHaveBeenCalledWith(expect.anything(), 'u-1');
    // L1: cierra TODAS las sesiones de invitado antes de abrir la de registrado.
    expect(sessions.destroyAllForUser).toHaveBeenCalledWith('u-1');
    expect(sessions.create).toHaveBeenCalledWith(
      'u-1',
      'registered',
      RES,
      'UA',
    );
    expect(sessions.destroyAllForUser.mock.invocationCallOrder[0]).toBeLessThan(
      sessions.create.mock.invocationCallOrder[0],
    );
    expect(result).toEqual({
      user: {
        name: 'Ana',
        cefrLevel: 'B1',
        levelChosen: false,
        levelSource: null,
        levelChosenAt: null,
        kind: 'registered',
        email: 'ana@example.com',
        hasRecoveryCode: false,
      },
      newAchievements: [ACHIEVEMENT],
    });
  });

  it('un registrado recibe 409 ALREADY_REGISTERED sin hashear nada', async () => {
    const { service, hasher, sessions } = setup();

    await expect(
      service.register(registered, body, RES, null),
    ).rejects.toMatchObject({ statusCode: 409, code: 'ALREADY_REGISTERED' });
    expect(hasher.hash).not.toHaveBeenCalled();
    expect(sessions.create).not.toHaveBeenCalled();
  });

  it('si otra petición lo registró antes (fila bloqueada), 409 ALREADY_REGISTERED', async () => {
    const { service, update } = setup({ locked: registered });

    await expect(
      service.register(guest, body, RES, null),
    ).rejects.toMatchObject({ code: 'ALREADY_REGISTERED' });
    expect(update).not.toHaveBeenCalled();
  });

  it('correo de otra cuenta (sin mayúsculas): 409 EMAIL_TAKEN antes de hashear, sin tocar la sesión', async () => {
    const { service, query, update, sessions, hasher } = setup({
      emailTaken: true,
    });

    await expect(
      service.register(guest, body, RES, null),
    ).rejects.toMatchObject({ statusCode: 409, code: 'EMAIL_TAKEN' });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('lower(email) = lower($1)'),
      ['ana@example.com', 'u-1'],
    );
    expect(update).not.toHaveBeenCalled();
    expect(sessions.create).not.toHaveBeenCalled();
    // M2: el correo ocupado no gasta argon2.
    expect(hasher.hash).not.toHaveBeenCalled();
  });

  it('una carrera contra el índice único también es 409 EMAIL_TAKEN', async () => {
    const { service } = setup({ uniqueViolation: true });

    await expect(
      service.register(guest, body, RES, null),
    ).rejects.toMatchObject({ code: 'EMAIL_TAKEN' });
  });
});

describe('AccountService.login', () => {
  const body = { email: 'ana@example.com', password: 'clave-actual' };

  it('con credenciales correctas cierra la sesión previa y crea una de registrado', async () => {
    const { service, sessions, queryBuilder } = setup({
      loginUser: registered,
    });

    await expect(service.login(body, REQ, RES, 'UA')).resolves.toEqual({
      user: expect.objectContaining({
        kind: 'registered',
        email: 'ana@example.com',
      }) as unknown,
    });
    expect(queryBuilder.where).toHaveBeenCalledWith(
      'lower(user.email) = :email',
      { email: 'ana@example.com' },
    );
    expect(sessions.destroyFromRequest).toHaveBeenCalledWith(REQ);
    expect(sessions.create).toHaveBeenCalledWith(
      'u-1',
      'registered',
      RES,
      'UA',
    );
  });

  it('contraseña incorrecta: 401 INVALID_CREDENTIALS, sin tocar sesiones', async () => {
    const { service, sessions } = setup({ loginUser: registered });

    await expect(
      service.login({ ...body, password: 'otra' }, REQ, RES, null),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
      message: INVALID_CREDENTIALS_MESSAGE,
    });
    expect(sessions.destroyFromRequest).not.toHaveBeenCalled();
    expect(sessions.create).not.toHaveBeenCalled();
  });

  it('correo inexistente: mismo error y una verificación de relleno (tiempo)', async () => {
    const { service, hasher } = setup({ loginUser: null });

    await expect(service.login(body, REQ, RES, null)).rejects.toMatchObject({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
      message: INVALID_CREDENTIALS_MESSAGE,
    });
    expect(hasher.verifyNobody).toHaveBeenCalledWith('clave-actual');
    expect(hasher.verify).not.toHaveBeenCalled();
  });
});

describe('AccountService.changeEmail', () => {
  it('cambia el correo si la contraseña es correcta', async () => {
    const { service, update } = setup();

    await expect(
      service.changeEmail(registered, {
        email: 'nueva@example.com',
        currentPassword: 'clave-actual',
      }),
    ).resolves.toMatchObject({ email: 'nueva@example.com' });
    expect(update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'u-1' },
      { email: 'nueva@example.com' },
    );
  });

  it('el mismo correo no escribe', async () => {
    const { service, update } = setup();

    await service.changeEmail(registered, {
      email: 'ana@example.com',
      currentPassword: 'clave-actual',
    });

    expect(update).not.toHaveBeenCalled();
  });

  it('un invitado recibe 409 NOT_REGISTERED', async () => {
    const { service } = setup();

    await expect(
      service.changeEmail(guest, { email: 'a@b.co', currentPassword: 'x' }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'NOT_REGISTERED' });
  });

  it('contraseña incorrecta: 403 WRONG_PASSWORD', async () => {
    const { service, update } = setup();

    await expect(
      service.changeEmail(registered, {
        email: 'a@b.co',
        currentPassword: 'mala',
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: 'WRONG_PASSWORD' });
    expect(update).not.toHaveBeenCalled();
  });

  it('correo de otra cuenta: 409 EMAIL_TAKEN', async () => {
    const { service } = setup({ emailTaken: true });

    await expect(
      service.changeEmail(registered, {
        email: 'otra@example.com',
        currentPassword: 'clave-actual',
      }),
    ).rejects.toMatchObject({ code: 'EMAIL_TAKEN' });
  });
});

describe('AccountService.changePassword', () => {
  it('guarda el hash nuevo y cierra las demás sesiones', async () => {
    const { service, update, sessions } = setup();

    await service.changePassword(registered, SESSION, {
      currentPassword: 'clave-actual',
      newPassword: 'clave-nueva-larga',
    });

    expect(update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'u-1' },
      { passwordHash: 'h:clave-nueva-larga' },
    );
    expect(sessions.destroyAllForUser).toHaveBeenCalledWith('u-1', 's-1');
  });

  it('contraseña incorrecta: 403 WRONG_PASSWORD sin cerrar sesiones', async () => {
    const { service, sessions } = setup();

    await expect(
      service.changePassword(registered, SESSION, {
        currentPassword: 'mala',
        newPassword: 'clave-nueva-larga',
      }),
    ).rejects.toMatchObject({ code: 'WRONG_PASSWORD' });
    expect(sessions.destroyAllForUser).not.toHaveBeenCalled();
  });

  it('un invitado recibe 409 NOT_REGISTERED', async () => {
    const { service } = setup();

    await expect(
      service.changePassword(guest, SESSION, {
        currentPassword: 'x',
        newPassword: 'clave-nueva-larga',
      }),
    ).rejects.toMatchObject({ code: 'NOT_REGISTERED' });
  });
});

describe('AccountService.logoutAll', () => {
  it('borra todas las sesiones, incluida la actual, y limpia la cookie', async () => {
    const { service, sessions } = setup();

    await service.logoutAll(registered, RES);

    expect(sessions.destroyAllForUser).toHaveBeenCalledWith('u-1');
    expect(sessions.clearCookie).toHaveBeenCalledWith(RES);
  });
});

describe('AccountService.deleteAccount', () => {
  it('un invitado con confirm BORRAR borra el usuario y limpia la cookie', async () => {
    const { service, deleteRows, sessions } = setup();

    await service.deleteAccount(guest, { confirm: 'BORRAR' }, RES);

    expect(deleteRows).toHaveBeenCalledWith(expect.anything(), { id: 'u-1' });
    expect(sessions.clearCookie).toHaveBeenCalledWith(RES);
  });

  it('un invitado sin confirm: 400 VALIDATION_ERROR en confirm', async () => {
    const { service, deleteRows } = setup();

    await expect(service.deleteAccount(guest, {}, RES)).rejects.toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: [{ field: 'confirm' }],
    });
    expect(deleteRows).not.toHaveBeenCalled();
  });

  it('un registrado con su contraseña borra el usuario', async () => {
    const { service, deleteRows } = setup();

    await service.deleteAccount(registered, { password: 'clave-actual' }, RES);

    expect(deleteRows).toHaveBeenCalled();
  });

  it('un registrado sin contraseña: 400; con una incorrecta: 403', async () => {
    const { service, deleteRows } = setup();

    await expect(
      service.deleteAccount(registered, { confirm: 'BORRAR' }, RES),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'password' }],
    });
    await expect(
      service.deleteAccount(registered, { password: 'mala' }, RES),
    ).rejects.toMatchObject({ statusCode: 403, code: 'WRONG_PASSWORD' });
    expect(deleteRows).not.toHaveBeenCalled();
  });
});
