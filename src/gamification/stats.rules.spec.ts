import {
  addPoints,
  completeSessionStats,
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

describe('completeSessionStats', () => {
  it('primera sesión del día: bono, racha y nivel', () => {
    // 80 puntos de la sesión ya sumados al responder.
    const { state, outcome } = completeSessionStats(
      { ...fresh, totalPoints: 80 },
      80,
      today,
    );
    expect(outcome).toEqual({
      dailyBonus: 30,
      levelBefore: 1,
      levelAfter: 2,
      streakBefore: 0,
      streakAfter: 1,
      isNewStreakRecord: true,
      totalPoints: 110,
    });
    expect(state).toEqual({
      totalPoints: 110,
      gameLevel: 2,
      currentStreak: 1,
      longestStreak: 1,
      lastStudyOn: today,
    });
  });

  it('segunda sesión del mismo día: sin bono ni cambio de racha', () => {
    const before: StatsState = {
      totalPoints: 450,
      gameLevel: 3,
      currentStreak: 4,
      longestStreak: 9,
      lastStudyOn: today,
    };
    const { state, outcome } = completeSessionStats(before, 50, today);
    expect(outcome).toEqual({
      dailyBonus: 0,
      levelBefore: 3,
      levelAfter: 3,
      streakBefore: 4,
      streakAfter: 4,
      isNewStreakRecord: false,
      totalPoints: 450,
    });
    expect(state).toEqual(before);
  });

  it('estudió ayer: la racha sube y puede batir el récord', () => {
    const { outcome, state } = completeSessionStats(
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
    expect(outcome).toMatchObject({
      dailyBonus: 30,
      levelBefore: 2,
      levelAfter: 3,
      streakBefore: 3,
      streakAfter: 4,
      isNewStreakRecord: true,
    });
    expect(state.longestStreak).toBe(4);
  });

  it('tras días sin estudiar: la racha mostrada antes es 0 y vuelve a 1', () => {
    const { outcome, state } = completeSessionStats(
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
    expect(outcome).toMatchObject({
      streakBefore: 0,
      streakAfter: 1,
      isNewStreakRecord: false,
    });
    expect(state).toMatchObject({ currentStreak: 1, longestStreak: 7 });
  });

  describe('isNewStreakRecord', () => {
    const withStreak = (
      currentStreak: number,
      longestStreak: number,
    ): StatsState => ({
      ...fresh,
      currentStreak,
      longestStreak,
      lastStudyOn: '2026-12-09',
    });

    it('la primera racha supera el récord en cero', () => {
      expect(
        completeSessionStats(fresh, 0, today).outcome.isNewStreakRecord,
      ).toBe(true);
    });

    it('empatar el récord no cuenta', () => {
      // Racha 4 → 5 con récord 5.
      const { outcome } = completeSessionStats(withStreak(4, 5), 0, today);
      expect(outcome).toMatchObject({
        streakAfter: 5,
        isNewStreakRecord: false,
      });
    });

    it('superarlo sí', () => {
      const { outcome } = completeSessionStats(withStreak(5, 5), 0, today);
      expect(outcome).toMatchObject({
        streakAfter: 6,
        isNewStreakRecord: true,
      });
    });

    it('una segunda sesión el mismo día no es récord aunque la racha sea la mayor', () => {
      const { outcome } = completeSessionStats(
        { ...withStreak(6, 6), lastStudyOn: today },
        0,
        today,
      );
      expect(outcome).toMatchObject({
        streakAfter: 6,
        isNewStreakRecord: false,
      });
    });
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
