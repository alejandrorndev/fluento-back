/**
 * Catálogo de logros (fase 2, corte 9; los de diálogos, fase 3, corte 10; los
 * de historias, corte 11; `account-created`, fase 5, corte 15). Vive en código: la base solo guarda
 * qué logros desbloqueó cada usuario (`user_achievements.code`). El orden de
 * esta lista es el orden en que la API los devuelve.
 */

/** Cantidad del snapshot que mide un logro de umbral. */
export type AchievementMetric =
  | 'completedSessions'
  | 'perfectSessions'
  | 'startedWords'
  | 'masteredWords'
  | 'longestStreak'
  | 'gameLevel'
  | 'bestSurvivalScore'
  | 'ownWords'
  | 'grammarPassed'
  | 'dialoguesCompleted'
  | 'dialoguesPerfect'
  | 'storiesFinished'
  | 'storiesAllEndings'
  | 'listeningCompleted'
  | 'listeningPerfect'
  | 'dictationsCorrect'
  | 'pronunciationGoodSessions'
  | 'pronunciationExcellent'
  | 'pronunciationSessions'
  | 'registered';

/** Par "logrado de un total" del snapshot que mide un logro de "todos". */
export type AchievementCompletionMetric =
  'grammarA1' | 'grammarAll' | 'topic' | 'dialoguesAll' | 'storiesAll';

/**
 * Condición de un logro:
 * - `binary`: se tiene o no (`metric ≥ 1`); sin progreso.
 * - `threshold`: `metric ≥ target`; progreso `{ current, target }`.
 * - `completion`: completar todo un conjunto (lecciones, palabras de un tema);
 *   el total sale del snapshot.
 */
export type AchievementGoal =
  | { kind: 'binary'; metric: AchievementMetric }
  | { kind: 'threshold'; metric: AchievementMetric; target: number }
  | { kind: 'completion'; metric: AchievementCompletionMetric };

export interface AchievementDefinition {
  code: string;
  name: string;
  description: string;
  icon: string;
  goal: AchievementGoal;
}

const threshold = (metric: AchievementMetric, target: number) =>
  ({ kind: 'threshold', metric, target }) as const;

