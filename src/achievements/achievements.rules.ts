import {
  ACHIEVEMENTS,
  type AchievementCode,
  type AchievementGoal,
  type AchievementMetric,
  type AchievementCompletionMetric,
} from './achievements.catalog.js';

/** Un conteo "logrado de un total". */
export interface Completion {
  done: number;
  total: number;
}

/**
 * Lo que se sabe del usuario para evaluar sus logros. Lo arma
 * `AchievementsService` con unas pocas consultas.
 */
export interface AchievementsSnapshot {
  /** Sesiones de estudio completadas. */
  completedSessions: number;
  /** Sesiones completadas sin fallos en el primer intento. */
  perfectSessions: number;
  /** Palabras empezadas (filas de `user_words`). */
  startedWords: number;
  /** Palabras en caja 5. */
  masteredWords: number;
  /** Racha más larga alcanzada (`user_stats.longest_streak`). */
  longestStreak: number;
  gameLevel: number;
  /** Aciertos de la mejor partida de Supervivencia. */
  bestSurvivalScore: number;
  /** Palabras propias. */
  ownWords: number;
  /** Lecciones de gramática aprobadas. */
  grammarPassed: number;
  /** Lecciones A1 aprobadas de las A1 que hay. */
  grammarA1: Completion;
  /** Lecciones aprobadas de todas las que hay. */
  grammarAll: Completion;
  /**
   * El tema del seed más cerca de completarse: palabras del seed empezadas de
   * las que tiene. `null` si no hay temas con palabras del seed.
   */
  topic: Completion | null;
  /** Diálogos completados al menos una vez. */
  dialoguesCompleted: number;
  /** Diálogos con 3 estrellas en alguna partida. */
  dialoguesPerfect: number;
  /** Diálogos completados de los que hay cargados. */
  dialoguesAll: Completion;
  /** Historias en las que llegó al menos a un final. */
  storiesFinished: number;
  /** Historias con todos sus finales descubiertos. */
  storiesAllEndings: number;
  /** Historias con al menos un final, de las que hay cargadas. */
  storiesAll: Completion;
  /** Sesiones de Escuchar completadas. */
  listeningCompleted: number;
  /** Sesiones de Escuchar completadas con todos los ítems correctos. */
  listeningPerfect: number;
  /** Dictados correctos (`almost` incluido) en sesiones completadas. */
  dictationsCorrect: number;
  /** Sesiones de Pronunciar completadas con al menos un ítem `good` o mejor. */
  pronunciationGoodSessions: number;
  /** Ítems `excellent` en sesiones de Pronunciar completadas. */
  pronunciationExcellent: number;
  /** Sesiones de Pronunciar completadas. */
  pronunciationSessions: number;
  /** 1 si el usuario creó su cuenta (`kind = 'registered'`), 0 si es invitado. */
  registered: number;
}

export interface AchievementProgress {
  current: number;
  target: number;
}

export interface AchievementEvaluation {
  code: AchievementCode;
  unlocked: boolean;
  /**
   * `{ current, target }` en los de umbral y de "todos"; null en los binarios
   * y en los de "todos" sin nada que completar.
   */
  progress: AchievementProgress | null;
}

function completionOf(
  snapshot: AchievementsSnapshot,
  metric: AchievementCompletionMetric,
): Completion | null {
  return snapshot[metric];
}

function metricOf(
  snapshot: AchievementsSnapshot,
  metric: AchievementMetric,
): number {
  return snapshot[metric];
}

function evaluateGoal(
  goal: AchievementGoal,
  snapshot: AchievementsSnapshot,
): Omit<AchievementEvaluation, 'code'> {
  switch (goal.kind) {
    case 'binary':
      return {
        unlocked: metricOf(snapshot, goal.metric) >= 1,
        progress: null,
      };
    case 'threshold': {
      const current = metricOf(snapshot, goal.metric);
      return {
        unlocked: current >= goal.target,
        progress: {
          current: Math.min(current, goal.target),
          target: goal.target,
        },
      };
    }
    case 'completion': {
      const completion = completionOf(snapshot, goal.metric);
      if (!completion || completion.total <= 0) {
        // No hay nada que completar (p. ej. sin lecciones cargadas).
        return { unlocked: false, progress: null };
      }
      return {
        unlocked: completion.done >= completion.total,
        progress: {
          current: Math.min(completion.done, completion.total),
          target: completion.total,
        },
      };
    }
  }
}

/**
 * Evalúa todo el catálogo, en su orden, contra el snapshot. Pura e
 * idempotente: el mismo snapshot da siempre el mismo resultado. `current` no
 * pasa de `target`.
 */
export function evaluateAchievements(
  snapshot: AchievementsSnapshot,
): AchievementEvaluation[] {
  return ACHIEVEMENTS.map(({ code, goal }) => ({
    code,
    ...evaluateGoal(goal, snapshot),
  }));
}

/** Códigos que el snapshot merece, en el orden del catálogo. */
export function deservedAchievements(
  snapshot: AchievementsSnapshot,
): AchievementCode[] {
  return evaluateAchievements(snapshot)
    .filter((evaluation) => evaluation.unlocked)
    .map((evaluation) => evaluation.code);
}
