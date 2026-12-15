import {
  ACHIEVEMENT_CODES,
  ACHIEVEMENTS,
  type AchievementCode,
  findAchievement,
  isAchievementCode,
} from './achievements.catalog.js';
import {
  type AchievementsSnapshot,
  deservedAchievements,
  evaluateAchievements,
} from './achievements.rules.js';

/**
 * Un usuario nuevo: nada logrado; 3 lecciones A1 de 5, un tema de 7 y 12
 * diálogos.
 */
const EMPTY: AchievementsSnapshot = {
  completedSessions: 0,
  perfectSessions: 0,
  startedWords: 0,
  masteredWords: 0,
  longestStreak: 0,
  gameLevel: 1,
  bestSurvivalScore: 0,
  ownWords: 0,
  grammarPassed: 0,
  grammarA1: { done: 0, total: 3 },
  grammarAll: { done: 0, total: 5 },
  topic: { done: 0, total: 7 },
  dialoguesCompleted: 0,
  dialoguesPerfect: 0,
  dialoguesAll: { done: 0, total: 12 },
};

const evaluationOf = (snapshot: AchievementsSnapshot, code: AchievementCode) =>
  evaluateAchievements(snapshot).find((e) => e.code === code)!;

const unlocked = (
  overrides: Partial<AchievementsSnapshot>,
  code: AchievementCode,
): boolean => evaluationOf({ ...EMPTY, ...overrides }, code).unlocked;

describe('catálogo de logros', () => {
  it('tiene los 23 códigos de las specs, sin repetir, en orden', () => {
    expect(ACHIEVEMENT_CODES).toEqual([
      'first-session',
      'words-10',
      'words-50',
      'words-100',
      'words-250',
      'mastered-10',
      'mastered-50',
      'streak-3',
      'streak-7',
      'streak-30',
      'level-5',
      'level-10',
      'perfect-session',
      'survival-10',
      'survival-25',
      'own-words-5',
      'grammar-first',
      'grammar-a1',
      'grammar-all',
      'topic-complete',
      'dialogue-first',
      'dialogue-perfect',
      'dialogues-all',
    ]);
    expect(new Set(ACHIEVEMENT_CODES).size).toBe(ACHIEVEMENTS.length);
  });

  it('cada logro tiene nombre, descripción e icono', () => {
    for (const achievement of ACHIEVEMENTS) {
      expect(achievement.name).not.toBe('');
      expect(achievement.description).toMatch(/\.$/);
      expect(achievement.icon).not.toBe('');
    }
    expect(findAchievement('first-session')?.name).toBe('Primer paso');
    expect(findAchievement('nope')).toBeUndefined();
    expect(isAchievementCode('topic-complete')).toBe(true);
    expect(findAchievement('dialogue-first')).toMatchObject({
      name: 'Rompehielos',
      icon: '💬',
    });
    expect(findAchievement('dialogue-perfect')).toMatchObject({
      name: 'Pico de oro',
      icon: '🎭',
    });
    expect(findAchievement('dialogues-all')).toMatchObject({
      name: 'Conversador',
      icon: '🗣️',
    });
    expect(isAchievementCode('nope')).toBe(false);
  });
});

describe('evaluateAchievements: umbrales', () => {
  const cases: [AchievementCode, keyof AchievementsSnapshot, number][] = [
    ['words-10', 'startedWords', 10],
    ['words-50', 'startedWords', 50],
    ['words-100', 'startedWords', 100],
    ['words-250', 'startedWords', 250],
    ['mastered-10', 'masteredWords', 10],
    ['mastered-50', 'masteredWords', 50],
    ['streak-3', 'longestStreak', 3],
    ['streak-7', 'longestStreak', 7],
    ['streak-30', 'longestStreak', 30],
    ['level-5', 'gameLevel', 5],
    ['level-10', 'gameLevel', 10],
    ['survival-10', 'bestSurvivalScore', 10],
    ['survival-25', 'bestSurvivalScore', 25],
    ['own-words-5', 'ownWords', 5],
  ];

  it.each(cases)(
    '%s: con %s = umbral − 1 no, con el umbral sí',
    (code, metric, target) => {
      expect(unlocked({ [metric]: target - 1 }, code)).toBe(false);
      expect(unlocked({ [metric]: target }, code)).toBe(true);
      expect(unlocked({ [metric]: target + 1 }, code)).toBe(true);
    },
  );

  it.each(cases)(
    '%s: progreso { current, target }, sin pasar del target',
    (code, metric, target) => {
      expect(
        evaluationOf({ ...EMPTY, [metric]: target - 1 }, code).progress,
      ).toEqual({ current: target - 1, target });
      expect(
        evaluationOf({ ...EMPTY, [metric]: target + 5 }, code).progress,
      ).toEqual({ current: target, target });
    },
  );
});

