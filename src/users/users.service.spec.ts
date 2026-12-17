import { jest } from '@jest/globals';
import type { DataSource, EntityManager, Repository } from 'typeorm';
import { FakeClock } from '../common/clock/testing/fake-clock.js';
import type { ReturningWord } from './level-change.rules.js';
import { User } from './user.entity.js';
import { UsersService } from './users.service.js';

/** 2026-12-10 10:00 en Bogotá. */
const NOW = new Date('2026-12-10T15:00:00Z');

function createService(returning: ReturningWord[] = []) {
  const update = jest.fn(() => Promise.resolve({}));
  const users = { update } as unknown as Repository<User>;
  const managerUpdate = jest.fn(() => Promise.resolve({}));
  const query = jest.fn((sql: string) =>
    Promise.resolve(sql.trimStart().startsWith('SELECT') ? returning : []),
  );
  const manager = { update: managerUpdate, query } as unknown as EntityManager;
  const transaction = jest.fn(
    (work: (manager: EntityManager) => Promise<unknown>) => work(manager),
  );
  const dataSource = { transaction } as unknown as DataSource;
  return {
    service: new UsersService(dataSource, users, new FakeClock(NOW)),
    update,
    managerUpdate,
    query,
    transaction,
  };
}

const baseUser = {
  id: 'u-1',
  name: 'Estudiante',
  timezone: 'America/Bogota',
  cefrLevel: 'A1',
  levelSource: 'default',
  levelChosenAt: null,
  kind: 'guest',
  email: null,
  recoveryCodeHash: 'hash',
} as User;

describe('UsersService.setLevel', () => {
  it('guarda nivel, origen y hora en una transacción y devuelve el usuario cambiado', async () => {
    const { service, managerUpdate, transaction } = createService();

    await expect(
      service.setLevel(baseUser, 'A1', 'placement'),
    ).resolves.toEqual({
      ...baseUser,
      cefrLevel: 'A1',
      levelSource: 'placement',
      levelChosenAt: NOW,
    });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(managerUpdate).toHaveBeenCalledWith(
      User,
      { id: 'u-1' },
      { cefrLevel: 'A1', levelSource: 'placement', levelChosenAt: NOW },
    );
  });

  it('con un EntityManager trabaja en esa transacción y no abre otra', async () => {
    const { service, transaction } = createService();
    const outerUpdate = jest.fn(() => Promise.resolve({}));
    const outerQuery = jest.fn(() => Promise.resolve([]));
    const outer = {
      update: outerUpdate,
      query: outerQuery,
    } as unknown as EntityManager;

    await expect(
      service.setLevel(baseUser, 'A2', 'placement', outer),
    ).resolves.toMatchObject({ cefrLevel: 'A2', levelSource: 'placement' });
    expect(transaction).not.toHaveBeenCalled();
    expect(outerUpdate).toHaveBeenCalledWith(
      User,
      { id: 'u-1' },
      {
        cefrLevel: 'A2',
        levelSource: 'placement',
        levelChosenAt: NOW,
        levelUpDismissedAt: null,
      },
    );
    expect(outerQuery).toHaveBeenCalledTimes(1);
  });

  it('al cambiar de nivel reinicia el "Ahora no" (levelUpDismissedAt = null)', async () => {
    const { service, managerUpdate } = createService();
    const dismissed = {
      ...baseUser,
      levelUpDismissedAt: new Date('2026-12-01T00:00:00Z'),
    } as User;

    await expect(
      service.setLevel(dismissed, 'A2', 'manual'),
    ).resolves.toMatchObject({ cefrLevel: 'A2', levelUpDismissedAt: null });
    expect(managerUpdate).toHaveBeenCalledWith(
      User,
      { id: 'u-1' },
      expect.objectContaining({ levelUpDismissedAt: null }),
    );
  });

  it('con el mismo nivel conserva el "Ahora no"', async () => {
    const { service, managerUpdate } = createService();
    const dismissedAt = new Date('2026-12-01T00:00:00Z');
    const dismissed = { ...baseUser, levelUpDismissedAt: dismissedAt } as User;

    await expect(
      service.setLevel(dismissed, 'A1', 'manual'),
    ).resolves.toMatchObject({
      cefrLevel: 'A1',
      levelUpDismissedAt: dismissedAt,
    });
    expect(managerUpdate).toHaveBeenCalledWith(
      User,
      { id: 'u-1' },
      { cefrLevel: 'A1', levelSource: 'manual', levelChosenAt: NOW },
    );
  });

  it('no modifica el usuario recibido', async () => {
    const { service } = createService();

    await service.setLevel(baseUser, 'B2', 'manual');

    expect(baseUser).toMatchObject({ cefrLevel: 'A1', levelChosenAt: null });
  });

  it('al bajar o quedarse igual no toca user_words', async () => {
    const { service, query } = createService();

    await service.setLevel({ ...baseUser, cefrLevel: 'B2' }, 'A2', 'manual');
    await service.setLevel(baseUser, 'A1', 'manual');

    expect(query).not.toHaveBeenCalled();
  });

  it('al subir busca las palabras vencidas de los niveles que salen de la pausa, con el "hoy" del usuario', async () => {
    const { service, query } = createService();

    await service.setLevel(baseUser, 'B1', 'manual');

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain("w.source <> 'user'");
    expect(params).toEqual(['u-1', ['B1', 'B2'], '2026-12-10']);
  });

  it('al subir reprograma las vencidas escalonadas y baja una caja a las muy atrasadas', async () => {
    const returning = [
      { id: 'w-1', box: 3, nextReviewOn: '2026-11-20' },
      { id: 'w-2', box: 2, nextReviewOn: '2026-12-09' },
    ];
    const { service, query } = createService(returning);

    await service.setLevel(baseUser, 'A2', 'manual');

    expect(query).toHaveBeenCalledTimes(2);
    const [sql, params] = query.mock.calls[1] as unknown as [string, unknown[]];
    expect(sql).toContain('UPDATE user_words');
    expect(params).toEqual([
      ['w-1', 'w-2'],
      [2, 2],
      ['2026-12-10', '2026-12-10'],
    ]);
  });
});

