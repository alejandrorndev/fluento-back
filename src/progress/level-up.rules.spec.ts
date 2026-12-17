import {
  LEVEL_PROGRESS,
  LEVEL_UP,
  levelProgress,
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

describe('levelProgress', () => {
  const progress = (overrides: Partial<LevelUpInput> = {}) =>
    levelProgress(input(overrides));

  it('la gramática pesa 0,25', () => {
    expect(LEVEL_PROGRESS).toEqual({ grammarWeight: 0.25 });
  });

  it('con la condición cumplida es 100 y coincide con levelUpSuggestion', () => {
    expect(progress()).toEqual({
      nextLevel: 'A2',
      percent: 100,
      consolidated: 80,
      required: 80,
      grammarPassed: 2,
      grammarTotal: 2,
    });
    expect(levelUpSuggestion(input())).not.toBeNull();
  });

  it('required = ceil(80 % × seed)', () => {
    expect(progress({ seedWordsAtLevel: 5 }).required).toBe(4);
    expect(progress({ seedWordsAtLevel: 2 }).required).toBe(2);
    expect(progress({ seedWordsAtLevel: 101 }).required).toBe(81);
  });

  it('combina palabras (75 %) y gramática (25 %) con floor', () => {
    // Palabras 40/80 = 0,5; gramática 1/2 = 0,5 → 50.
    expect(
      progress({ consolidatedAtLevel: 40, grammarPassedAtLevel: 1 }).percent,
    ).toBe(50);
    // Palabras completas, sin gramática aprobada → 75.
    expect(progress({ grammarPassedAtLevel: 0 }).percent).toBe(75);
    // Gramática completa, 1 de 80 palabras → floor(75 × 1/80 + 25) = 25.
    expect(progress({ consolidatedAtLevel: 1 }).percent).toBe(25);
  });

  it('nunca llega a 100 sin cumplir la condición', () => {
    // 79 de 80: falta una palabra.
    const almost = progress({ consolidatedAtLevel: 79 });
    expect(almost.percent).toBe(99);
    expect(levelUpSuggestion(input({ consolidatedAtLevel: 79 }))).toBeNull();
  });

  it('más consolidadas que las pedidas no pasan de 100', () => {
    expect(progress({ consolidatedAtLevel: 100 }).percent).toBe(100);
  });

  it('nivel sin gramática: solo cuentan las palabras', () => {
    expect(
      progress({
        grammarAtLevel: 0,
        grammarPassedAtLevel: 0,
        consolidatedAtLevel: 40,
      }),
    ).toMatchObject({ percent: 50, grammarTotal: 0, grammarPassed: 0 });
  });

  it('nivel sin palabras del seed: la parte de palabras cuenta 0', () => {
    expect(
      progress({ seedWordsAtLevel: 0, consolidatedAtLevel: 0 }),
    ).toMatchObject({ required: 0, percent: 25 });
  });

  it('sin nivel seleccionable por encima (B2, C1): nextLevel null y todo en 0', () => {
    for (const userLevel of ['B2', 'C1'] as const) {
      expect(progress({ userLevel })).toEqual({
        nextLevel: null,
        percent: 0,
        consolidated: 0,
        required: 0,
        grammarPassed: 0,
        grammarTotal: 0,
      });
    }
  });
});
