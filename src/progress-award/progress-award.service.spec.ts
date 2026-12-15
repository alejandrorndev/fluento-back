import { jest } from '@jest/globals';
import type { DataSource, EntityManager } from 'typeorm';
import type { AchievementsService } from '../achievements/achievements.service.js';
import type { AchievementDto } from '../achievements/dto/achievement.dto.js';
import { FakeClock } from '../common/clock/testing/fake-clock.js';
import { GamificationService } from '../gamification/gamification.service.js';
import { UserStats } from '../gamification/user-stats.entity.js';
import type { User } from '../users/user.entity.js';
import { ProgressAwardService } from './progress-award.service.js';

// 03:00 UTC del 11 es aún el 10 en Bogotá (UTC-5).
const NOW = new Date('2026-12-11T03:00:00Z');
const user = { id: 'u1', timezone: 'America/Bogota' } as User;
const ACHIEVEMENT: AchievementDto = {
  code: 'first-session',
  name: 'Primer paso',
  description: 'Completa tu primera sesión de estudio.',
  icon: '👣',
};

function setup(initial: Partial<UserStats>) {
  const row = Object.assign(new UserStats(), {
    userId: user.id,
    totalPoints: 0,
    gameLevel: 1,
    currentStreak: 0,
    longestStreak: 0,
    lastStudyOn: null,
    bestSurvivalScore: 0,
    ...initial,
  });
  const findOne = jest.fn(() => Promise.resolve(row));
  const findOneBy = jest.fn(() => Promise.resolve(row));
  const save = jest.fn((entity: UserStats) => Promise.resolve(entity));
  const manager = { findOne, findOneBy, save } as unknown as EntityManager;
  const evaluate = jest.fn<AchievementsService['evaluate']>(() =>
    Promise.resolve([ACHIEVEMENT]),
  );
  const clock = new FakeClock(NOW);
  const gamification = new GamificationService({} as DataSource, clock);
  const service = new ProgressAwardService(
    gamification,
    { evaluate } as unknown as AchievementsService,
    clock,
  );
  return { service, manager, row, findOne, save, evaluate };
}

describe('ProgressAwardService.award', () => {
  it('primera actividad del día (zona del usuario): bono, racha, puntos y logros', async () => {
    const { service, manager, row, findOne, evaluate } = setup({
      totalPoints: 50,
      currentStreak: 2,
      longestStreak: 2,
      lastStudyOn: '2026-12-09',
    });
    const progress = await service.award(manager, user, 10);
    expect(progress).toEqual({
      pointsAwarded: 10,
      dailyBonus: 30,
      totalPoints: 90,
      gameLevel: 1,
      currentStreak: 3,
      streakExtended: true,
      newAchievements: [ACHIEVEMENT],
    });
    expect(row).toMatchObject({
      totalPoints: 90,
      currentStreak: 3,
      longestStreak: 3,
      lastStudyOn: '2026-12-10',
    });
    expect(findOne).toHaveBeenCalledWith(UserStats, {
      where: { userId: user.id },
      lock: { mode: 'pessimistic_write' },
    });
    expect(evaluate).toHaveBeenCalledWith(manager, user.id);
  });

  it('segunda actividad del mismo día: sin bono ni racha', async () => {
    const { service, manager } = setup({
      totalPoints: 90,
      currentStreak: 3,
      longestStreak: 3,
      lastStudyOn: '2026-12-10',
    });
    const progress = await service.award(manager, user, 15);
    expect(progress).toMatchObject({
      pointsAwarded: 15,
      dailyBonus: 0,
      totalPoints: 105,
      gameLevel: 2,
      currentStreak: 3,
      streakExtended: false,
    });
  });

  it('activity false: no toca racha ni bono y no guarda si no hay puntos', async () => {
    const { service, manager, row, save, evaluate } = setup({
      totalPoints: 40,
      currentStreak: 5,
      longestStreak: 5,
      lastStudyOn: '2026-12-09',
    });
    const progress = await service.award(manager, user, 0, {
      activity: false,
    });
    expect(progress).toMatchObject({
      pointsAwarded: 0,
      dailyBonus: 0,
      totalPoints: 40,
      currentStreak: 5,
      streakExtended: false,
    });
    expect(row.lastStudyOn).toBe('2026-12-09');
    expect(save).not.toHaveBeenCalled();
    expect(evaluate).toHaveBeenCalled();
  });
});

describe('ProgressAwardService.current', () => {
  it('estado actual sin otorgar nada ni evaluar logros', async () => {
    const { service, manager, save, evaluate } = setup({
      totalPoints: 420,
      gameLevel: 3,
      currentStreak: 4,
      lastStudyOn: '2026-12-07',
    });
    await expect(service.current(manager, user)).resolves.toEqual({
      pointsAwarded: 0,
      dailyBonus: 0,
      totalPoints: 420,
      gameLevel: 3,
      currentStreak: 0,
      streakExtended: false,
      newAchievements: [],
    });
    expect(save).not.toHaveBeenCalled();
    expect(evaluate).not.toHaveBeenCalled();
  });
});
