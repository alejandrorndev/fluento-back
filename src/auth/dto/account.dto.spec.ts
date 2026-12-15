import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  ChangePasswordDto,
  DeleteMeDto,
  LoginDto,
  normalizeEmail,
  RegisterDto,
} from './account.dto.js';

const errorsFor = async <T extends object>(
  type: new () => T,
  body: object,
): Promise<string[]> =>
  (await validate(plainToInstance(type, body))).map((e) => e.property);

describe('normalizeEmail', () => {
  it('recorta y pasa a minúsculas', () => {
    expect(normalizeEmail('  Ana@Example.COM ')).toBe('ana@example.com');
  });
});

describe('RegisterDto', () => {
  it('acepta un correo válido y una contraseña de 8 a 128', async () => {
    await expect(
      errorsFor(RegisterDto, {
        email: 'ana@example.com',
        password: '12345678',
      }),
    ).resolves.toEqual([]);
    await expect(
      errorsFor(RegisterDto, {
        email: 'ana@example.com',
        password: 'x'.repeat(128),
      }),
    ).resolves.toEqual([]);
  });

  it('normaliza el correo', () => {
    const dto = plainToInstance(RegisterDto, {
      email: ' Ana@Example.com ',
      password: '12345678',
    });
    expect(dto.email).toBe('ana@example.com');
  });

  it.each([['no-es-correo'], [''], [null], [`${'a'.repeat(250)}@b.co`]])(
    'rechaza el correo %p',
    async (email) => {
      await expect(
        errorsFor(RegisterDto, { email, password: '12345678' }),
      ).resolves.toEqual(['email']);
    },
  );

  it.each([['1234567'], ['x'.repeat(129)], [12345678]])(
    'rechaza la contraseña %p',
    async (password) => {
      await expect(
        errorsFor(RegisterDto, { email: 'ana@example.com', password }),
      ).resolves.toEqual(['password']);
    },
  );
});

describe('LoginDto', () => {
  it('no exige formato de correo ni largo mínimo de contraseña', async () => {
    await expect(
      errorsFor(LoginDto, { email: 'ana', password: 'x' }),
    ).resolves.toEqual([]);
  });

  it('exige ambos campos', async () => {
    await expect(errorsFor(LoginDto, {})).resolves.toEqual([
      'email',
      'password',
    ]);
  });
});

describe('ChangePasswordDto', () => {
  it('la nueva debe tener de 8 a 128 caracteres', async () => {
    await expect(
      errorsFor(ChangePasswordDto, {
        currentPassword: 'x',
        newPassword: 'corta',
      }),
    ).resolves.toEqual(['newPassword']);
  });
});

describe('DeleteMeDto', () => {
  it('acepta vacío, password o confirm BORRAR', async () => {
    await expect(errorsFor(DeleteMeDto, {})).resolves.toEqual([]);
    await expect(errorsFor(DeleteMeDto, { password: 'x' })).resolves.toEqual(
      [],
    );
    await expect(
      errorsFor(DeleteMeDto, { confirm: 'BORRAR' }),
    ).resolves.toEqual([]);
  });

  it.each([['borrar'], ['SI'], ['']])('rechaza confirm %p', async (confirm) => {
    await expect(errorsFor(DeleteMeDto, { confirm })).resolves.toEqual([
      'confirm',
    ]);
  });
});
