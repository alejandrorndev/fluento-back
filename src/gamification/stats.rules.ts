import { gameConfig } from '../common/game.config.js';
import { levelForPoints, pointsForLevel } from './level.rules.js';
import {
  displayedStreak,
  isFirstSessionOfDay,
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

/** Lo que cambió al completar una sesión; va en el resumen. */
export interface CompletionOutcome {
  /** Bono de primera sesión del día: 30 o 0. */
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

/**
 * Cierre de una sesión completada `today` (spec 4.5–4.7). `state` ya incluye
 * los `sessionPoints` sumados al responder. Si es la primera sesión del día
 * suma el bono; luego actualiza la racha y el nivel.
 */
export function completeSessionStats(
  state: StatsState,
  sessionPoints: number,
  today: string,
): { state: StatsState; outcome: CompletionOutcome } {
  const dailyBonus = isFirstSessionOfDay(state.lastStudyOn, today)
    ? gameConfig.points.dailyBonus
    : 0;
  const withBonus = addPoints(state, dailyBonus);
  const next: StatsState = {
    ...withBonus,
    ...nextStreak(state, today),
  };
  return {
    state: next,
    outcome: {
      dailyBonus,
      levelBefore: levelForPoints(state.totalPoints - sessionPoints),
      levelAfter: next.gameLevel,
      streakBefore: displayedStreak(state, today),
      streakAfter: next.currentStreak,
      isNewStreakRecord: next.currentStreak > state.longestStreak,
      totalPoints: next.totalPoints,
    },
  };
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
  /** Ya completó una sesión hoy. */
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
