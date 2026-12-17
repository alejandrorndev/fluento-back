import { CEFR_LEVELS, type CefrLevel } from './cefr-level.js';
import {
  availableLevels,
  challengeLevel,
  LEVEL_STATES,
  type LevelState,
  levelWindow,
  nextSelectableLevel,
  unlockLevel,
  wordLevelState,
} from './level-window.js';

/** Tabla esperada: fila = nivel del usuario, columna = nivel del contenido. */
const EXPECTED: Record<CefrLevel, Record<CefrLevel, LevelState>> = {
  A1: {
    A1: 'available',
    A2: 'challenge',
    B1: 'locked',
    B2: 'locked',
    C1: 'locked',
    C2: 'locked',
  },
  A2: {
    A1: 'available',
    A2: 'available',
    B1: 'challenge',
    B2: 'locked',
    C1: 'locked',
    C2: 'locked',
  },
  B1: {
    A1: 'available',
    A2: 'available',
    B1: 'available',
    B2: 'challenge',
    C1: 'locked',
    C2: 'locked',
  },
  B2: {
    A1: 'available',
    A2: 'available',
    B1: 'available',
    B2: 'available',
    C1: 'challenge',
    C2: 'locked',
  },
  C1: {
    A1: 'available',
    A2: 'available',
    B1: 'available',
    B2: 'available',
    C1: 'available',
    C2: 'challenge',
  },
  C2: {
    A1: 'available',
    A2: 'available',
    B1: 'available',
    B2: 'available',
    C1: 'available',
    C2: 'available',
  },
};

const ALL_PAIRS = CEFR_LEVELS.flatMap((userLevel) =>
  CEFR_LEVELS.map(
    (itemLevel) =>
      [userLevel, itemLevel, EXPECTED[userLevel][itemLevel]] as const,
  ),
);

describe('LEVEL_STATES', () => {
  it('enumera los tres estados', () => {
    expect(LEVEL_STATES).toEqual(['available', 'challenge', 'locked']);
  });
});

describe('levelWindow', () => {
  it('cubre las 36 combinaciones', () => {
    expect(ALL_PAIRS).toHaveLength(36);
  });

  it.each(ALL_PAIRS)(
    'usuario %s, contenido %s → %s',
    (userLevel, itemLevel, expected) => {
      expect(levelWindow(userLevel, itemLevel)).toBe(expected);
    },
  );
});

describe('availableLevels', () => {
  it.each([
    ['A1', ['A1']],
    ['A2', ['A1', 'A2']],
    ['B1', ['A1', 'A2', 'B1']],
    ['B2', ['A1', 'A2', 'B1', 'B2']],
    ['C1', ['A1', 'A2', 'B1', 'B2', 'C1']],
    ['C2', ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']],
  ] as const)('%s → %j', (userLevel, expected) => {
    expect(availableLevels(userLevel)).toEqual(expected);
  });

  it.each(CEFR_LEVELS)(
    'coincide con los niveles available de levelWindow (%s)',
    (userLevel) => {
      expect(availableLevels(userLevel)).toEqual(
        CEFR_LEVELS.filter(
          (item) => levelWindow(userLevel, item) === 'available',
        ),
      );
    },
  );
});

describe('challengeLevel', () => {
  it.each([
    ['A1', 'A2'],
    ['A2', 'B1'],
    ['B1', 'B2'],
    ['B2', 'C1'],
    ['C1', 'C2'],
    ['C2', null],
  ] as const)('%s → %s', (userLevel, expected) => {
    expect(challengeLevel(userLevel)).toBe(expected);
  });
});

describe('unlockLevel', () => {
  it.each([
    ['A1', 'A1'],
    ['A2', 'A1'],
    ['B1', 'A2'],
    ['B2', 'B1'],
    ['C1', 'B2'],
    ['C2', 'C1'],
  ] as const)('contenido %s → se desbloquea en %s', (itemLevel, expected) => {
    expect(unlockLevel(itemLevel)).toBe(expected);
  });

  it('con ese nivel el contenido pasa a reto (o está disponible en A1)', () => {
    for (const level of CEFR_LEVELS) {
      expect(levelWindow(unlockLevel(level), level)).not.toBe('locked');
    }
  });
});

describe('nextSelectableLevel', () => {
  it.each([
    ['A1', 'A2'],
    ['A2', 'B1'],
    ['B1', 'B2'],
    ['B2', null],
    ['C1', null],
    ['C2', null],
  ] as const)('%s → %s', (level, expected) => {
    expect(nextSelectableLevel(level)).toBe(expected);
  });
});

describe('wordLevelState', () => {
  it.each(ALL_PAIRS)(
    'palabra del seed: usuario %s, palabra %s → %s',
    (userLevel, itemLevel, expected) => {
      expect(
        wordLevelState({ source: 'seed', cefrLevel: itemLevel }, userLevel),
      ).toBe(expected);
    },
  );

  it.each(ALL_PAIRS)(
    'palabra propia: usuario %s, palabra %s → available',
    (userLevel, itemLevel) => {
      expect(
        wordLevelState({ source: 'user', cefrLevel: itemLevel }, userLevel),
      ).toBe('available');
    },
  );
});
