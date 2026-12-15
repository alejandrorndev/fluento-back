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
 * Un usuario nuevo: nada logrado; 3 lecciones A1 de 5, un tema de 7, 12
 * diálogos y 6 historias.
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
  storiesFinished: 0,
  storiesAllEndings: 0,
  storiesAll: { done: 0, total: 6 },
  listeningCompleted: 0,
  listeningPerfect: 0,
  dictationsCorrect: 0,
  pronunciationGoodSessions: 0,
  pronunciationExcellent: 0,
  pronunciationSessions: 0,
  registered: 0,
};

const evaluationOf = (snapshot: AchievementsSnapshot, code: AchievementCode) =>
  evaluateAchievements(snapshot).find((e) => e.code === code)!;

const unlocked = (
  overrides: Partial<AchievementsSnapshot>,
  code: AchievementCode,
): boolean => evaluationOf({ ...EMPTY, ...overrides }, code).unlocked;

describe('catálogo de logros', () => {
  it('empieza con los 29 códigos de las fases 2 a 4 (corte 12), sin repetir, en orden', () => {
    // Los de pronunciación (corte 13) van después: aquí solo el prefijo.
    expect(ACHIEVEMENT_CODES.slice(0, 29)).toEqual([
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
      'story-first',
      'story-all-endings',
      'stories-all',
      'listening-first',
      'listening-perfect',
      'dictation-50',
    ]);
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(29);
    expect(new Set(ACHIEVEMENT_CODES).size).toBe(ACHIEVEMENTS.length);
  });

  it('incluye los 3 de Pronunciar (corte 13), seguidos, después de los 29', () => {
    const start = ACHIEVEMENT_CODES.indexOf('pronunciation-first');
    expect(start).toBeGreaterThanOrEqual(29);
    expect(ACHIEVEMENT_CODES.slice(start, start + 3)).toEqual([
      'pronunciation-first',
      'pronunciation-excellent-50',
      'pronunciation-sessions-10',
    ]);
    expect(findAchievement('pronunciation-first')).toMatchObject({
      name: 'Primera palabra',
      icon: '🗣️',
    });
    expect(findAchievement('pronunciation-excellent-50')).toMatchObject({
      name: 'Buena dicción',
      icon: '🎙️',
    });
    expect(findAchievement('pronunciation-sessions-10')).toMatchObject({
      name: 'Constante',
      icon: '🔁',
    });
  });

  it('incluye account-created (fase 5, corte 15); el catálogo suma 33', () => {
    expect(ACHIEVEMENT_CODES).toContain('account-created');
    expect(ACHIEVEMENTS).toHaveLength(33);
    expect(findAchievement('account-created')).toMatchObject({
      name: 'Cuenta creada',
      description: 'Crea tu cuenta para guardar tu progreso.',
      icon: '🔐',
      goal: { kind: 'binary', metric: 'registered' },
    });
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
    expect(findAchievement('story-first')).toMatchObject({
      name: 'Lector',
      icon: '📜',
    });
    expect(findAchievement('story-all-endings')).toMatchObject({
      name: 'Explorador',
      icon: '🗝️',
    });
    expect(findAchievement('stories-all')).toMatchObject({
      name: 'Cuentacuentos',
      icon: '📚',
    });
    expect(findAchievement('listening-first')).toMatchObject({
      name: 'Buen oído',
      icon: '👂',
    });
    expect(findAchievement('listening-perfect')).toMatchObject({
      name: 'Oído fino',
      icon: '🎧',
    });
    expect(findAchievement('dictation-50')).toMatchObject({
      name: 'Taquígrafo',
      icon: '✍️',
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
    ['dictation-50', 'dictationsCorrect', 50],
    ['pronunciation-excellent-50', 'pronunciationExcellent', 50],
    ['pronunciation-sessions-10', 'pronunciationSessions', 10],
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
    ['story-first', 'storiesFinished'],
    ['story-all-endings', 'storiesAllEndings'],
    ['listening-first', 'listeningCompleted'],
    ['listening-perfect', 'listeningPerfect'],
    ['pronunciation-first', 'pronunciationGoodSessions'],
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
    ['stories-all', 'storiesAll'],
  ] as [
    AchievementCode,
    'grammarA1' | 'grammarAll' | 'topic' | 'dialoguesAll' | 'storiesAll',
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
      storiesAll: { done: 0, total: 0 },
    };
    for (const code of [
      'grammar-a1',
      'grammar-all',
      'topic-complete',
      'dialogues-all',
      'stories-all',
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

  it('historias: llegar a un final, todos los de una y alguno en todas', () => {
    expect(
      deservedAchievements({
        ...EMPTY,
        storiesFinished: 1,
        storiesAll: { done: 1, total: 6 },
      }),
    ).toEqual(['story-first']);
    expect(
      deservedAchievements({
        ...EMPTY,
        storiesFinished: 1,
        storiesAllEndings: 1,
        storiesAll: { done: 1, total: 6 },
      }),
    ).toEqual(['story-first', 'story-all-endings']);
    expect(
      deservedAchievements({
        ...EMPTY,
        storiesFinished: 6,
        storiesAll: { done: 6, total: 6 },
      }),
    ).toEqual(['story-first', 'stories-all']);
  });

  it('historias: sin historias cargadas, nada se desbloquea y no hay progreso', () => {
    const snapshot: AchievementsSnapshot = {
      ...EMPTY,
      storiesFinished: 0,
      storiesAllEndings: 0,
      storiesAll: { done: 0, total: 0 },
    };
    for (const code of [
      'story-first',
      'story-all-endings',
      'stories-all',
    ] as const) {
      expect(evaluationOf(snapshot, code)).toEqual({
        code,
        unlocked: false,
        progress: null,
      });
    }
    // Con historias, stories-all lleva { current, target = historias }.
    expect(evaluationOf(EMPTY, 'stories-all').progress).toEqual({
      current: 0,
      target: 6,
    });
    // story-all-endings es binario: nunca lleva progreso.
    expect(
      evaluationOf({ ...EMPTY, storiesAllEndings: 2 }, 'story-all-endings'),
    ).toEqual({ code: 'story-all-endings', unlocked: true, progress: null });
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

  it('pronunciar: una sesión con un ítem bueno, 50 excelentes y 10 sesiones', () => {
    expect(
      deservedAchievements({
        ...EMPTY,
        pronunciationSessions: 1,
        pronunciationGoodSessions: 0,
      }),
    ).toEqual([]);
    expect(
      deservedAchievements({
        ...EMPTY,
        pronunciationSessions: 10,
        pronunciationGoodSessions: 1,
        pronunciationExcellent: 50,
      }),
    ).toEqual([
      'pronunciation-first',
      'pronunciation-excellent-50',
      'pronunciation-sessions-10',
    ]);
  });

  it('account-created: solo un usuario registrado, sin progreso', () => {
    expect(unlocked({ registered: 0 }, 'account-created')).toBe(false);
    expect(unlocked({ registered: 1 }, 'account-created')).toBe(true);
    expect(evaluationOf(EMPTY, 'account-created').progress).toBeNull();
    expect(deservedAchievements({ ...EMPTY, registered: 1 })).toEqual([
      'account-created',
    ]);
  });

  it('evalúa todo el catálogo', () => {
    expect(evaluateAchievements(EMPTY).map((e) => e.code)).toEqual(
      ACHIEVEMENT_CODES,
    );
  });
});
