import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  PasswordResetConfirmDto,
  PasswordResetRequestDto,
} from './password-reset.dto.js';

const errorsFor = async <T extends object>(
  type: new () => T,
  body: object,
): Promise<string[]> =>
  (await validate(plainToInstance(type, body))).map((e) => e.property);

describe('PasswordResetRequestDto', () => {
  it('normaliza el correo', async () => {
    const dto = plainToInstance(PasswordResetRequestDto, {
      email: ' Ana@Example.COM ',
    });
    expect(dto.email).toBe('ana@example.com');
    await expect(validate(dto)).resolves.toEqual([]);
  });

  it.each([['no-es-correo'], [''], [null], [`${'a'.repeat(250)}@b.co`]])(
    'rechaza el correo %p',
    async (email) => {
      await expect(
        errorsFor(PasswordResetRequestDto, { email }),
      ).resolves.toEqual(['email']);
    },
  );
});

describe('PasswordResetConfirmDto', () => {
  it('acepta un token y una contraseña de 8 a 128', async () => {
    await expect(
      errorsFor(PasswordResetConfirmDto, {
        token: 'x'.repeat(43),
        newPassword: '12345678',
      }),
    ).resolves.toEqual([]);
  });

  it('exige la misma fuerza que el registro', async () => {
    for (const newPassword of ['1234567', 'x'.repeat(129), 12345678]) {
      await expect(
        errorsFor(PasswordResetConfirmDto, { token: 't', newPassword }),
      ).resolves.toEqual(['newPassword']);
    }
  });

  it.each([[''], ['x'.repeat(129)], [undefined], [42]])(
    'rechaza el token %p',
    async (token) => {
      await expect(
        errorsFor(PasswordResetConfirmDto, {
          token,
          newPassword: '12345678',
        }),
      ).resolves.toEqual(['token']);
    },
  );
});
