import { CEFR_LEVELS, type CefrLevel } from '../common/cefr-level.js';
import { addDays } from '../common/clock/local-date.js';
import { gameConfig } from '../common/game.config.js';

/**
 * Volver de la pausa (fase 7, D3): como mucho cuántas palabras que vuelven al
 * subir de nivel se reprograman para un mismo día.
 */
export const RETURNING_WORDS_PER_DAY = 10;

/**
 * Una palabra vuelve con una caja menos si lleva más de este múltiplo del
 * intervalo de su caja de retraso.
 */
export const RETURNING_OVERDUE_FACTOR = 2;

const { min: MIN_BOX, intervalDays } = gameConfig.boxes;

/** Una fila de `user_words` que vuelve de la pausa. */
export interface ReturningWord {
  id: string;
  box: number;
  /** `YYYY-MM-DD`. */
  nextReviewOn: string;
}

/** Nueva caja y nueva fecha de una palabra que vuelve. */
export interface ReturningWordUpdate {
  id: string;
  box: number;
  nextReviewOn: string;
}

function rank(level: CefrLevel): number {
  return CEFR_LEVELS.indexOf(level);
}

/**
 * Niveles que dejan de estar en pausa al pasar de `from` a `to`. "En pausa"
 * son las palabras empezadas dos o más niveles por encima del usuario: las
 * del nivel reto (`challengeLevel`) siguen en el repaso. Por eso vuelven los
 * niveles de `(challengeLevel(from), challengeLevel(to)]`. Vacío si no sube.
 */
export function unpausedLevels(from: CefrLevel, to: CefrLevel): CefrLevel[] {
  return CEFR_LEVELS.slice(rank(from) + 2, rank(to) + 2);
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function toUtcDays(date: string): number {
  if (!ISO_DATE.test(date)) {
    throw new RangeError(`Fecha inválida: ${date}`);
  }
  return Date.parse(`${date}T00:00:00Z`) / 86_400_000;
}

/** Días de `from` a `to` (`YYYY-MM-DD`); negativo si `to` es anterior. */
export function daysBetween(from: string, to: string): number {
  return Math.round(toUtcDays(to) - toUtcDays(from));
}

/**
 * Caja con la que vuelve una palabra: una menos (mínimo 1) si su retraso
 * supera `RETURNING_OVERDUE_FACTOR` veces el intervalo de su caja.
 */
export function returningBox(box: number, daysOverdue: number): number {
  const interval = intervalDays[box as keyof typeof intervalDays];
  if (interval === undefined) {
    throw new RangeError(`Caja inválida: ${box}`);
  }
  return daysOverdue > RETURNING_OVERDUE_FACTOR * interval
    ? Math.max(box - 1, MIN_BOX)
    : box;
}

/**
 * Reparte las palabras que vuelven de la pausa (D3). Solo cuentan las
 * vencidas (`nextReviewOn <= today`); las demás siguen con su fecha. Las
 * vencidas se ordenan de la más atrasada a la menos (a igual fecha, por id) y
 * se reprograman desde hoy, como mucho `perDay` por día. Cada una puede bajar
 * una caja (`returningBox`).
 */
export function rescheduleReturningWords(
  words: readonly ReturningWord[],
  today: string,
  perDay: number = RETURNING_WORDS_PER_DAY,
): ReturningWordUpdate[] {
  if (!Number.isInteger(perDay) || perDay < 1) {
    throw new RangeError(`Palabras por día inválidas: ${perDay}`);
  }
  return words
    .map((word) => ({ word, overdue: daysBetween(word.nextReviewOn, today) }))
    .filter(({ overdue }) => overdue >= 0)
    .sort(
      (a, b) =>
        b.overdue - a.overdue ||
        (a.word.id < b.word.id ? -1 : a.word.id > b.word.id ? 1 : 0),
    )
    .map(({ word, overdue }, index) => ({
      id: word.id,
      box: returningBox(word.box, overdue),
      nextReviewOn: addDays(today, Math.floor(index / perDay)),
    }));
}
