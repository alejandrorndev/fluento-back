import { gameConfig } from '../common/game.config.js';
import type { LevelState } from '../common/level-window.js';
import type { Random } from '../study/exercise.rules.js';
import {
  buildRunOptions,
  newEndingBonus,
  nextStory,
  pointsForAnswer,
} from './stories.rules.js';

/** Con este azar, `shuffle` no cambia el orden. */
const IDENTITY: Random = () => 0.999999;

function ids(): () => string {
  let next = 0;
  return () => `id-${++next}`;
}

describe('gameConfig.stories', () => {
  it('tiene los valores de la spec', () => {
    expect(gameConfig.stories).toEqual({
      pointsPerCorrect: 5,
      newEndingBonus: 10,
    });
  });
});

describe('pointsForAnswer', () => {
  it('5 por acierto y 0 por error', () => {
    expect(pointsForAnswer(true)).toBe(5);
    expect(pointsForAnswer(false)).toBe(0);
  });

  it('lee la configuración dada', () => {
    expect(
      pointsForAnswer(true, {
        ...gameConfig.stories,
        pointsPerCorrect: 7,
      } as unknown as typeof gameConfig.stories),
    ).toBe(7);
  });
});

describe('newEndingBonus', () => {
  it('10 solo con un final nuevo', () => {
    expect(newEndingBonus(true)).toBe(10);
    expect(newEndingBonus(false)).toBe(0);
  });
});

describe('buildRunOptions', () => {
  it('un id opaco nuevo por opción, con su posición en el contenido', () => {
    expect(buildRunOptions(4, IDENTITY, ids())).toEqual([
      { id: 'id-1', optionIndex: 0 },
      { id: 'id-2', optionIndex: 1 },
      { id: 'id-3', optionIndex: 2 },
      { id: 'id-4', optionIndex: 3 },
    ]);
  });

  it('baraja con el azar dado', () => {
    expect(
      buildRunOptions(3, () => 0, ids()).map((o) => o.optionIndex),
    ).toEqual([1, 2, 0]);
  });
});

describe('nextStory', () => {
  const s = (
    slug: string,
    recommended: boolean,
    endingsFound: number,
    endingsTotal = 3,
    levelState: LevelState = 'available',
  ) => ({ slug, recommended, endingsFound, endingsTotal, levelState });

  it('la primera recomendada sin ningún final', () => {
    const next = nextStory([
      s('a', false, 0),
      s('b', true, 1),
      s('c', true, 0),
      s('d', true, 0),
    ]);
    expect(next?.slug).toBe('c');
    expect(next?.isChallenge).toBe(false);
  });

  it('si no hay, la available con menos finales descubiertos (en empate, la primera)', () => {
    expect(
      nextStory([s('a', true, 2), s('b', false, 1), s('c', false, 1)])?.slug,
    ).toBe('b');
    // Una no recomendada sin finales tiene menos que todas.
    expect(nextStory([s('a', true, 1), s('b', false, 0)])?.slug).toBe('b');
    // Una challenge sin finales no gana a una available con finales.
    expect(
      nextStory([s('x', false, 0, 3, 'challenge'), s('a', true, 2)])?.slug,
    ).toBe('a');
  });

  it('salta las que ya tienen todos sus finales', () => {
    expect(
      nextStory([s('a', true, 3), s('b', false, 2, 2), s('c', false, 2, 4)])
        ?.slug,
    ).toBe('c');
  });

  it('si no quedan available, la challenge con menos finales, con isChallenge', () => {
    const next = nextStory([
      s('a', true, 3),
      s('l', false, 0, 3, 'locked'),
      s('x', false, 1, 3, 'challenge'),
      s('y', false, 0, 3, 'challenge'),
    ]);
    expect(next?.slug).toBe('y');
    expect(next?.isChallenge).toBe(true);
  });

  it('nunca una locked: null si solo quedan locked', () => {
    expect(
      nextStory([s('a', true, 3), s('l', false, 0, 3, 'locked')]),
    ).toBeNull();
  });

  it('null si descubrió todos los finales o no hay historias', () => {
    expect(nextStory([s('a', true, 3), s('b', false, 2, 2)])).toBeNull();
    expect(nextStory([])).toBeNull();
  });
});