describe('evaluateAchievements: binarios', () => {
  it.each([
    ['first-session', 'completedSessions'],
    ['perfect-session', 'perfectSessions'],
    ['grammar-first', 'grammarPassed'],
    ['dialogue-first', 'dialoguesCompleted'],
    ['dialogue-perfect', 'dialoguesPerfect'],
  ] as [AchievementCode, keyof AchievementsSnapshot][])(
    '%s: con %s = 0 no, con 1 sí; sin progreso',
    (code, metric) => {
      expect(unlocked({ [metric]: 0 }, code)).toBe(false);
      expect(unlocked({ [metric]: 1 }, code)).toBe(true);
      expect(evaluationOf({ ...EMPTY, [metric]: 1 }, code).progress).toBe(null);
    },
  );
});

describe('evaluateAchievements: completar todo', () => {
  it.each([
    ['grammar-a1', 'grammarA1'],
    ['grammar-all', 'grammarAll'],
    ['topic-complete', 'topic'],
    ['dialogues-all', 'dialoguesAll'],
  ] as [
    AchievementCode,
    'grammarA1' | 'grammarAll' | 'topic' | 'dialoguesAll',
  ][])('%s: con uno menos que el total no, con el total sí', (code, metric) => {
    expect(unlocked({ [metric]: { done: 3, total: 4 } }, code)).toBe(false);
    expect(unlocked({ [metric]: { done: 4, total: 4 } }, code)).toBe(true);
    expect(
      evaluationOf({ ...EMPTY, [metric]: { done: 3, total: 4 } }, code)
        .progress,
    ).toEqual({ current: 3, target: 4 });
  });

  it('sin nada que completar no se desbloquea y no tiene progreso', () => {
    const snapshot: AchievementsSnapshot = {
      ...EMPTY,
      grammarA1: { done: 0, total: 0 },
      grammarAll: { done: 0, total: 0 },
      topic: null,
      dialoguesAll: { done: 0, total: 0 },
    };
    for (const code of [
      'grammar-a1',
      'grammar-all',
      'topic-complete',
      'dialogues-all',
    ] as const) {
      expect(evaluationOf(snapshot, code)).toEqual({
        code,
        unlocked: false,
        progress: null,
      });
    }
  });
});

describe('deservedAchievements', () => {
  it('un usuario nuevo no merece ninguno', () => {
    expect(deservedAchievements(EMPTY)).toEqual([]);
  });

  it('diálogos: completar uno, 3 estrellas y completarlos todos', () => {
    expect(
      deservedAchievements({
        ...EMPTY,
        dialoguesCompleted: 1,
        dialoguesAll: { done: 1, total: 12 },
      }),
    ).toEqual(['dialogue-first']);
    expect(
      deservedAchievements({
        ...EMPTY,
        dialoguesCompleted: 12,
        dialoguesPerfect: 1,
        dialoguesAll: { done: 12, total: 12 },
      }),
    ).toEqual(['dialogue-first', 'dialogue-perfect', 'dialogues-all']);
  });

  it('devuelve los merecidos en el orden del catálogo', () => {
    expect(
      deservedAchievements({
        ...EMPTY,
        ownWords: 5,
        completedSessions: 1,
        startedWords: 12,
        longestStreak: 3,
      }),
    ).toEqual(['first-session', 'words-10', 'streak-3', 'own-words-5']);
  });

  it('es idempotente: el mismo snapshot da siempre lo mismo', () => {
    const snapshot: AchievementsSnapshot = {
      ...EMPTY,
      completedSessions: 3,
      perfectSessions: 1,
      startedWords: 60,
      gameLevel: 6,
      grammarPassed: 3,
      grammarA1: { done: 3, total: 3 },
    };
    const first = evaluateAchievements(snapshot);
    expect(evaluateAchievements(snapshot)).toEqual(first);
    expect(deservedAchievements(snapshot)).toEqual(
      deservedAchievements(snapshot),
    );
    expect(deservedAchievements(snapshot)).toEqual([
      'first-session',
      'words-10',
      'words-50',
      'level-5',
      'perfect-session',
      'grammar-first',
      'grammar-a1',
    ]);
  });

  it('evalúa todo el catálogo', () => {
    expect(evaluateAchievements(EMPTY).map((e) => e.code)).toEqual(
      ACHIEVEMENT_CODES,
    );
  });
});
