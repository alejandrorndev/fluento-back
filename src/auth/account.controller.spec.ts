import { jest } from '@jest/globals';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import type { Request, Response } from 'express';
import type { User } from '../users/user.entity.js';
import {
  AccountController,
  MeAccountController,
} from './account.controller.js';
import type { AccountService } from './account.service.js';
import { RATE_LIMIT_KEY } from './rate-limit.decorator.js';
import { RateLimitGuard, type RateLimitPolicy } from './rate-limit.guard.js';

const handlerOf = (
  type: typeof AccountController | typeof MeAccountController,
  name: string,
) => (type.prototype as unknown as Record<string, () => unknown>)[name];

const rateLimitOf = (
  type: typeof AccountController | typeof MeAccountController,
  name: string,
): unknown => Reflect.getMetadata(RATE_LIMIT_KEY, handlerOf(type, name));

const guardsOf = (
  type: typeof AccountController | typeof MeAccountController,
  name: string,
): unknown => Reflect.getMetadata(GUARDS_METADATA, handlerOf(type, name));

describe('límites de intentos de la cuenta', () => {
  it('login: por IP', () => {
    expect(rateLimitOf(AccountController, 'login')).toEqual({
      name: 'login',
      by: 'ip',
    });
    expect(guardsOf(AccountController, 'login')).toEqual([RateLimitGuard]);
  });

  it('register: por usuario con el guard (M2)', () => {
    expect(rateLimitOf(AccountController, 'register')).toEqual({
      name: 'register',
      by: 'user',
    });
    expect(guardsOf(AccountController, 'register')).toEqual([RateLimitGuard]);
  });

  it.each(['changeEmail', 'changePassword', 'deleteAccount'])(
    '%s verifica la contraseña: passwordCheck por usuario (M3)',
    (name) => {
      expect(rateLimitOf(MeAccountController, name)).toEqual({
        name: 'passwordCheck',
        by: 'user',
      });
      expect(guardsOf(MeAccountController, name)).toEqual([RateLimitGuard]);
    },
  );

  it('register también cuenta por IP antes de llamar al servicio (M2)', async () => {
    const calls: string[] = [];
    const hit = jest.fn(() => {
      calls.push('hit');
    });
    const register = jest.fn(() => {
      calls.push('register');
      return Promise.resolve({ user: {}, newAchievements: [] });
    });
    const controller = new AccountController(
      { register } as unknown as AccountService,
      { hit } as unknown as RateLimitPolicy,
    );
    const res = {} as Response;
    const body = { email: 'ana@example.com', password: 'una-clave-larga' };

    await controller.register(
      { id: 'u-1' } as User,
      body,
      { ip: '203.0.113.7' } as Request,
      res,
      'UA',
    );

    expect(hit).toHaveBeenCalledWith(
      'register',
      expect.stringMatching(/^ip:.*203\.0\.113\.7/),
      res,
    );
    expect(calls).toEqual(['hit', 'register']);
  });

  it('si la IP agotó el límite, no llama al servicio', () => {
    const register = jest.fn();
    const controller = new AccountController(
      { register } as unknown as AccountService,
      {
        hit: () => {
          throw new Error('429');
        },
      } as unknown as RateLimitPolicy,
    );

    expect(() =>
      controller.register(
        { id: 'u-1' } as User,
        { email: 'a@b.co', password: '12345678' },
        { ip: '203.0.113.7' } as Request,
        {} as Response,
      ),
    ).toThrow('429');
    expect(register).not.toHaveBeenCalled();
  });
});
