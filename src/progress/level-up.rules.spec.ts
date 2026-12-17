import {
  LEVEL_UP,
  levelUpSuggestion,
  type LevelUpInput,
} from './level-up.rules.js';

const NOW = new Date('2026-12-16T15:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

const input = (overrides: Partial<LevelUpInput> = {}): LevelUpInput => ({
  userLevel: 'A1',
  seedWordsAtLevel: 100,
  consolidatedAtLevel: 80,
  grammarAtLevel: 2,
  grammarPassedAtLevel: 2,
  dismissedAt: null,
  now: NOW,
  levelChosen: true,
  ...overrides,
});

describe('levelUpSuggestion', () => {
  it('los umbrales son 80 %, caja 3 y 7 días', () => {
    expect(LEVEL_UP).toEqual({
      masteryPercent: 80,
      consolidatedBox: 3,
      dismissDays: 7,
    });
  });

  it('con el 80 % exacto y la gramática aprobada sugiere el siguiente nivel', () => {
    expect(levelUpSuggestion(input())).toEqual({
      nextLevel: 'A2',
      reason: 'mastery',
    });
    expect(
      levelUpSuggestion(
        input({ userLevel: 'B1', seedWordsAtLevel: 5, consolidatedAtLevel: 4 }),
      ),
    ).toEqual({ nextLevel: 'B2', reason: 'mastery' });
  });

  it('con el 79 % no sugiere', () => {
    expect(levelUpSuggestion(input({ consolidatedAtLevel: 79 }))).toBeNull();
  });

  it('con gramática del nivel sin aprobar no sugiere', () => {
    expect(
      levelUpSuggestion(
        input({ consolidatedAtLevel: 100, grammarPassedAtLevel: 1 }),
      ),
    ).toBeNull();
  });

  it('si el nivel no tiene gramática basta con las palabras', () => {
    expect(
      levelUpSuggestion(input({ grammarAtLevel: 0, grammarPassedAtLevel: 0 })),
    ).toEqual({ nextLevel: 'A2', reason: 'mastery' });
  });

  it('sin palabras del seed en el nivel no sugiere', () => {
    expect(
      levelUpSuggestion(input({ seedWordsAtLevel: 0, consolidatedAtLevel: 0 })),
    ).toBeNull();
  });

  it('en B2 (o más) nunca sugiere', () => {
    expect(
      levelUpSuggestion(input({ userLevel: 'B2', consolidatedAtLevel: 100 })),
    ).toBeNull();
    expect(levelUpSuggestion(input({ userLevel: 'C1' }))).toBeNull();
  });

  it('descartada hace 6 días sigue oculta; a los 7 días vuelve', () => {
    expect(
      levelUpSuggestion(
        input({ dismissedAt: new Date(NOW.getTime() - 6 * DAY_MS) }),
      ),
    ).toBeNull();
    expect(
      levelUpSuggestion(
        input({ dismissedAt: new Date(NOW.getTime() - 7 * DAY_MS + 1) }),
      ),
    ).toBeNull();
    expect(
      levelUpSuggestion(
        input({ dismissedAt: new Date(NOW.getTime() - 7 * DAY_MS) }),
      ),
    ).toEqual({ nextLevel: 'A2', reason: 'mastery' });
  });

  it('también sugiere a quien no eligió su nivel (el umbral es objetivo)', () => {
    expect(levelUpSuggestion(input({ levelChosen: false }))).toEqual({
      nextLevel: 'A2',
      reason: 'mastery',
    });
  });
});
