import { gameConfig } from '../common/game.config.js';
import type { LevelState } from '../common/level-window.js';
import { type Random, shuffle } from '../study/exercise.rules.js';
import type { StoryRunOption } from './stories.types.js';

export type StoriesConfig = typeof gameConfig.stories;

/** Puntos de una respuesta a una pregunta de comprensión. */
export function pointsForAnswer(
  correct: boolean,
  config: StoriesConfig = gameConfig.stories,
): number {
  return correct ? config.pointsPerCorrect : 0;
}

/** Bono al llegar a un final: solo si es la primera vez que se descubre. */
export function newEndingBonus(
  newEnding: boolean,
  config: StoriesConfig = gameConfig.stories,
): number {
  return newEnding ? config.newEndingBonus : 0;
}

/**
 * Opciones para la lectura: un id opaco nuevo por opción, en un orden
 * barajado con `random`.
 */
export function buildRunOptions(
  count: number,
  random: Random,
  newId: () => string,
): StoryRunOption[] {
  const indexes = Array.from({ length: count }, (_, index) => index);
  return shuffle(indexes, random).map((optionIndex) => ({
    id: newId(),
    optionIndex,
  }));
}

/** Lo que el panel necesita saber de cada historia, en orden. */
export interface StoryProgressView {
  recommended: boolean;
  endingsFound: number;
  endingsTotal: number;
  /** Estado de la historia según el nivel del usuario (fase 7). */
  levelState: LevelState;
}

/** La historia sugerida, con si es un reto (un nivel por encima). */
export type NextStory<T> = T & { isChallenge: boolean };

/** La que tenga menos finales descubiertos (en empate, la primera). */
function fewestEndings<T extends StoryProgressView>(
  stories: readonly T[],
): T | null {
  let best: T | null = null;
  for (const story of stories) {
    if (!best || story.endingsFound < best.endingsFound) best = story;
  }
  return best;
}

/**
 * La historia que sigue para el panel (fase 7). Solo cuentan las que aún
 * tienen finales por descubrir y no están `locked`: la primera recomendada
 * sin ningún final; si no hay, la `available` con menos finales descubiertos
 * (en empate, la primera); si no, la `challenge` con menos finales. `null` si
 * no queda ninguna.
 */
export function nextStory<T extends StoryProgressView>(
  stories: readonly T[],
): NextStory<T> | null {
  const pending = stories.filter(
    (s) => s.endingsFound < s.endingsTotal && s.levelState !== 'locked',
  );
  const next =
    pending.find((s) => s.recommended && s.endingsFound === 0) ??
    fewestEndings(pending.filter((s) => s.levelState === 'available')) ??
    fewestEndings(pending.filter((s) => s.levelState === 'challenge'));
  return next
    ? { ...next, isChallenge: next.levelState === 'challenge' }
    : null;
}
