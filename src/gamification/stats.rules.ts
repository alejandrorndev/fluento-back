import { gameConfig } from '../common/game.config.js';
import { levelForPoints, pointsForLevel } from './level.rules.js';
import {
  displayedStreak,
  isFirstActivityOfDay,
  nextStreak,
  type StreakState,
} from './streak.rules.js';

/**
 * Estadísticas de juego del usuario (spec 3.2, 4.5–4.7). Reglas puras: las
 * fechas son `YYYY-MM-DD` en la zona del usuario.
 */
export interface StatsState extends StreakState {
  totalPoints: number;
  gameLevel: number;
}

/** Suma puntos al total y recalcula el nivel. Nunca resta. */
export function addPoints(state: StatsState, points: number): StatsState {
  const totalPoints = state.totalPoints + Math.max(0, points);
  return { ...state, totalPoints, gameLevel: levelForPoints(totalPoints) };
}

/**
 * Lo que cambió al completar una sesión; va en el resumen. Desde el corte 5.1
 * completar no da bono ni mueve la racha (ver `recordActivity`).
 */
export interface CompletionOutcome {
  /** Bono de primera sesión del día: siempre 0 desde el corte 5.1. */
  dailyBonus: number;
  /** Nivel antes de los puntos de esta sesión. */
  levelBefore: number;
  /** Nivel tras los puntos de la sesión y el bono. */
  levelAfter: number;
  /** Racha mostrada antes de completar (`displayedStreak`). */
  streakBefore: number;
  streakAfter: number;
  /**
   * La racha tras completar supera el récord que había antes (empatarlo no
   * cuenta).
   */
  isNewStreakRecord: boolean;
  /** Total de puntos tras el bono. */
  totalPoints: number;
}

/** Estadísticas tal como se muestran (`GET /me/stats`, panel). */
export interface StatsView {
  totalPoints: number;
  gameLevel: number;
  /** Puntos con los que empieza el nivel actual. */
  pointsForCurrentLevel: number;
  /** Puntos con los que empieza el nivel siguiente. */
  pointsForNextLevel: number;
  /** Racha mostrada: 0 si no estudió ni hoy ni ayer. */
  currentStreak: number;
  longestStreak: number;
  /** Ya tuvo actividad hoy (al menos una respuesta puntuada). */
  studiedToday: boolean;
}

export function toStatsView(state: StatsState, today: string): StatsView {
  const gameLevel = levelForPoints(state.totalPoints);
  return {
    totalPoints: state.totalPoints,
    gameLevel,
    pointsForCurrentLevel: pointsForLevel(gameLevel),
    pointsForNextLevel: pointsForLevel(gameLevel + 1),
    currentStreak: displayedStreak(state, today),
    longestStreak: state.longestStreak,
    studiedToday: state.lastStudyOn === today,
  };
}

/** Lo que cambió al registrar una actividad (respuesta puntuada). */
export interface ActivityOutcome {
  /** Puntos de la acción sumados (sin el bono diario). */
  pointsAwarded: number;
  /** Bono diario: `gameConfig.points.dailyBonus` en la primera actividad del día, si no 0. */
  dailyBonus: number;
  /** `true` solo en la acción que movió la racha hoy (primera del día). */
  streakExtended: boolean;
}

/**
 * Una actividad `today` (corte 5.1): suma `points` y, si es la primera del
 * día (`lastStudyOn !== today`), suma el bono diario y actualiza la racha.
 * Idempotente el mismo día: la segunda actividad solo suma sus puntos. Con
 * `activity: false` solo suma los puntos.
 */
export function recordActivity(
  state: StatsState,
  points: number,
  today: string,
  activity = true,
): { state: StatsState; outcome: ActivityOutcome } {
  const pointsAwarded = Math.max(0, points);
  const first = activity && isFirstActivityOfDay(state.lastStudyOn, today);
  const dailyBonus = first ? gameConfig.points.dailyBonus : 0;
  const withPoints = addPoints(state, pointsAwarded + dailyBonus);
  const next: StatsState = first
    ? { ...withPoints, ...nextStreak(state, today) }
    : withPoints;
  return {
    state: next,
    outcome: { pointsAwarded, dailyBonus, streakExtended: first },
  };
}
