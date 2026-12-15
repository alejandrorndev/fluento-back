import {
  addPoints,
  recordActivity,
  type StatsState,
  toStatsView,
} from './stats.rules.js';

const today = '2026-12-10';
const fresh: StatsState = {
  totalPoints: 0,
  gameLevel: 1,
  currentStreak: 0,
  longestStreak: 0,
  lastStudyOn: null,
};

describe('addPoints', () => {
  it('suma al total y recalcula el nivel', () => {
    expect(addPoints({ ...fresh, totalPoints: 95 }, 10)).toMatchObject({
      totalPoints: 105,
      gameLevel: 2,
    });
  });

  it('nunca resta', () => {
    expect(addPoints({ ...fresh, totalPoints: 50 }, -10)).toMatchObject({
      totalPoints: 50,
    });
  });
});

describe('recordActivity', () => {
  it('primera actividad del día: puntos, bono, racha y nivel', () => {
    const { state, outcome } = recordActivity(
      { ...fresh, totalPoints: 60 },
      10,
      today,
    );
    expect(outcome).toEqual({
      pointsAwarded: 10,
      dailyBonus: 30,
      streakExtended: true,
    });
    expect(state).toEqual({
      totalPoints: 100,
      gameLevel: 2,
      currentStreak: 1,
      longestStreak: 1,
      lastStudyOn: today,
    });
  });

  it('cuenta aunque la respuesta valga 0 puntos (un fallo)', () => {
    const { state, outcome } = recordActivity(fresh, 0, today);
    expect(outcome).toEqual({
      pointsAwarded: 0,
      dailyBonus: 30,
      streakExtended: true,
    });
    expect(state).toMatchObject({ totalPoints: 30, currentStreak: 1 });
  });

  it('idempotente el mismo día: solo suma los puntos', () => {
    const before: StatsState = {
      totalPoints: 450,
      gameLevel: 3,
      currentStreak: 4,
      longestStreak: 9,
      lastStudyOn: today,
    };
    const first = recordActivity(before, 15, today);
    expect(first.outcome).toEqual({
      pointsAwarded: 15,
      dailyBonus: 0,
      streakExtended: false,
    });
    expect(first.state).toEqual({ ...before, totalPoints: 465 });
    const second = recordActivity(first.state, 0, today);
    expect(second.state).toEqual(first.state);
    expect(second.outcome.streakExtended).toBe(false);
  });

  it('estudió ayer: la racha sube y puede batir el récord', () => {
    const { state, outcome } = recordActivity(
      {
        totalPoints: 380,
        gameLevel: 2,
        currentStreak: 3,
        longestStreak: 3,
        lastStudyOn: '2026-12-09',
      },
      0,
      today,
    );
    expect(outcome.streakExtended).toBe(true);
    expect(state).toEqual({
      totalPoints: 410,
      gameLevel: 3,
      currentStreak: 4,
      longestStreak: 4,
      lastStudyOn: today,
    });
  });

  it('tras días sin estudiar la racha vuelve a 1 y conserva el récord', () => {
    const { state } = recordActivity(
      {
        totalPoints: 10,
        gameLevel: 1,
        currentStreak: 5,
        longestStreak: 7,
        lastStudyOn: '2026-12-07',
      },
      10,
      today,
    );
    expect(state).toMatchObject({
      currentStreak: 1,
      longestStreak: 7,
      lastStudyOn: today,
    });
  });

  it('activity false: solo suma puntos, sin bono ni racha', () => {
    const { state, outcome } = recordActivity(fresh, 20, today, false);
    expect(outcome).toEqual({
      pointsAwarded: 20,
      dailyBonus: 0,
      streakExtended: false,
    });
    expect(state).toEqual({ ...fresh, totalPoints: 20 });
  });

  it('los puntos negativos cuentan como 0', () => {
    const { state, outcome } = recordActivity(
      { ...fresh, lastStudyOn: today, totalPoints: 50 },
      -10,
      today,
    );
    expect(outcome.pointsAwarded).toBe(0);
    expect(state.totalPoints).toBe(50);
  });
});

describe('toStatsView', () => {
  it('umbrales del nivel actual y del siguiente', () => {
    expect(
      toStatsView(
        {
          totalPoints: 420,
          gameLevel: 3,
          currentStreak: 4,
          longestStreak: 9,
          lastStudyOn: '2026-12-09',
        },
        today,
      ),
    ).toEqual({
      totalPoints: 420,
      gameLevel: 3,
      pointsForCurrentLevel: 400,
      pointsForNextLevel: 900,
      currentStreak: 4,
      longestStreak: 9,
      studiedToday: false,
    });
  });

  it('studiedToday y racha en 0 tras dos días sin estudiar', () => {
    expect(toStatsView({ ...fresh, lastStudyOn: today }, today)).toMatchObject({
      studiedToday: true,
      pointsForCurrentLevel: 0,
      pointsForNextLevel: 100,
    });
    expect(
      toStatsView(
        {
          ...fresh,
          currentStreak: 4,
          longestStreak: 4,
          lastStudyOn: '2026-12-08',
        },
        today,
      ),
    ).toMatchObject({
      currentStreak: 0,
      longestStreak: 4,
      studiedToday: false,
    });
  });
});
