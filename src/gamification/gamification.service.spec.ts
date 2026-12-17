import { jest } from '@jest/globals';
import type { DataSource, EntityManager } from 'typeorm';
import { FakeClock } from '../common/clock/testing/fake-clock.js';
import { GamificationService } from './gamification.service.js';
import { UserStats } from './user-stats.entity.js';

function setup(initial: Partial<UserStats>) {
  const row = Object.assign(new UserStats(), {
    userId: 'u1',
    totalPoints: 0,
    gameLevel: 1,
    currentStreak: 0,
    longestStreak: 0,
    lastStudyOn: null,
    bestSurvivalScore: 0,
    dailyBonusOn: null,
    ...initial,
  });
  const findOne = jest.fn(() => Promise.resolve(row));
  const save = jest.fn((entity: UserStats) => Promise.resolve(entity));
  const manager = { findOne, save } as unknown as EntityManager;
  const service = new GamificationService({} as DataSource, new FakeClock());
  return { service, manager, row, findOne, save };
}

describe('GamificationService.awardDailyBonus', () => {
  it('lo da una vez: bloquea la fila, suma los puntos, recalcula el nivel y marca el día', async () => {
    const { service, manager, row, findOne } = setup({
      totalPoints: 80,
      dailyBonusOn: '2026-12-09',
    });

    await expect(
      service.awardDailyBonus(manager, 'u1', '2026-12-10', 30),
    ).resolves.toMatchObject({
      awarded: true,
      state: { totalPoints: 110, gameLevel: 2 },
    });
    expect(row).toMatchObject({
      totalPoints: 110,
      gameLevel: 2,
      dailyBonusOn: '2026-12-10',
    });
    expect(findOne).toHaveBeenCalledWith(UserStats, {
      where: { userId: 'u1' },
      lock: { mode: 'pessimistic_write' },
    });
  });

  it('el mismo día no lo vuelve a dar', async () => {
    const { service, manager, row, save } = setup({
      totalPoints: 110,
      gameLevel: 2,
      dailyBonusOn: '2026-12-10',
    });

    await expect(
      service.awardDailyBonus(manager, 'u1', '2026-12-10', 30),
    ).resolves.toMatchObject({
      awarded: false,
      state: { totalPoints: 110 },
    });
    expect(row.totalPoints).toBe(110);
    expect(save).not.toHaveBeenCalled();
  });

  it('dos llamadas seguidas el mismo día suman una sola vez', async () => {
    const { service, manager, row } = setup({ totalPoints: 0 });

    await service.awardDailyBonus(manager, 'u1', '2026-12-10', 30);
    await service.awardDailyBonus(manager, 'u1', '2026-12-10', 30);

    expect(row.totalPoints).toBe(30);
  });

  it('al día siguiente se puede volver a dar', async () => {
    const { service, manager, row } = setup({
      totalPoints: 30,
      dailyBonusOn: '2026-12-10',
    });

    await expect(
      service.awardDailyBonus(manager, 'u1', '2026-12-11', 30),
    ).resolves.toMatchObject({ awarded: true });
    expect(row).toMatchObject({ totalPoints: 60, dailyBonusOn: '2026-12-11' });
  });
});
