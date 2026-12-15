import { levenshtein } from './levenshtein.js';

describe('levenshtein', () => {
  it.each([
    ['', '', 0],
    ['abc', '', 3],
    ['', 'abc', 3],
    ['keyboard', 'keyboard', 0],
    ['keybord', 'keyboard', 1],
    ['keyboadr', 'keyboard', 2],
    ['kitten', 'sitting', 3],
    ['cat', 'cut', 1],
    ['flaw', 'lawn', 2],
  ])('%j → %j: %i', (a, b, distance) => {
    expect(levenshtein(a, b)).toBe(distance);
    expect(levenshtein(b, a)).toBe(distance);
  });
});
