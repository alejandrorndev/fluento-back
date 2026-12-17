import { gameConfig } from '../common/game.config.js';
import { newWordsQuota } from '../study/session-plan.js';

/**
 * Metas del día y su bonus (inicio H). Reglas puras: "hoy" es el día local
 * del usuario (`YYYY-MM-DD`, ver `localDateIn`).
 */

/** Metas del día, en el orden en que se muestran. */
export const DAILY_GOAL_IDS = ['session', 'newWords', 'dialogue'] as const;
export type DailyGoalId = (typeof DAILY_GOAL_IDS)[number];

export interface DailyGoal {
  id: DailyGoalId;
  /** Avance de hoy, siempre `<= target`. */
  done: number;
  target: number;
  completed: boolean;
}

export interface DailyGoals {
  items: DailyGoal[];
  completedCount: number;
  total: number;
}

export interface DailyBonus {
  points: number;
  /** El bonus ya se otorgó hoy. */
  awarded: boolean;
}

/** Sesiones de estudio de hoy, ya leídas de la base. */
export interface SessionGoalInput {
  /**
   * Ejercicios (sin reintentos) de las sesiones completadas hoy; `null` si
   * hoy no se completó ninguna.
   */
  completedTodayExercises: number | null;
  /** La sesión abierta: ejercicios respondidos y totales (sin reintentos). */
  open: { answered: number; size: number } | null;
  /**
   * Ejercicios que tendría la sesión del día si se empezara ahora
   * (`projectedSessionSize`); solo se usa sin sesión abierta ni completada.
   */
  projectedSize: number;
}

/** Lo que hay para estudiar hoy, ya leído de la base. */
export interface ProjectedSessionInput {
  /** Repasos vencidos (`ReviewCounts.due`). */
  due: number;
  /** Cupo diario del usuario (`user.newWordsPerDay`). */
  newWordsPerDay: number;
  /** Palabras disponibles vistas por primera vez hoy. */
  seenToday: number;
  /** Palabras disponibles que nunca vio. */
  unseenAvailable: number;
}

/**
 * Tamaño que tendría la sesión `daily` si se empezara ahora, con las mismas
 * reglas que `POST /study-sessions`: los repasos vencidos (hasta
 * `session.maxExercises`) más las nuevas del cupo restante
 * (`newWordsQuota`), sin pasar de las disponibles sin ver.
 */
export function projectedSessionSize(input: ProjectedSessionInput): number {
  const reviewCount = Math.min(
    Math.max(0, input.due),
    gameConfig.session.maxExercises,
  );
  const quota = newWordsQuota({
    mode: 'daily',
    reviewCount,
    newWordsPerDay: input.newWordsPerDay,
    seenToday: input.seenToday,
  });
  return reviewCount + Math.min(quota, Math.max(0, input.unseenAvailable));
}

/** Palabras nuevas de hoy, ya leídas de la base. */
export interface NewWordsGoalInput {
  /** Palabras disponibles vistas por primera vez hoy (`firstSeenToday`). */
  seenToday: number;
  /** Cupo diario del usuario (`user.newWordsPerDay`). */
  perDay: number;
  /** Palabras disponibles que nunca vio (`countUnseenAvailable`). */
  unseenAvailable: number;
}

function goal(id: DailyGoalId, done: number, target: number): DailyGoal {
  const capped = Math.min(Math.max(0, done), target);
  return { id, done: capped, target, completed: capped >= target };
}

/**
 * Meta "sesión": completar hoy una sesión de estudio (de cualquier modo).
 *
 * - Con una sesión completada hoy: cumplida; `done = target` = sus
 *   ejercicios.
 * - Si no, con una sesión abierta: su avance (respondidos / ejercicios).
 * - Si no: 0 de lo que tendría la sesión del día si se empezara ahora
 *   (`projectedSize`), para que el objetivo no cambie al empezarla; solo si
 *   eso es 0 (no hay nada que estudiar), `gameConfig.dailyGoals
 *   .sessionExercises`.
 *
 * Los reintentos no cuentan.
 */
export function sessionGoal(input: SessionGoalInput): DailyGoal {
  if (input.completedTodayExercises !== null) {
    const size = Math.max(1, input.completedTodayExercises);
    return { id: 'session', done: size, target: size, completed: true };
  }
  if (input.open) {
    const size = Math.max(1, input.open.size);
    // Sin completarla la meta no está cumplida aunque respondiera todo.
    const done = Math.min(input.open.answered, size);
    return { id: 'session', done, target: size, completed: false };
  }
  return {
    id: 'session',
    done: 0,
    target:
      input.projectedSize > 0
        ? input.projectedSize
        : gameConfig.dailyGoals.sessionExercises,
    completed: false,
  };
}

/**
 * Meta "palabras nuevas": el cupo diario (`newWordsPerDay`), sin pasar de las
 * que de verdad puede ver hoy (las vistas hoy más las disponibles sin ver):
 * con el nivel agotado la meta no queda imposible. Con objetivo 0 está
 * cumplida.
 */
export function newWordsGoal(input: NewWordsGoalInput): DailyGoal {
  const reachable =
    Math.max(0, input.seenToday) + Math.max(0, input.unseenAvailable);
  const target = Math.max(0, Math.min(input.perDay, reachable));
  return goal('newWords', input.seenToday, target);
}

/** Meta "diálogo": completar `gameConfig.dailyGoals.dialogues` diálogos hoy. */
export function dialogueGoal(completedToday: number): DailyGoal {
  return goal('dialogue', completedToday, gameConfig.dailyGoals.dialogues);
}

/** Las tres metas con su conteo. */
export function buildDailyGoals(
  session: DailyGoal,
  newWords: DailyGoal,
  dialogue: DailyGoal,
): DailyGoals {
  const items = [session, newWords, dialogue];
  return {
    items,
    completedCount: items.filter((item) => item.completed).length,
    total: items.length,
  };
}

/** Todas las metas del día cumplidas. */
export function allGoalsCompleted(goals: DailyGoals): boolean {
  return goals.completedCount === goals.total;
}

/** El bonus ya se dio `today` (`user_stats.daily_bonus_on`). */
export function dailyBonusAwarded(
  dailyBonusOn: string | null,
  today: string,
): boolean {
  return dailyBonusOn === today;
}

/**
 * Corresponde dar el bonus: las tres metas cumplidas y aún no se dio hoy.
 * Una sola vez por día: tras darlo, `dailyBonusOn = today`.
 */
export function shouldAwardDailyBonus(
  goals: DailyGoals,
  dailyBonusOn: string | null,
  today: string,
): boolean {
  return allGoalsCompleted(goals) && !dailyBonusAwarded(dailyBonusOn, today);
}

/** Bonus tal como se muestra en el panel. */
export function dailyBonusView(
  dailyBonusOn: string | null,
  today: string,
): DailyBonus {
  return {
    points: gameConfig.dailyBonus.points,
    awarded: dailyBonusAwarded(dailyBonusOn, today),
  };
}
