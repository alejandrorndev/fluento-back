import { addDays } from '../common/clock/local-date.js';
import { gameConfig, type Box } from '../common/game.config.js';

const { min, max, intervalDays } = gameConfig.boxes;

function assertBox(box: number): asserts box is Box {
  if (!Number.isInteger(box) || box < min || box > max) {
    throw new RangeError(`Caja inválida: ${box}`);
  }
}

/**
 * Caja tras responder (spec 4.3). `null` es una palabra nueva y cuenta como
 * caja 1. Un acierto sube una caja hasta 5; un fallo vuelve a 1.
 */
export function nextBox(currentBox: number | null, isCorrect: boolean): number {
  const box = currentBox ?? min;
  assertBox(box);
  return isCorrect ? Math.min(box + 1, max) : min;
}

/**
 * Fecha del próximo repaso. `box` es la caja nueva (la que devuelve
 * `nextBox`). Acierto: `today + intervalDays[box]`; fallo: mañana.
 */
export function nextReviewOn(
  box: number,
  isCorrect: boolean,
  today: string,
): string {
  assertBox(box);
  return addDays(today, isCorrect ? intervalDays[box] : 1);
}
