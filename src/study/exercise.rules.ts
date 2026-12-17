import { CEFR_LEVELS, type CefrLevel } from '../common/cefr-level.js';
import {
  gameConfig,
  type Box,
  type ExerciseType,
} from '../common/game.config.js';
import { blankMarkers, markerText } from '../content/example-text.js';

/** Fuente de azar en [0, 1), como `Math.random`. */
export type Random = () => number;

/** Lo mínimo de una palabra que necesitan las reglas de ejercicios. */
export interface WordLike {
  id: string;
  meaningEs: string;
  partOfSpeech: string;
  cefrLevel: string;
}

/** Tipo de ejercicio según la caja; una palabra nueva (`null`) es caja 1. */
export function exerciseTypeForBox(box: number | null): ExerciseType {
  const key = box ?? gameConfig.boxes.min;
  if (!Number.isInteger(key) || !(key in gameConfig.exerciseTypeByBox)) {
    throw new RangeError(`Caja inválida: ${box}`);
  }
  return gameConfig.exerciseTypeByBox[key as Box];
}

/** Mezcla Fisher–Yates; devuelve un arreglo nuevo sin tocar `items`. */
export function shuffle<T>(items: T[], random: Random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Distractores para un ejercicio `choice` (spec 4.2): primero del mismo tipo
 * de palabra y nivel, luego del mismo tipo de cualquier nivel, luego
 * cualquiera. Nunca incluye al objetivo ni repite un `meaningEs` (ni con el
 * objetivo ni entre sí). Dentro de cada grupo el orden es al azar. Si no hay
 * suficientes candidatos, devuelve menos de `count`.
 */
export function pickDistractors<W extends WordLike>(
  target: WordLike,
  candidates: W[],
  count: number,
  random: Random,
): W[] {
  const sameKindAndLevel: W[] = [];
  const sameKind: W[] = [];
  const rest: W[] = [];
  for (const word of candidates) {
    if (word.id === target.id) continue;
    if (word.partOfSpeech !== target.partOfSpeech) rest.push(word);
    else if (word.cefrLevel === target.cefrLevel) sameKindAndLevel.push(word);
    else sameKind.push(word);
  }

  const usedMeanings = new Set([target.meaningEs]);
  const picked: W[] = [];
  for (const tier of [sameKindAndLevel, sameKind, rest]) {
    for (const word of shuffle(tier, random)) {
      if (picked.length >= count) return picked;
      if (usedMeanings.has(word.meaningEs)) continue;
      usedMeanings.add(word.meaningEs);
      picked.push(word);
    }
  }
  return picked;
}

/** Minúsculas, sin espacios al inicio ni al final y sin espacios repetidos. */
export function normalizeAnswer(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Lo que necesita la corrección de un `write`. */
export interface WrittenWord {
  term: string;
  /** Frase con `{{…}}`; `null` en una palabra propia sin ejemplo. */
  exampleEn: string | null;
}

/**
 * Respuesta esperada de un `write`: el texto dentro de `{{…}}` del ejemplo
 * (puede ser una forma de `term`, p. ej. "postponed"). Sin ejemplo, o sin
 * marcador, es `term`.
 */
export function expectedWrittenAnswer({
  term,
  exampleEn,
}: WrittenWord): string {
  return (exampleEn === null ? null : markerText(exampleEn)) ?? term;
}

/** Frase con el hueco: reemplaza `{{…}}` por `____`. */
export function blankExample(exampleEn: string): string {
  return blankMarkers(exampleEn, '____');
}

/** Consigna de un `write` sin ejemplo: "Escribe en inglés: {meaningEs}". */
export function writeInstruction(meaningEs: string): string {
  return `Escribe en inglés: ${meaningEs}`;
}

/** Compara con la respuesta esperada ignorando mayúsculas y espacios. */
export function isWriteAnswerCorrect(
  given: string,
  word: WrittenWord,
): boolean {
  const expected = normalizeAnswer(expectedWrittenAnswer(word));
  return expected !== '' && normalizeAnswer(given) === expected;
}

/**
 * Ordena las palabras nuevas disponibles por preferencia de nivel (fase 7):
 * primero el nivel del usuario y después los inferiores, del más cercano al
 * más lejano. Las de niveles superiores **se descartan** (las palabras
 * propias, siempre disponibles, se tratan aparte en `selectNewWords`).
 * Estable dentro de cada grupo y no muta la entrada.
 */
export function orderAvailableNewWords<T extends { cefrLevel: string }>(
  words: T[],
  userLevel: CefrLevel,
): T[] {
  const userIndex = CEFR_LEVELS.indexOf(userLevel);
  return words
    .map((word, index) => ({
      word,
      index,
      distance: userIndex - CEFR_LEVELS.indexOf(word.cefrLevel as CefrLevel),
    }))
    .filter(({ distance }) => distance >= 0 && distance <= userIndex)
    .sort((a, b) => a.distance - b.distance || a.index - b.index)
    .map(({ word }) => word);
}
