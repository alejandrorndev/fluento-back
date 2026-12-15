import { jest } from '@jest/globals';
import type { Repository } from 'typeorm';
import { FakeClock } from '../common/clock/testing/fake-clock.js';
import type { User } from './user.entity.js';
import { UsersService } from './users.service.js';

const NOW = new Date('2026-12-10T15:00:00Z');

function createService() {
  const update = jest.fn(() => Promise.resolve({}));
  const users = { update } as unknown as Repository<User>;
  return { service: new UsersService(users, new FakeClock(NOW)), update };
}

describe('UsersService.chooseLevel', () => {
  const user = {
    id: 'u-1',
    name: 'Estudiante',
    cefrLevel: 'B1',
    levelChosenAt: null,
    kind: 'guest',
    email: null,
    recoveryCodeHash: 'hash',
  } as User;

  it('guarda el nivel con la hora del reloj y lo devuelve como elegido', async () => {
    const { service, update } = createService();

    await expect(service.chooseLevel(user, 'A1')).resolves.toEqual({
      name: 'Estudiante',
      cefrLevel: 'A1',
      levelChosen: true,
      kind: 'guest',
      email: null,
      hasRecoveryCode: true,
    });
    expect(update).toHaveBeenCalledWith(
      { id: 'u-1' },
      { cefrLevel: 'A1', levelChosenAt: NOW },
    );
  });

  it('no modifica el usuario recibido', async () => {
    const { service } = createService();

    await service.chooseLevel(user, 'B2');

    expect(user).toMatchObject({ cefrLevel: 'B1', levelChosenAt: null });
  });
});

describe('UsersService.updateProfile', () => {
  const user = {
    id: 'u-1',
    name: 'Estudiante',
    cefrLevel: 'B1',
    levelChosenAt: null,
    kind: 'registered',
    email: 'ana@example.com',
    recoveryCodeHash: null,
  } as User;

  it('solo el nombre: no toca el nivel ni lo marca como elegido', async () => {
    const { service, update } = createService();

    await expect(service.updateProfile(user, { name: 'Ana' })).resolves.toEqual(
      {
        name: 'Ana',
        cefrLevel: 'B1',
        levelChosen: false,
        kind: 'registered',
        email: 'ana@example.com',
        hasRecoveryCode: false,
      },
    );
    expect(update).toHaveBeenCalledWith({ id: 'u-1' }, { name: 'Ana' });
  });

  it('nombre y nivel en un solo update, con la hora del reloj', async () => {
    const { service, update } = createService();

    await expect(
      service.updateProfile(user, { name: 'Ana', cefrLevel: 'A2' }),
    ).resolves.toMatchObject({
      name: 'Ana',
      cefrLevel: 'A2',
      levelChosen: true,
    });
    expect(update).toHaveBeenCalledWith(
      { id: 'u-1' },
      { name: 'Ana', cefrLevel: 'A2', levelChosenAt: NOW },
    );
  });

  it('solo el nivel: igual que chooseLevel', async () => {
    const { service, update } = createService();

    await service.updateProfile(user, { cefrLevel: 'A1' });

    expect(update).toHaveBeenCalledWith(
      { id: 'u-1' },
      { cefrLevel: 'A1', levelChosenAt: NOW },
    );
  });

  it('sin cambios no escribe', async () => {
    const { service, update } = createService();

    await service.updateProfile(user, {});

    expect(update).not.toHaveBeenCalled();
  });
});
