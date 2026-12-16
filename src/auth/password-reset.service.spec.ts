import { jest } from '@jest/globals';
import type { DataSource, EntityManager } from 'typeorm';
import { FakeClock } from '../common/clock/testing/fake-clock.js';
import type { AppConfigType } from '../common/config/app.config.js';
import { AppError } from '../common/errors/app-error.js';
import type { Mailer, MailMessage } from '../mail/mailer.js';
import type { User } from '../users/user.entity.js';
import type { PasswordHasher } from './password-hasher.js';
import { PASSWORD_RESET_SUBJECT } from './password-reset-email.js';
import type { PasswordResetToken } from './password-reset-token.entity.js';
import {
  PASSWORD_RESET_TOKEN_INVALID_MESSAGE,
  PasswordResetService,
} from './password-reset.service.js';
import type { SessionsService } from './sessions.service.js';
import { sha256Hex } from './token.js';

const NOW = new Date('2026-12-16T15:00:00Z');
const MINUTE_MS = 60 * 1000;
const FRONT = 'https://fluento-front-app.vercel.app';

const registered = {
  id: 'u-1',
  kind: 'registered',
  email: 'ana@example.com',
  passwordHash: 'h:vieja',
} as User;

function tokenRow(overrides: Partial<PasswordResetToken> = {}) {
  return {
    id: 't-1',
    userId: 'u-1',
    tokenHash: sha256Hex('el-token'),
    expiresAt: new Date(NOW.getTime() + 30 * MINUTE_MS),
    usedAt: null,
    createdAt: NOW,
    ...overrides,
  };
}

interface Options {
  user?: User | null;
  /** Fila que encuentra la búsqueda por hash (antes del hash). */
  found?: PasswordResetToken | null;
  /** Fila que ve el `SELECT ... FOR UPDATE` dentro de la transacción. */
  locked?: PasswordResetToken | null;
  /** Filas que cambia el update del usuario. */
  userAffected?: number;
  mailer?: Mailer;
}

/** Deja correr las promesas pendientes (el correo sale en segundo plano). */
const flush = () => new Promise((resolve) => setImmediate(resolve));

function setup(options: Options = {}) {
  const clock = new FakeClock(NOW);
  const sent: MailMessage[] = [];
  const mailer: Mailer = options.mailer ?? {
    send: jest.fn((message: MailMessage) => {
      sent.push(message);
      return Promise.resolve();
    }),
  };
  const getOne = jest.fn(() =>
    Promise.resolve(options.user === undefined ? registered : options.user),
  );
  const queryBuilder = {
    where: jest.fn(() => queryBuilder),
    andWhere: jest.fn(() => queryBuilder),
    getOne,
  };
  const update = jest.fn((entity: unknown) =>
    Promise.resolve({
      affected:
        (entity as { name?: string }).name === 'User'
          ? (options.userAffected ?? 1)
          : 1,
    }),
  );
  const insert = jest.fn(() => Promise.resolve({}));
  const deleteRows = jest.fn(() => Promise.resolve({}));
  const lockedFind = jest.fn(() =>
    Promise.resolve(
      options.locked === undefined
        ? (options.found ?? tokenRow())
        : options.locked,
    ),
  );
  const txManager = {
    update,
    insert,
    delete: deleteRows,
    findOne: lockedFind,
  } as unknown as EntityManager;
  const findOne = jest.fn(() =>
    Promise.resolve(options.found === undefined ? tokenRow() : options.found),
  );
  const dataSource = {
    manager: { createQueryBuilder: jest.fn(() => queryBuilder), findOne },
    transaction: jest.fn((work: (m: EntityManager) => Promise<unknown>) =>
      work(txManager),
    ),
  } as unknown as DataSource;
  const sessions = {
    destroyAllForUser: jest.fn(() => Promise.resolve()),
  };
  const hasher = {
    hash: jest.fn((password: string) => Promise.resolve(`h:${password}`)),
  };
  const config = { corsOrigin: FRONT } as AppConfigType;
  const service = new PasswordResetService(
    dataSource,
    sessions as unknown as SessionsService,
    hasher as unknown as PasswordHasher,
    mailer,
    clock,
    config,
  );
  return {
    service,
    sent,
    mailer,
    getOne,
    queryBuilder,
    update,
    insert,
    deleteRows,
    findOne,
    lockedFind,
    sessions,
    hasher,
    clock,
  };
}

