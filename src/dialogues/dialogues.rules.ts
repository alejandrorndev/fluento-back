import { gameConfig } from '../common/game.config.js';
import type { LevelState } from '../common/level-window.js';
import { type Random, shuffle } from '../study/exercise.rules.js';
import type { DialogueChoiceQuality } from './dialogues.enums.js';
import type { DialogueRunOption, DialogueRunTurn } from './dialogues.types.js';

export type DialoguesConfig = typeof gameConfig.dialogues;

/** Estrellas de una partida terminada (1–3). */
export type DialogueStars = 1 | 2 | 3;

/** Puntos de un turno según la calidad de la opción elegida. */
export function pointsForQuality(
  quality: DialogueChoiceQuality,
  config: DialoguesConfig = gameConfig.dialogues,
): number {
  switch (quality) {
    case 'best':
      return config.pointsBest;
    case 'ok':
      return config.pointsOk;
    case 'wrong':
      return 0;
  }
}

/**
 * Estrellas al terminar: `ratio = puntos de turnos / (pointsBest × turnos)`.
 * 3 con `threeStars` o más, 2 con `twoStars` o más y 1 en otro caso.
 */
export function starsFor(
  turnPoints: number,
  turns: number,
  config: DialoguesConfig = gameConfig.dialogues,
): DialogueStars {
  if (turns <= 0) return 1;
  const ratio = turnPoints / (config.pointsBest * turns);
  if (ratio >= config.threeStars) return 3;
  if (ratio >= config.twoStars) return 2;
  return 1;
}

/** Bono de la partida: solo la primera vez que se completa el diálogo. */
export function completionBonus(
  firstCompletion: boolean,
  config: DialoguesConfig = gameConfig.dialogues,
): number {
  return firstCompletion ? config.firstCompletionBonus : 0;
}

/**
 * Opciones de un nodo para la partida: un id opaco nuevo por opción, en un
 * orden barajado con `random`.
 */
export function buildRunOptions(
  choiceCount: number,
  random: Random,
  newId: () => string,
): DialogueRunOption[] {
  const indexes = Array.from({ length: choiceCount }, (_, index) => index);
  return shuffle(indexes, random).map((choiceIndex) => ({
    id: newId(),
    choiceIndex,
  }));
}

/** Cuántos turnos hubo de cada calidad. */
export function qualityCounts(turns: readonly DialogueRunTurn[]): {
  bestCount: number;
  okCount: number;
  wrongCount: number;
} {
  const count = (quality: DialogueChoiceQuality) =>
    turns.filter((turn) => turn.quality === quality).length;
  return {
    bestCount: count('best'),
    okCount: count('ok'),
    wrongCount: count('wrong'),
  };
}

/** Lo que el panel necesita saber de cada diálogo, en orden. */
export interface DialogueProgressView {
  recommended: boolean;
  completed: boolean;
  /** Estado del diálogo según el nivel del usuario (fase 7). */
  levelState: LevelState;
}

/** El diálogo sugerido, con si es un reto (un nivel por encima). */
export type NextDialogue<T> = T & { isChallenge: boolean };

/**
 * El diálogo que sigue para el panel (fase 7): el primer recomendado sin
 * completar; si no hay, el primero `available` sin completar; si no, el
 * primer `challenge` sin completar. Nunca uno `locked`. `null` si no queda
 * ninguno.
 */
export function nextDialogue<T extends DialogueProgressView>(
  dialogues: readonly T[],
): NextDialogue<T> | null {
  const pending = dialogues.filter(
    (d) => !d.completed && d.levelState !== 'locked',
  );
  const next =
    pending.find((d) => d.recommended) ??
    pending.find((d) => d.levelState === 'available') ??
    pending.find((d) => d.levelState === 'challenge') ??
    null;
  return next
    ? { ...next, isChallenge: next.levelState === 'challenge' }
    : null;
}
