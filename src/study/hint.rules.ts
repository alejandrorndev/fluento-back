import { gameConfig } from '../common/game.config.js';
import type { PlanItem } from './session-plan.js';

/**
 * Pistas de los ejercicios de palabras (sesión de estudio y Supervivencia).
 * El back solo da el material; el front decide cuándo mostrarla (tras
 * `gameConfig.hints.sessionMistakesThreshold` fallos en la sesión). Todo se
 * deriva del ejercicio guardado y de la palabra, sin guardar nada nuevo: los
 * ejercicios creados antes de existir las pistas también la tienen, y es la
 * misma al recargar o reanudar.
 */

/** Pista de un `choice`: opciones incorrectas que el front puede tachar. */
export interface ChoiceHint {
  eliminatedOptionIds: string[];
}

/** Pista de un `write`, calculada sobre la respuesta esperada. */
export interface WriteHint {
  /** Primer carácter de la respuesta; `null` si la respuesta tiene uno solo. */
  firstLetter: string | null;
  /** Caracteres de la respuesta sin contar espacios. */
  length: number;
  /** Palabras de la respuesta (separadas por espacios). */
  wordCount: number;
  /** Caracteres de cada palabra, en orden. */
  wordLengths: number[];
  /** Traducción del ejemplo; `null` si no hay o si contiene la respuesta. */
  exampleEs: string | null;
}

/** Opciones que tacha la pista de un `choice`. */
const ELIMINATED_OPTIONS = 2;

/** Hash FNV-1a de 32 bits: estable entre procesos y versiones. */
function stableHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/**
 * Pista de un `choice`: hasta 2 opciones incorrectas, nunca la correcta.
 * Siempre deja al menos una incorrecta (con 4 opciones, tacha exactamente 2).
 * La elección depende solo de los ids opacos de las opciones (orden por su
 * hash), así que no cambia al recargar y un reintento —que conserva las
 * mismas opciones en otro orden— tacha las mismas.
 */
export function choiceHint(
  item: Pick<PlanItem, 'wordId' | 'options'>,
): ChoiceHint {
  const wrong = (item.options ?? []).filter(
    (option) => option.wordId !== item.wordId,
  );
  const count = Math.max(0, Math.min(ELIMINATED_OPTIONS, wrong.length - 1));
  const eliminatedOptionIds = wrong
    .map(({ optionId }) => ({ optionId, hash: stableHash(optionId) }))
    .sort(
      (a, b) =>
        a.hash - b.hash ||
        (a.optionId < b.optionId ? -1 : a.optionId > b.optionId ? 1 : 0),
    )
    .slice(0, count)
    .map(({ optionId }) => optionId);
  return { eliminatedOptionIds };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * `true` si `text` contiene `answer` como palabra suelta (sin distinguir
 * mayúsculas ni espacios repetidos).
 */
export function containsAnswer(text: string, answer: string): boolean {
  const words = answer.trim().split(/\s+/).filter(Boolean).map(escapeRegExp);
  if (words.length === 0) return false;
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${words.join('\\s+')}(?![\\p{L}\\p{N}])`,
    'iu',
  ).test(text);
}

/**
 * Pista de un `write` sobre la respuesta esperada (`expectedWrittenAnswer`).
 * Para una respuesta de varias palabras ("give up"), `length` cuenta solo los
 * caracteres (6) y `wordLengths` da el largo de cada una ([4, 2]). En una
 * respuesta de un solo carácter (p. ej. "I") no se da la primera letra, que
 * sería la respuesta. `exampleEs` se omite si contiene la respuesta.
 */
export function writeHint(
  expectedAnswer: string,
  exampleEs: string | null,
): WriteHint {
  const words = expectedAnswer.trim().split(/\s+/).filter(Boolean);
  const wordLengths = words.map((word) => [...word].length);
  const length = wordLengths.reduce((sum, n) => sum + n, 0);
  const first = words.length > 0 ? [...words[0]][0] : null;
  return {
    firstLetter: length > 1 ? first : null,
    length,
    wordCount: words.length,
    wordLengths,
    exampleEs:
      exampleEs === null || containsAnswer(exampleEs, expectedAnswer)
        ? null
        : exampleEs,
  };
}

/**
 * `true` si la palabra cuesta lo bastante como para sugerir la pista: su
 * `user_words.wrongCount` llega a `gameConfig.hints.wordWrongCountThreshold`.
 * Una palabra sin fila (nueva) da `false`.
 */
export function needsHint(wrongCount: number | undefined): boolean {
  return (wrongCount ?? 0) >= gameConfig.hints.wordWrongCountThreshold;
}