describe('PasswordResetService.request', () => {
  it('busca una cuenta registrada por correo sin distinguir mayúsculas', async () => {
    const { service, queryBuilder } = setup();

    await service.request('ana@example.com');

    expect(queryBuilder.where).toHaveBeenCalledWith(
      'lower(user.email) = :email',
      { email: 'ana@example.com' },
    );
    expect(queryBuilder.andWhere).toHaveBeenCalledWith(
      "user.kind = 'registered'",
    );
  });

  it('anula los enlaces abiertos, guarda solo el hash del nuevo (30 min) y manda el correo', async () => {
    const { service, sent, update, insert, deleteRows } = setup();

    await service.request('ana@example.com');
    await flush();

    expect(deleteRows).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: 'u-1' }),
    );
    expect(update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: 'u-1' }),
      { usedAt: NOW },
    );
    expect(sent).toHaveLength(1);
    const [message] = sent;
    expect(message.to).toBe('ana@example.com');
    expect(message.subject).toBe(PASSWORD_RESET_SUBJECT);
    const match = /restablecer-contrasena\?token=([A-Za-z0-9_-]+)/.exec(
      message.text,
    );
    expect(match).not.toBeNull();
    const token = match![1];
    // 32 bytes en base64url = 43 caracteres.
    expect(token).toHaveLength(43);
    expect(message.text).toContain(
      `${FRONT}/restablecer-contrasena?token=${token}`,
    );
    expect(insert).toHaveBeenCalledWith(expect.anything(), {
      userId: 'u-1',
      tokenHash: sha256Hex(token),
      createdAt: NOW,
      expiresAt: new Date(NOW.getTime() + 30 * MINUTE_MS),
      usedAt: null,
    });
  });

  it('cada pedido usa un token distinto', async () => {
    const { service, sent } = setup();

    await service.request('ana@example.com');
    await service.request('ana@example.com');
    await flush();

    expect(sent).toHaveLength(2);
    expect(sent[0].text).not.toBe(sent[1].text);
  });

  it('sin cuenta registrada con ese correo no hace nada', async () => {
    const { service, sent, insert, update } = setup({ user: null });

    await service.request('nadie@example.com');
    await flush();

    expect(insert).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
  });

  it('un fallo del correo no rompe la solicitud y el log no lleva el token', async () => {
    const send = jest.fn(() =>
      Promise.reject(new Error('Brevo respondió 401 (unauthorized).')),
    );
    const { service, insert } = setup({ mailer: { send } });
    const logged: string[] = [];
    const logger = (service as unknown as { logger: { error: unknown } })
      .logger;
    logger.error = (message: string) => {
      logged.push(message);
    };

    await expect(service.request('ana@example.com')).resolves.toBeUndefined();
    await flush();

    expect(send).toHaveBeenCalledTimes(1);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain('Brevo respondió 401');
    const [[row]] = insert.mock.calls.map((call) => call.slice(1)) as [
      [{ tokenHash: string }],
    ];
    expect(logged[0]).not.toContain(row.tokenHash);
    expect(logged[0]).not.toContain('token=');
  });
});

describe('PasswordResetService.verify', () => {
  it('un token que sirve resuelve sin cambiar nada', async () => {
    const { service, findOne, update, insert, deleteRows, hasher, sessions } =
      setup();

    await expect(service.verify('el-token')).resolves.toBeUndefined();

    expect(findOne).toHaveBeenCalledWith(expect.anything(), {
      where: { tokenHash: sha256Hex('el-token') },
    });
    expect(update).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    expect(deleteRows).not.toHaveBeenCalled();
    expect(hasher.hash).not.toHaveBeenCalled();
    expect(sessions.destroyAllForUser).not.toHaveBeenCalled();
  });

  it('sigue sirviendo un instante antes de caducar', async () => {
    const { service } = setup({
      found: tokenRow({ expiresAt: new Date(NOW.getTime() + 1) }),
    });

    await expect(service.verify('el-token')).resolves.toBeUndefined();
  });

  it.each([
    ['inexistente', null],
    ['usado', tokenRow({ usedAt: NOW })],
    ['caducado', tokenRow({ expiresAt: NOW })],
  ])('token %s → 400 PASSWORD_RESET_TOKEN_INVALID', async (_case, found) => {
    const { service, update } = setup({ found });

    const error = await service.verify('el-token').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).toResponse()).toEqual({
      statusCode: 400,
      code: 'PASSWORD_RESET_TOKEN_INVALID',
      message: PASSWORD_RESET_TOKEN_INVALID_MESSAGE,
    });
    expect(update).not.toHaveBeenCalled();
  });
});

