import { jest } from '@jest/globals';
import type { Response } from 'express';
import type { Repository } from 'typeorm';
import { FakeClock } from '../common/clock/testing/fake-clock.js';
import type { AppConfigType } from '../common/config/app.config.js';
import type { User } from '../users/user.entity.js';
import type { Session } from './session.entity.js';
import {
  sessionDurationMs,
  sessionExpiry,
  SessionsService,
} from './sessions.service.js';
import { sha256Hex } from './token.js';

const NOW = new Date('2026-12-15T15:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

function fakeResponse() {
  return {
    cookie: jest.fn(),
    clearCookie: jest.fn(),
  };
}

function setup(found: Session | null = null, secure = false) {
  const clock = new FakeClock(NOW);
  const sessions = {
    create: jest.fn((v: Partial<Session>) => v),
    save: jest.fn((v: Partial<Session>) =>
      Promise.resolve({ id: 's-new', ...v }),
    ),
    delete: jest.fn(() => Promise.resolve({})),
    update: jest.fn(() => Promise.resolve({})),
    findOne: jest.fn(() => Promise.resolve(found)),
  };
  const users = { update: jest.fn(() => Promise.resolve({})) };
  const service = new SessionsService(
    sessions as unknown as Repository<Session>,
    users as unknown as Repository<User>,
    clock,
    { cookieSecure: secure } as AppConfigType,
  );
  return { service, sessions, users, clock };
}

describe('sessionDurationMs', () => {
  it('invitado 365 días, registrado 30', () => {
    expect(sessionDurationMs('guest')).toBe(365 * DAY);
    expect(sessionDurationMs('registered')).toBe(30 * DAY);
  });
});

describe('sessionExpiry', () => {
  it('invitado: siempre 365 días desde el uso, sin tope', () => {
    const createdAt = new Date(NOW.getTime() - 1000 * DAY);
    expect(sessionExpiry('guest', createdAt, NOW)).toEqual(
      new Date(NOW.getTime() + 365 * DAY),
    );
  });

  it('registrado: 30 días desde el uso, sin pasar de 180 desde su creación', () => {
    expect(sessionExpiry('registered', NOW, NOW)).toEqual(
      new Date(NOW.getTime() + 30 * DAY),
    );
    const createdAt = new Date(NOW.getTime() - 170 * DAY);
    expect(sessionExpiry('registered', createdAt, NOW)).toEqual(
      new Date(createdAt.getTime() + 180 * DAY),
    );
  });
});

describe('SessionsService', () => {
  describe('create', () => {
    it('guarda el hash del token, pone la cookie con el token y marca last_seen_at', async () => {
      const { service, sessions, users } = setup(null, true);
      const res = fakeResponse();

      const session = await service.create(
        'u-1',
        'guest',
        res as unknown as Response,
        'Mozilla',
      );

      expect(session).toEqual({
        id: 's-new',
        userId: 'u-1',
        expiresAt: new Date(NOW.getTime() + 365 * DAY),
      });
      const [name, token, options] = res.cookie.mock.calls[0] as [
        string,
        string,
        Record<string, unknown>,
      ];
      expect(name).toBe('fluento_session');
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(options).toEqual({
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: true,
        maxAge: 365 * DAY,
      });
      expect(sessions.create).toHaveBeenCalledWith({
        userId: 'u-1',
        tokenHash: sha256Hex(token),
        createdAt: NOW,
        expiresAt: new Date(NOW.getTime() + 365 * DAY),
        lastUsedAt: NOW,
        userAgent: 'Mozilla',
      });
      expect(JSON.stringify(sessions.create.mock.calls)).not.toContain(token);
      expect(users.update).toHaveBeenCalledWith(
        { id: 'u-1' },
        { lastSeenAt: NOW },
      );
    });

    it('un registrado dura 30 días y sin User-Agent guarda null', async () => {
      const { service, sessions } = setup();
      const res = fakeResponse();

      await service.create('u-1', 'registered', res as unknown as Response);

      expect(sessions.create).toHaveBeenCalledWith(
        expect.objectContaining({
          expiresAt: new Date(NOW.getTime() + 30 * DAY),
          userAgent: null,
        }),
      );
    });
  });

  describe('resolve', () => {
    const user = { id: 'u-1', kind: 'guest' } as User;
    const stored = (
      lastUsedAt: Date,
      expiresAt: Date,
      kind: User['kind'] = 'guest',
      createdAt = new Date(NOW.getTime() - 5 * DAY),
    ): Session =>
      ({
        id: 's-1',
        userId: 'u-1',
        user: { ...user, kind },
        createdAt,
        tokenHash: sha256Hex('tok'),
        lastUsedAt,
        expiresAt,
      }) as Session;

    it('busca por el hash del token y devuelve la sesión y el usuario', async () => {
      const lastUsed = new Date(NOW.getTime() - 60 * 1000);
      const expires = new Date(NOW.getTime() + DAY);
      const { service, sessions } = setup(stored(lastUsed, expires));
      const res = fakeResponse();

      const resolved = await service.resolve('tok', res as unknown as Response);

      expect(sessions.findOne).toHaveBeenCalledWith({
        where: { tokenHash: sha256Hex('tok') },
        relations: { user: true },
      });
      expect(resolved).toMatchObject({
        session: { id: 's-1', userId: 'u-1', expiresAt: expires },
        user: { id: 'u-1' },
      });
      // Usada hace un minuto: no se renueva.
      expect(sessions.update).not.toHaveBeenCalled();
      expect(res.cookie).not.toHaveBeenCalled();
    });

    it('si pasó un día desde el último uso, corre el vencimiento y la cookie', async () => {
      const lastUsed = new Date(NOW.getTime() - DAY);
      const { service, sessions, users } = setup(
        stored(lastUsed, new Date(NOW.getTime() + 10 * DAY)),
      );
      const res = fakeResponse();

      const resolved = await service.resolve('tok', res as unknown as Response);

      const expiresAt = new Date(NOW.getTime() + 365 * DAY);
      expect(resolved?.session.expiresAt).toEqual(expiresAt);
      expect(sessions.update).toHaveBeenCalledWith(
        { id: 's-1' },
        { expiresAt, lastUsedAt: NOW },
      );
      expect(users.update).toHaveBeenCalledWith(
        { id: 'u-1' },
        { lastSeenAt: NOW },
      );
      expect(res.cookie).toHaveBeenCalledWith(
        'fluento_session',
        'tok',
        expect.objectContaining({ maxAge: 365 * DAY }),
      );
    });

    it('registrado: la renovación no pasa de 180 días desde la creación', async () => {
      const createdAt = new Date(NOW.getTime() - 175 * DAY);
      const cap = new Date(createdAt.getTime() + 180 * DAY);
      const { service, sessions } = setup(
        stored(new Date(NOW.getTime() - DAY), cap, 'registered', createdAt),
      );
      const res = fakeResponse();

      const resolved = await service.resolve('tok', res as unknown as Response);

      expect(resolved?.session.expiresAt).toEqual(cap);
      expect(sessions.update).toHaveBeenCalledWith(
        { id: 's-1' },
        { expiresAt: cap, lastUsedAt: NOW },
      );
      expect(res.cookie).toHaveBeenCalledWith(
        'fluento_session',
        'tok',
        expect.objectContaining({ maxAge: 5 * DAY }),
      );
    });

    it('registrado: cumplidos 180 días desde la creación ya no resuelve', async () => {
      const createdAt = new Date(NOW.getTime() - 180 * DAY);
      const { service, sessions } = setup(
        stored(
          new Date(NOW.getTime() - DAY),
          new Date(createdAt.getTime() + 180 * DAY),
          'registered',
          createdAt,
        ),
      );

      await expect(service.resolve('tok')).resolves.toBeNull();
      expect(sessions.delete).toHaveBeenCalledWith({ id: 's-1' });
    });

    it('una sesión vencida se borra y no resuelve', async () => {
      const { service, sessions } = setup(
        stored(new Date(NOW.getTime() - 2 * DAY), NOW),
      );

      await expect(service.resolve('tok')).resolves.toBeNull();
      expect(sessions.delete).toHaveBeenCalledWith({ id: 's-1' });
    });

    it('un token desconocido no resuelve', async () => {
      const { service } = setup(null);

      await expect(service.resolve('otro')).resolves.toBeNull();
    });
  });

  it('destroy borra la sesión y, con res, limpia la cookie', async () => {
    const { service, sessions } = setup();
    const res = fakeResponse();

    await service.destroy('s-1', res as unknown as Response);

    expect(sessions.delete).toHaveBeenCalledWith({ id: 's-1' });
    expect(res.clearCookie).toHaveBeenCalledWith(
      'fluento_session',
      expect.objectContaining({ httpOnly: true, path: '/' }),
    );
  });

  it('destroyAllForUser borra todas o todas menos una', async () => {
    const { service, sessions } = setup();

    await service.destroyAllForUser('u-1');
    expect(sessions.delete).toHaveBeenLastCalledWith({ userId: 'u-1' });

    await service.destroyAllForUser('u-1', 's-keep');
    expect(sessions.delete).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: 'u-1' }),
    );
    const last = sessions.delete.mock.calls.at(-1) as unknown as [
      { id: unknown },
    ];
    expect(last[0].id).toBeDefined();
  });

  it('rotate borra la vieja y crea otra', async () => {
    const { service, sessions } = setup();
    const res = fakeResponse();

    const session = await service.rotate(
      's-old',
      'u-1',
      'registered',
      res as unknown as Response,
    );

    expect(sessions.delete).toHaveBeenCalledWith({ id: 's-old' });
    expect(session.expiresAt).toEqual(new Date(NOW.getTime() + 30 * DAY));
    expect(res.cookie).toHaveBeenCalledTimes(1);
  });

  it('destroyFromRequest borra por el hash de la cookie, si hay', async () => {
    const { service, sessions } = setup();

    await service.destroyFromRequest({
      headers: { cookie: 'fluento_session=tok' },
    } as never);
    expect(sessions.delete).toHaveBeenCalledWith({
      tokenHash: sha256Hex('tok'),
    });

    sessions.delete.mockClear();
    await service.destroyFromRequest({ headers: {} } as never);
    expect(sessions.delete).not.toHaveBeenCalled();
  });
});
