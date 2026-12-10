import { levelForPoints, pointsForLevel } from './level.rules.js';

describe('levelForPoints', () => {
  it.each([
    [0, 1],
    [99, 1],
    [100, 2],
    [399, 2],
    [400, 3],
    [899, 3],
    [900, 4],
    [1600, 5],
  ])('con %i puntos es nivel %i', (points, level) => {
    expect(levelForPoints(points)).toBe(level);
  });
});

describe('pointsForLevel', () => {
  it.each([
    [1, 0],
    [2, 100],
    [3, 400],
    [4, 900],
    [5, 1600],
    [6, 2500],
  ])('el nivel %i empieza en %i puntos', (level, points) => {
    expect(pointsForLevel(level)).toBe(points);
  });

  it.each([1, 2, 3, 4, 5, 6])(
    'es coherente con levelForPoints en el nivel %i',
    (level) => {
      expect(levelForPoints(pointsForLevel(level))).toBe(level);
      expect(levelForPoints(pointsForLevel(level + 1) - 1)).toBe(level);
    },
  );
});
