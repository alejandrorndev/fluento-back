import { pointsForAnswer } from './points.rules.js';

describe('pointsForAnswer', () => {
  it('un acierto en choice da 10 y sube la racha', () => {
    expect(
      pointsForAnswer({
        type: 'choice',
        isCorrect: true,
        isRetry: false,
        consecutiveCorrectBefore: 0,
      }),
    ).toEqual({
      base: 10,
      streakBonus: 0,
      total: 10,
      consecutiveCorrectAfter: 1,
    });
  });

  it('un acierto en write da 15', () => {
    expect(
      pointsForAnswer({
        type: 'write',
        isCorrect: true,
        isRetry: false,
        consecutiveCorrectBefore: 2,
      }),
    ).toEqual({
      base: 15,
      streakBonus: 0,
      total: 15,
      consecutiveCorrectAfter: 3,
    });
  });

  it.each(['choice', 'write'] as const)(
    'un fallo en %s da 0 y pone la racha en cero',
    (type) => {
      expect(
        pointsForAnswer({
          type,
          isCorrect: false,
          isRetry: false,
          consecutiveCorrectBefore: 4,
        }),
      ).toEqual({
        base: 0,
        streakBonus: 0,
        total: 0,
        consecutiveCorrectAfter: 0,
      });
    },
  );

  it.each([true, false])(
    'un reintento (acierto: %p) no da puntos ni cambia la racha',
    (isCorrect) => {
      expect(
        pointsForAnswer({
          type: 'write',
          isCorrect,
          isRetry: true,
          consecutiveCorrectBefore: 4,
        }),
      ).toEqual({
        base: 0,
        streakBonus: 0,
        total: 0,
        consecutiveCorrectAfter: 4,
      });
    },
  );

  it('el quinto acierto seguido suma el bono de racha', () => {
    expect(
      pointsForAnswer({
        type: 'choice',
        isCorrect: true,
        isRetry: false,
        consecutiveCorrectBefore: 4,
      }),
    ).toEqual({
      base: 10,
      streakBonus: 20,
      total: 30,
      consecutiveCorrectAfter: 5,
    });
  });

  it('el décimo acierto seguido vuelve a sumar el bono', () => {
    expect(
      pointsForAnswer({
        type: 'write',
        isCorrect: true,
        isRetry: false,
        consecutiveCorrectBefore: 9,
      }),
    ).toEqual({
      base: 15,
      streakBonus: 20,
      total: 35,
      consecutiveCorrectAfter: 10,
    });
  });

  it('el sexto acierto seguido no suma bono', () => {
    expect(
      pointsForAnswer({
        type: 'choice',
        isCorrect: true,
        isRetry: false,
        consecutiveCorrectBefore: 5,
      }),
    ).toEqual({
      base: 10,
      streakBonus: 0,
      total: 10,
      consecutiveCorrectAfter: 6,
    });
  });
});
