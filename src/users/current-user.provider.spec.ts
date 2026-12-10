import { jest } from '@jest/globals';
import type { Repository } from 'typeorm';
import type { AppConfigType } from '../common/config/app.config.js';
import {
  CurrentUserProvider,
  DEFAULT_USER_MISSING_MESSAGE,
} from './current-user.provider.js';
import type { User } from './user.entity.js';

const DEFAULT_USER_ID = '029e5e6d-fc62-48d2-bacb-3856daf09a14';

function createProvider(found: User | null) {
  const findOneBy = jest.fn(() => Promise.resolve(found));
  const users = { findOneBy } as unknown as Repository<User>;
  const config = { defaultUserId: DEFAULT_USER_ID } as AppConfigType;
  return { provider: new CurrentUserProvider(users, config), findOneBy };
}

describe('CurrentUserProvider', () => {
  it('devuelve el usuario de DEFAULT_USER_ID', async () => {
    const user = { id: DEFAULT_USER_ID, name: 'Estudiante' } as User;
    const { provider, findOneBy } = createProvider(user);

    await expect(provider.getCurrentUser()).resolves.toBe(user);
    expect(findOneBy).toHaveBeenCalledWith({ id: DEFAULT_USER_ID });
  });

  it('si el usuario no existe, responde 500 indicando correr el seed', async () => {
    const { provider } = createProvider(null);

    await expect(provider.getCurrentUser()).rejects.toMatchObject({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: DEFAULT_USER_MISSING_MESSAGE,
    });
    expect(DEFAULT_USER_MISSING_MESSAGE).toContain('pnpm seed');
  });
});
