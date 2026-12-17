import { gameConfig } from '../common/game.config.js';
import type { Random } from '../study/exercise.rules.js';

/**
 * Reglas puras de Supervivencia (fase 2, corte 6). No dependen de Nest ni de
 * la base.
 */

/**
 * El modo se abre con `unlockStartedWords` palabras empezadas disponibles para
 * el nivel del usuario (las pausadas no cuentan).
 */
export function isSurvivalUnlocked(startedWords: number): boolean {
  return startedWords >= gameConfig.survival.unlockStartedWords;
}

/** Vidas y aciertos de una partida. */
export interface SurvivalScore {
  lives: number;
  score: number;
}

/**
 * Aplica una respuesta: un acierto suma 1 al puntaje; un fallo quita una vida
 * (nunca baja de 0). `lost` es `true` si se quedó sin vidas.
 */
export function applySurvivalAnswer(
  { lives, score }: SurvivalScore,
  isCorrect: boolean,
): SurvivalScore & { lost: boolean } {
  if (isCorrect) {
    return { lives, score: score + 1, lost: false };
  }
  const left = Math.max(0, lives - 1);
  return { lives: left, score, lost: left === 0 };
}

/**
 * Siguiente palabra: una al azar entre las empezadas que no salieron en la
 * partida. `null` si ya salieron todas. `started` debe venir en un orden
 * estable (p. ej. por id) para que el azar inyectado sea reproducible.
 */
export function pickNextWord<T extends { wordId: string }>(
  started: readonly T[],
  usedWordIds: readonly string[],
  random: Random,
): T | null {
  const used = new Set(usedWordIds);
  const candidates = started.filter((entry) => !used.has(entry.wordId));
  if (candidates.length === 0) {
    return null;
  }
  const index = Math.min(
    candidates.length - 1,
    Math.floor(random() * candidates.length),
  );
  return candidates[index];
}

/** Puntos de una partida terminada: `pointsPerCorrect` por acierto. */
export function survivalPoints(score: number): number {
  return Math.max(0, score) * gameConfig.survival.pointsPerCorrect;
}

/**
 * Puntos que acredita una respuesta al instante (corte 5.1): lo que sube
 * `survivalPoints` entre el puntaje anterior y el nuevo (un acierto, o 0).
 */
export function survivalAnswerPoints(
  previousScore: number,
  score: number,
): number {
  return Math.max(0, survivalPoints(score) - survivalPoints(previousScore));
}

/**
 * Lo que la partida vale y aún no se acreditó, al terminarla. Es 0 cuando
 * cada acierto se acreditó al instante; solo una partida abierta antes del
 * corte 5.1 debe algo. Así el total de una partida es `survivalPoints(score)`.
 */
export function survivalOwedPoints(score: number, credited: number): number {
  return Math.max(0, survivalPoints(score) - credited);
}

/** `true` si `score` supera el récord (empatarlo no cuenta). */
export function isNewSurvivalRecord(score: number, bestScore: number): boolean {
  return score > bestScore;
}
