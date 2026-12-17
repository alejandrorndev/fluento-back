import { gameConfig } from '../common/game.config.js';
import type { LevelState } from '../common/level-window.js';
import type { Random } from '../study/exercise.rules.js';
import {
  buildRunOptions,
  completionBonus,
  nextDialogue,
  pointsForQuality,
  qualityCounts,
  starsFor,
} from './dialogues.rules.js';
import type { DialogueRunTurn } from './dialogues.types.js';

/** Con este azar, `shuffle` no cambia el orden. */
const IDENTITY: Random = () => 0.999999;

function ids(): () => string {
  let next = 0;
  return () => `id-${++next}`;
}

describe('gameConfig.dialogues', () => {
  it('tiene los valores de la spec', () => {
    expect(gameConfig.dialogues).toEqual({
      pointsBest: 5,
      pointsOk: 2,
      firstCompletionBonus: 10,
      threeStars: 0.9,
      twoStars: 0.6,
    });
  });
});

describe('pointsForQuality', () => {
  it('5 por best, 2 por ok y 0 por wrong', () => {
    expect(pointsForQuality('best')).toBe(5);
    expect(pointsForQuality('ok')).toBe(2);
    expect(pointsForQuality('wrong')).toBe(0);
  });

  it('lee los valores de la configuración dada', () => {
    const config = {
      ...gameConfig.dialogues,
      pointsBest: 7,
      pointsOk: 3,
    } as unknown as typeof gameConfig.dialogues;
    expect(pointsForQuality('best', config)).toBe(7);
    expect(pointsForQuality('ok', config)).toBe(3);
  });
});

describe('starsFor', () => {
  it('3 estrellas con ratio ≥ 0.9, justo en el umbral', () => {
    // 10 turnos: máximo 50; 45 / 50 = 0.9.
    expect(starsFor(45, 10)).toBe(3);
    expect(starsFor(50, 10)).toBe(3);
    expect(starsFor(44, 10)).toBe(2);
  });

  it('2 estrellas con ratio ≥ 0.6, justo en el umbral', () => {
    // 30 / 50 = 0.6.
    expect(starsFor(30, 10)).toBe(2);
    expect(starsFor(29, 10)).toBe(1);
  });

  it('1 estrella en otro caso, incluso con 0 puntos', () => {
    expect(starsFor(0, 4)).toBe(1);
    expect(starsFor(5, 4)).toBe(1);
  });

  it('casos de partidas reales', () => {
    // 5 turnos todos best.
    expect(starsFor(25, 5)).toBe(3);
    // 4 best y 1 ok: 22 / 25 = 0.88.
    expect(starsFor(22, 5)).toBe(2);
    // 4 best y 1 wrong: 20 / 25 = 0.8.
    expect(starsFor(20, 5)).toBe(2);
    // 2 best, 1 ok y 2 wrong: 12 / 25 = 0.48.
    expect(starsFor(12, 5)).toBe(1);
  });

  it('sin turnos, 1 estrella', () => {
    expect(starsFor(0, 0)).toBe(1);
  });
});

describe('completionBonus', () => {
  it('10 solo la primera vez', () => {
    expect(completionBonus(true)).toBe(10);
    expect(completionBonus(false)).toBe(0);
  });
});

describe('buildRunOptions', () => {
  it('un id opaco nuevo por opción, con su posición en el contenido', () => {
    expect(buildRunOptions(3, IDENTITY, ids())).toEqual([
      { id: 'id-1', choiceIndex: 0 },
      { id: 'id-2', choiceIndex: 1 },
      { id: 'id-3', choiceIndex: 2 },
    ]);
  });

  it('baraja con el azar dado', () => {
    expect(
      buildRunOptions(3, () => 0, ids()).map((o) => o.choiceIndex),
    ).toEqual([1, 2, 0]);
  });
});

describe('qualityCounts', () => {
  it('cuenta los turnos de cada calidad', () => {
    const turn = (quality: DialogueRunTurn['quality']): DialogueRunTurn => ({
      nodeId: 'n',
      choiceIndex: 0,
      textEn: 'x',
      quality,
      points: 0,
    });
    expect(
      qualityCounts([turn('best'), turn('wrong'), turn('best'), turn('ok')]),
    ).toEqual({ bestCount: 2, okCount: 1, wrongCount: 1 });
    expect(qualityCounts([])).toEqual({
      bestCount: 0,
      okCount: 0,
      wrongCount: 0,
    });
  });
});

describe('nextDialogue', () => {
  const d = (
    slug: string,
    recommended: boolean,
    completed: boolean,
    levelState: LevelState = 'available',
  ) => ({ slug, recommended, completed, levelState });

  it('el primer recomendado sin completar', () => {
    const next = nextDialogue([
      d('a', false, false),
      d('b', true, true),
      d('c', true, false),
      d('e', true, false),
    ]);
    expect(next?.slug).toBe('c');
    expect(next?.isChallenge).toBe(false);
  });

  it('si no hay recomendados pendientes, el primero available sin completar', () => {
    expect(
      nextDialogue([
        d('a', true, true),
        d('x', false, false, 'challenge'),
        d('b', false, true),
        d('c', false, false),
      ])?.slug,
    ).toBe('c');
  });

  it('si no quedan available, el primer challenge sin completar, con isChallenge', () => {
    const next = nextDialogue([
      d('a', true, true),
      d('l', false, false, 'locked'),
      d('x', false, true, 'challenge'),
      d('y', false, false, 'challenge'),
    ]);
    expect(next?.slug).toBe('y');
    expect(next?.isChallenge).toBe(true);
  });

  it('nunca uno locked: null si solo quedan locked', () => {
    expect(
      nextDialogue([d('a', true, true), d('l', false, false, 'locked')]),
    ).toBeNull();
  });

  it('null si los completó todos o no hay diálogos', () => {
    expect(nextDialogue([d('a', true, true), d('b', false, true)])).toBeNull();
    expect(nextDialogue([])).toBeNull();
  });
});
