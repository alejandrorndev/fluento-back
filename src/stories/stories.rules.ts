import { gameConfig } from '../common/game.config.js';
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
}

/**
 * La historia que sigue para el panel: la primera recomendada sin ningún
 * final y, si no hay, la que tenga menos finales descubiertos entre las que
 * aún tienen finales por descubrir (en empate, la primera). `null` si
 * descubrió todos los finales o no hay historias.
 */
export function nextStory<T extends StoryProgressView>(
  stories: readonly T[],
): T | null {
  const firstRecommended = stories.find(
    (s) => s.recommended && s.endingsFound === 0,
  );
  if (firstRecommended) return firstRecommended;
  let best: T | null = null;
  for (const story of stories) {
    if (story.endingsFound >= story.endingsTotal) continue;
    if (!best || story.endingsFound < best.endingsFound) best = story;
  }
  return best;
}