describe('UsersService.updateProfile', () => {
  const user = {
    ...baseUser,
    kind: 'registered',
    email: 'ana@example.com',
    recoveryCodeHash: null,
  } as User;

  it('solo el nombre: no toca el nivel ni lo marca como elegido', async () => {
    const { service, update, transaction } = createService();

    await expect(service.updateProfile(user, { name: 'Ana' })).resolves.toEqual(
      {
        name: 'Ana',
        cefrLevel: 'A1',
        levelChosen: false,
        levelSource: 'default',
        levelChosenAt: null,
        kind: 'registered',
        email: 'ana@example.com',
        hasRecoveryCode: false,
      },
    );
    expect(update).toHaveBeenCalledWith({ id: 'u-1' }, { name: 'Ana' });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('nombre y nivel en una transacción: el nivel queda manual con la hora del reloj', async () => {
    const { service, managerUpdate, update } = createService();

    await expect(
      service.updateProfile(user, { name: 'Ana', cefrLevel: 'A2' }),
    ).resolves.toMatchObject({
      name: 'Ana',
      cefrLevel: 'A2',
      levelChosen: true,
      levelSource: 'manual',
      levelChosenAt: NOW.toISOString(),
    });
    expect(managerUpdate).toHaveBeenCalledWith(
      User,
      { id: 'u-1' },
      { name: 'Ana' },
    );
    expect(managerUpdate).toHaveBeenCalledWith(
      User,
      { id: 'u-1' },
      {
        cefrLevel: 'A2',
        levelSource: 'manual',
        levelChosenAt: NOW,
        levelUpDismissedAt: null,
      },
    );
    expect(update).not.toHaveBeenCalled();
  });

  it('solo el nivel: igual que setLevel con origen manual', async () => {
    const { service, managerUpdate } = createService();

    await service.updateProfile(user, { cefrLevel: 'A1' });

    expect(managerUpdate).toHaveBeenCalledTimes(1);
    expect(managerUpdate).toHaveBeenCalledWith(
      User,
      { id: 'u-1' },
      { cefrLevel: 'A1', levelSource: 'manual', levelChosenAt: NOW },
    );
  });

  it('sin cambios no escribe', async () => {
    const { service, update, transaction } = createService();

    await service.updateProfile(user, {});

    expect(update).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe('UsersService.dismissLevelUp', () => {
  it('guarda la hora del reloj', async () => {
    const { service, update } = createService();

    await service.dismissLevelUp(baseUser);

    expect(update).toHaveBeenCalledWith(
      { id: 'u-1' },
      { levelUpDismissedAt: NOW },
    );
  });
});