export const ACHIEVEMENTS = [
  {
    code: 'first-session',
    name: 'Primer paso',
    description: 'Completa tu primera sesión de estudio.',
    icon: '👣',
    goal: { kind: 'binary', metric: 'completedSessions' },
  },
  {
    code: 'words-10',
    name: 'Coleccionista I',
    description: 'Empieza 10 palabras.',
    icon: '📚',
    goal: threshold('startedWords', 10),
  },
  {
    code: 'words-50',
    name: 'Coleccionista II',
    description: 'Empieza 50 palabras.',
    icon: '📚',
    goal: threshold('startedWords', 50),
  },
  {
    code: 'words-100',
    name: 'Coleccionista III',
    description: 'Empieza 100 palabras.',
    icon: '📚',
    goal: threshold('startedWords', 100),
  },
  {
    code: 'words-250',
    name: 'Coleccionista IV',
    description: 'Empieza 250 palabras.',
    icon: '📚',
    goal: threshold('startedWords', 250),
  },
  {
    code: 'mastered-10',
    name: 'Maestro I',
    description: 'Lleva 10 palabras a la caja 5.',
    icon: '🏆',
    goal: threshold('masteredWords', 10),
  },
  {
    code: 'mastered-50',
    name: 'Maestro II',
    description: 'Lleva 50 palabras a la caja 5.',
    icon: '🏆',
    goal: threshold('masteredWords', 50),
  },
  {
    code: 'streak-3',
    name: 'En racha I',
    description: 'Alcanza una racha de 3 días.',
    icon: '🔥',
    goal: threshold('longestStreak', 3),
  },
  {
    code: 'streak-7',
    name: 'En racha II',
    description: 'Alcanza una racha de 7 días.',
    icon: '🔥',
    goal: threshold('longestStreak', 7),
  },
  {
    code: 'streak-30',
    name: 'En racha III',
    description: 'Alcanza una racha de 30 días.',
    icon: '🔥',
    goal: threshold('longestStreak', 30),
  },
  {
    code: 'level-5',
    name: 'Subiendo I',
    description: 'Llega al nivel de juego 5.',
    icon: '⭐',
    goal: threshold('gameLevel', 5),
  },
  {
    code: 'level-10',
    name: 'Subiendo II',
    description: 'Llega al nivel de juego 10.',
    icon: '⭐',
    goal: threshold('gameLevel', 10),
  },
  {
    code: 'perfect-session',
    name: 'Sin errores',
    description:
      'Completa una sesión de estudio sin fallar ningún ejercicio en el primer intento.',
    icon: '💯',
    goal: { kind: 'binary', metric: 'perfectSessions' },
  },
  {
    code: 'survival-10',
    name: 'Superviviente I',
    description: 'Logra 10 aciertos en una partida de Supervivencia.',
    icon: '❤️',
    goal: threshold('bestSurvivalScore', 10),
  },
  {
    code: 'survival-25',
    name: 'Superviviente II',
    description: 'Logra 25 aciertos en una partida de Supervivencia.',
    icon: '❤️',
    goal: threshold('bestSurvivalScore', 25),
  },
  {
    code: 'own-words-5',
    name: 'Mi diccionario',
    description: 'Agrega 5 palabras propias.',
    icon: '✍️',
    goal: threshold('ownWords', 5),
  },
  {
    code: 'grammar-first',
    name: 'Gramático I',
    description: 'Aprueba tu primera lección de gramática.',
    icon: '📖',
    goal: { kind: 'binary', metric: 'grammarPassed' },
  },
  {
    code: 'grammar-a1',
    name: 'Gramático II',
    description: 'Aprueba todas las lecciones de gramática A1.',
    icon: '📖',
    goal: { kind: 'completion', metric: 'grammarA1' },
  },
  {
    code: 'grammar-all',
    name: 'Gramático III',
    description: 'Aprueba todas las lecciones de gramática.',
    icon: '📖',
    goal: { kind: 'completion', metric: 'grammarAll' },
  },
  {
    code: 'topic-complete',
    name: 'Tema completo',
    description: 'Empieza todas las palabras de un tema.',
    icon: '🗂️',
    goal: { kind: 'completion', metric: 'topic' },
  },
  {
    code: 'dialogue-first',
    name: 'Rompehielos',
    description: 'Completa un diálogo.',
    icon: '💬',
    goal: { kind: 'binary', metric: 'dialoguesCompleted' },
  },
  {
    code: 'dialogue-perfect',
    name: 'Pico de oro',
    description: 'Consigue 3 estrellas en un diálogo.',
    icon: '🎭',
    goal: { kind: 'binary', metric: 'dialoguesPerfect' },
  },
  {
    code: 'dialogues-all',
    name: 'Conversador',
    description: 'Completa todos los diálogos.',
    icon: '🗣️',
    goal: { kind: 'completion', metric: 'dialoguesAll' },
  },
  {
    code: 'story-first',
    name: 'Lector',
    description: 'Llega a un final de una historia.',
    icon: '📜',
    goal: { kind: 'binary', metric: 'storiesFinished' },
  },
  {
    code: 'story-all-endings',
    name: 'Explorador',
    description: 'Descubre todos los finales de una historia.',
    icon: '🗝️',
    goal: { kind: 'binary', metric: 'storiesAllEndings' },
  },
  {
    code: 'stories-all',
    name: 'Cuentacuentos',
    description: 'Llega al menos a un final en todas las historias.',
    icon: '📚',
    goal: { kind: 'completion', metric: 'storiesAll' },
  },
  {
    code: 'listening-first',
    name: 'Buen oído',
    description: 'Completa una sesión de Escuchar.',
    icon: '👂',
    goal: { kind: 'binary', metric: 'listeningCompleted' },
  },
  {
    code: 'listening-perfect',
    name: 'Oído fino',
    description: 'Acierta los 10 ítems de una sesión de Escuchar.',
    icon: '🎧',
    goal: { kind: 'binary', metric: 'listeningPerfect' },
  },
  {
    code: 'dictation-50',
    name: 'Taquígrafo',
    description: 'Acierta 50 dictados en Escuchar.',
    icon: '✍️',
    goal: threshold('dictationsCorrect', 50),
  },
  {
    code: 'pronunciation-first',
    name: 'Primera palabra',
    description:
      'Completa una sesión de Pronunciar con al menos un ítem bien pronunciado.',
    icon: '🗣️',
    goal: { kind: 'binary', metric: 'pronunciationGoodSessions' },
  },
  {
    code: 'pronunciation-excellent-50',
    name: 'Buena dicción',
    description: 'Consigue 50 ítems excelentes en Pronunciar.',
    icon: '🎙️',
    goal: threshold('pronunciationExcellent', 50),
  },
  {
    code: 'pronunciation-sessions-10',
    name: 'Constante',
    description: 'Completa 10 sesiones de Pronunciar.',
    icon: '🔁',
    goal: threshold('pronunciationSessions', 10),
  },
  {
    code: 'account-created',
    name: 'Cuenta creada',
    description: 'Crea tu cuenta para guardar tu progreso.',
    icon: '🔐',
    goal: { kind: 'binary', metric: 'registered' },
  },
] as const satisfies readonly AchievementDefinition[];

export type AchievementCode = (typeof ACHIEVEMENTS)[number]['code'];

export const ACHIEVEMENT_CODES: readonly AchievementCode[] = ACHIEVEMENTS.map(
  (achievement) => achievement.code,
);

const BY_CODE = new Map<string, AchievementDefinition>(
  ACHIEVEMENTS.map((achievement) => [achievement.code, achievement]),
);

/** El logro del catálogo con ese código, o `undefined`. */
export function findAchievement(
  code: string,
): AchievementDefinition | undefined {
  return BY_CODE.get(code);
}

/** `true` si `code` es un código del catálogo. */
export function isAchievementCode(code: string): code is AchievementCode {
  return BY_CODE.has(code);
}