describe('PasswordResetService.confirm', () => {
  it('cambia la contraseña, marca el token usado y cierra todas las sesiones', async () => {
    const { service, update, hasher, sessions, findOne, lockedFind } = setup();

    await service.confirm('el-token', 'clave-nueva-1');

    expect(findOne).toHaveBeenCalledWith(expect.anything(), {
      where: { tokenHash: sha256Hex('el-token') },
    });
    expect(lockedFind).toHaveBeenCalledWith(expect.anything(), {
      where: { id: 't-1' },
      lock: { mode: 'pessimistic_write' },
    });
    expect(hasher.hash).toHaveBeenCalledWith('clave-nueva-1');
    expect(update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'u-1', kind: 'registered' },
      { passwordHash: 'h:clave-nueva-1' },
    );
    expect(update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: 'u-1' }),
      { usedAt: NOW },
    );
    // Solo cambia la contraseña: el código de recuperación no se toca.
    for (const [, , changes] of update.mock.calls as unknown as [
      unknown,
      unknown,
      object,
    ][]) {
      expect(changes).not.toHaveProperty('recoveryCodeHash');
    }
    expect(sessions.destroyAllForUser).toHaveBeenCalledWith('u-1');
  });

  it.each([
    ['inexistente', null],
    ['usado', tokenRow({ usedAt: NOW })],
    ['caducado', tokenRow({ expiresAt: NOW })],
  ])('token %s → 400 sin gastar argon2', async (_case, found) => {
    const { service, hasher, sessions } = setup({ found });

    const error = await service
      .confirm('el-token', 'clave-nueva-1')
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).toResponse()).toEqual({
      statusCode: 400,
      code: 'PASSWORD_RESET_TOKEN_INVALID',
      message: PASSWORD_RESET_TOKEN_INVALID_MESSAGE,
    });
    expect(hasher.hash).not.toHaveBeenCalled();
    expect(sessions.destroyAllForUser).not.toHaveBeenCalled();
  });

  it('400 si otra confirmación usó el token mientras tanto', async () => {
    const { service, update, sessions } = setup({
      locked: tokenRow({ usedAt: NOW }),
    });

    await expect(
      service.confirm('el-token', 'clave-nueva-1'),
    ).rejects.toMatchObject({ code: 'PASSWORD_RESET_TOKEN_INVALID' });
    expect(update).not.toHaveBeenCalled();
    expect(sessions.destroyAllForUser).not.toHaveBeenCalled();
  });

  it('400 si el token caduca entre la búsqueda y la transacción', async () => {
    const { service, clock } = setup();
    const hash = jest.fn(() => {
      clock.set(new Date(NOW.getTime() + 31 * MINUTE_MS));
      return Promise.resolve('h');
    });
    (service as unknown as { hasher: { hash: typeof hash } }).hasher.hash =
      hash;

    await expect(
      service.confirm('el-token', 'clave-nueva-1'),
    ).rejects.toMatchObject({ code: 'PASSWORD_RESET_TOKEN_INVALID' });
  });

  it('400 si el usuario ya no es un registrado', async () => {
    const { service, sessions } = setup({ userAffected: 0 });

    await expect(
      service.confirm('el-token', 'clave-nueva-1'),
    ).rejects.toMatchObject({ code: 'PASSWORD_RESET_TOKEN_INVALID' });
    expect(sessions.destroyAllForUser).not.toHaveBeenCalled();
  });
});
