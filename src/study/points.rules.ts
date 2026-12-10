import { gameConfig, type ExerciseType } from '../common/game.config.js';

export interface PointsInput {
  type: ExerciseType;
  isCorrect: boolean;
  isRetry: boolean;
  consecutiveCorrectBefore: number;
}

export interface PointsResult {
  base: number;
  streakBonus: number;
  total: number;
  consecutiveCorrectAfter: number;
}

/**
 * Puntos de una respuesta (spec 4.4 y 4.5). Un reintento no da puntos ni
 * cambia la racha; un fallo da 0 y la pone en cero; un acierto da la base del
 * tipo y +20 cada 5 aciertos seguidos.
 */
export function pointsForAnswer({
  type,
  isCorrect,
  isRetry,
  consecutiveCorrectBefore,
}: PointsInput): PointsResult {
  if (isRetry) {
    return {
      base: 0,
      streakBonus: 0,
      total: 0,
      consecutiveCorrectAfter: consecutiveCorrectBefore,
    };
  }
  if (!isCorrect) {
    return { base: 0, streakBonus: 0, total: 0, consecutiveCorrectAfter: 0 };
  }
  const { points } = gameConfig;
  const base = points[type];
  const consecutiveCorrectAfter = consecutiveCorrectBefore + 1;
  const streakBonus =
    consecutiveCorrectAfter % points.streakEvery === 0 ? points.streakBonus : 0;
  return {
    base,
    streakBonus,
    total: base + streakBonus,
    consecutiveCorrectAfter,
  };
}
