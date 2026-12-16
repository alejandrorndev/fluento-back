import { jest } from '@jest/globals';
import type { Response } from 'express';
import { PasswordResetController } from './password-reset.controller.js';
import type { PasswordResetService } from './password-reset.service.js';
import type { RateLimitPolicy } from './rate-limit.guard.js';

function setup() {
  const passwordReset = {
    request: jest.fn(() => Promise.resolve()),
    confirm: jest.fn(() => Promise.resolve()),
  };
  const rateLimits = { hit: jest.fn() };
  const controller = new PasswordResetController(
    passwordReset as unknown as PasswordResetService,
    rateLimits as unknown as RateLimitPolicy,
  );
  return { controller, passwordReset, rateLimits };
}

describe('PasswordResetController', () => {
  const res = {} as Response;

  it('request cuenta el intento por correo antes de pedir el enlace', async () => {
    const { controller, passwordReset, rateLimits } = setup();

    await controller.request({ email: 'ana@example.com' }, res);

    expect(rateLimits.hit).toHaveBeenCalledWith(
      'passwordResetEmail',
      'email:ana@example.com',
      res,
    );
    expect(passwordReset.request).toHaveBeenCalledWith('ana@example.com');
  });

  it('request no pide el enlace si el límite por correo se agotó', async () => {
    const { controller, passwordReset, rateLimits } = setup();
    rateLimits.hit.mockImplementation(() => {
      throw new Error('429');
    });

    await expect(
      controller.request({ email: 'ana@example.com' }, res),
    ).rejects.toThrow('429');
    expect(passwordReset.request).not.toHaveBeenCalled();
  });

  it('confirm pasa el token y la contraseña nueva', async () => {
    const { controller, passwordReset } = setup();

    await controller.confirm({ token: 't', newPassword: 'clave-nueva-1' });

    expect(passwordReset.confirm).toHaveBeenCalledWith('t', 'clave-nueva-1');
  });
});
