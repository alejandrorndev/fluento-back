import {
  daysBetween,
  RETURNING_WORDS_PER_DAY,
  rescheduleReturningWords,
  returningBox,
  unpausedLevels,
} from './level-change.rules.js';

describe('unpausedLevels', () => {
  it.each([
    // El reto de A1 es A2 (ya se repasaba): vuelve B1, el reto de A2.
    ['A1', 'A2', ['B1']],
    ['A1', 'B2', ['B1', 'B2', 'C1']],
    ['A2', 'B1', ['B2']],
    ['B1', 'B2', ['C1']],
    ['B1', 'B1', []],
    ['B2', 'A1', []],
  ] as const)('de %s a %s: %p', (from, to, expected) => {
    expect(unpausedLevels(from, to)).toEqual(expected);
  });
});

describe('daysBetween', () => {
  it('cuenta días de calendario, también entre meses y años', () => {
    expect(daysBetween('2026-12-10', '2026-12-10')).toBe(0);
    expect(daysBetween('2026-12-01', '2026-12-10')).toBe(9);
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
    expect(daysBetween('2026-12-10', '2026-12-08')).toBe(-2);
  });

  it('lanza un error con una fecha inválida', () => {
    expect(() => daysBetween('10/12/2026', '2026-12-10')).toThrow(RangeError);
  });
});

describe('returningBox', () => {
  it.each([
    // caja, retraso, caja final (intervalos 1, 2, 4, 8, 16)
    [1, 5, 1],
    [2, 4, 2],
    [2, 5, 1],
    [3, 8, 3],
    [3, 9, 2],
    [5, 32, 5],
    [5, 33, 4],
  ])(
    'caja %i con %i días de retraso vuelve a la %i',
    (box, overdue, expected) => {
      expect(returningBox(box, overdue)).toBe(expected);
    },
  );

  it.each([0, 6])('lanza un error con la caja %i', (box) => {
    expect(() => returningBox(box, 1)).toThrow(RangeError);
  });
});

describe('rescheduleReturningWords', () => {
  const today = '2026-12-10';

  it('el tope por día es 10', () => {
    expect(RETURNING_WORDS_PER_DAY).toBe(10);
  });

  it('ignora las que aún no vencen', () => {
    expect(
      rescheduleReturningWords(
        [{ id: 'a', box: 3, nextReviewOn: '2026-12-11' }],
        today,
      ),
    ).toEqual([]);
  });

  it('las que vencen hoy quedan para hoy con su caja', () => {
    expect(
      rescheduleReturningWords(
        [{ id: 'a', box: 3, nextReviewOn: today }],
        today,
      ),
    ).toEqual([{ id: 'a', box: 3, nextReviewOn: today }]);
  });

  it('reparte como mucho N por día, de la más atrasada a la menos', () => {
    const words = [
      { id: 'c', box: 4, nextReviewOn: '2026-12-09' },
      { id: 'a', box: 4, nextReviewOn: '2026-12-01' },
      { id: 'b', box: 4, nextReviewOn: '2026-12-01' },
      { id: 'd', box: 4, nextReviewOn: '2026-12-05' },
      { id: 'e', box: 4, nextReviewOn: '2026-12-10' },
    ];

    expect(rescheduleReturningWords(words, today, 2)).toEqual([
      { id: 'a', box: 4, nextReviewOn: '2026-12-10' },
      { id: 'b', box: 4, nextReviewOn: '2026-12-10' },
      { id: 'd', box: 4, nextReviewOn: '2026-12-11' },
      { id: 'c', box: 4, nextReviewOn: '2026-12-11' },
      { id: 'e', box: 4, nextReviewOn: '2026-12-12' },
    ]);
  });

  it('con 25 vencidas usa tres días (10, 10, 5)', () => {
    const words = Array.from({ length: 25 }, (_, i) => ({
      id: `w${String(i).padStart(2, '0')}`,
      box: 2,
      nextReviewOn: '2026-12-09',
    }));

    const days = rescheduleReturningWords(words, today).map(
      (u) => u.nextReviewOn,
    );

    expect(days.filter((d) => d === '2026-12-10')).toHaveLength(10);
    expect(days.filter((d) => d === '2026-12-11')).toHaveLength(10);
    expect(days.filter((d) => d === '2026-12-12')).toHaveLength(5);
  });

  it('baja una caja a las muy atrasadas (mínimo 1)', () => {
    expect(
      rescheduleReturningWords(
        [
          { id: 'a', box: 3, nextReviewOn: '2026-11-30' }, // 10 > 8
          { id: 'b', box: 3, nextReviewOn: '2026-12-02' }, // 8, no baja
          { id: 'c', box: 1, nextReviewOn: '2026-11-01' },
        ],
        today,
      ),
    ).toEqual([
      { id: 'c', box: 1, nextReviewOn: today },
      { id: 'a', box: 2, nextReviewOn: today },
      { id: 'b', box: 3, nextReviewOn: today },
    ]);
  });

  it('lanza un error con un tope inválido', () => {
    expect(() => rescheduleReturningWords([], today, 0)).toThrow(RangeError);
  });
});
