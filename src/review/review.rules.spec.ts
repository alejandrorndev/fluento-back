import { nextBox, nextReviewOn } from './review.rules.js';

describe('nextBox', () => {
  it('una palabra nueva acertada pasa a la caja 2', () => {
    expect(nextBox(null, true)).toBe(2);
  });

  it('una palabra nueva fallada queda en la caja 1', () => {
    expect(nextBox(null, false)).toBe(1);
  });

  it.each([
    [1, 2],
    [2, 3],
    [3, 4],
    [4, 5],
    [5, 5],
  ])('un acierto en la caja %i lleva a la %i', (box, expected) => {
    expect(nextBox(box, true)).toBe(expected);
  });

  it.each([1, 2, 3, 4, 5])('un fallo en la caja %i vuelve a la 1', (box) => {
    expect(nextBox(box, false)).toBe(1);
  });

  it.each([0, 6, 2.5])('lanza un error con la caja %p', (box) => {
    expect(() => nextBox(box, true)).toThrow(RangeError);
  });
});

describe('nextReviewOn', () => {
  const today = '2026-12-10';

  it.each([
    [1, '2026-12-11'],
    [2, '2026-12-12'],
    [3, '2026-12-14'],
    [4, '2026-12-18'],
    [5, '2026-12-26'],
  ])('un acierto con caja nueva %i vuelve el %s', (box, expected) => {
    expect(nextReviewOn(box, true, today)).toBe(expected);
  });

  it.each([1, 2, 3, 4, 5])('un fallo (caja %i) vuelve mañana', (box) => {
    expect(nextReviewOn(box, false, today)).toBe('2026-12-11');
  });

  it('cruza el fin de año', () => {
    expect(nextReviewOn(5, true, '2026-12-24')).toBe('2027-01-09');
    expect(nextReviewOn(1, false, '2026-12-31')).toBe('2027-01-01');
  });

  it('cruza el fin de mes y el 29 de febrero', () => {
    expect(nextReviewOn(3, true, '2028-02-27')).toBe('2028-03-02');
    expect(nextReviewOn(1, true, '2028-02-28')).toBe('2028-02-29');
    expect(nextReviewOn(2, true, '2026-11-29')).toBe('2026-12-01');
  });

  it('lanza un error con una caja inválida', () => {
    expect(() => nextReviewOn(0, true, today)).toThrow(RangeError);
    expect(() => nextReviewOn(6, false, today)).toThrow(RangeError);
  });
});
