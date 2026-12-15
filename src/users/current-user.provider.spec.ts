import {
  CurrentUserProvider,
  UNAUTHENTICATED_MESSAGE,
} from './current-user.provider.js';
import type { AuthenticatedRequest } from './authenticated-request.js';
import type { User } from './user.entity.js';

describe('CurrentUserProvider', () => {
  const provider = new CurrentUserProvider();

  it('devuelve el usuario que el guard dejó en req.user', async () => {
    const user = { id: 'u-1', name: 'Estudiante' } as User;

    await expect(
      provider.getCurrentUser({ user } as AuthenticatedRequest),
    ).resolves.toBe(user);
  });

  it('sin req.user responde 401 UNAUTHENTICATED', async () => {
    await expect(
      provider.getCurrentUser({} as AuthenticatedRequest),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'UNAUTHENTICATED',
      message: UNAUTHENTICATED_MESSAGE,
    });
  });
});
