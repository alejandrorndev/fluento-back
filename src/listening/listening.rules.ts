import type { CefrLevel } from '../common/cefr-level.js';
import { gameConfig } from '../common/game.config.js';
import { levenshtein } from '../common/speech/levenshtein.js';
import { stripMarkers } from '../content/example-text.js';
import { type Random, shuffle } from '../study/exercise.rules.js';
import type { ListeningItemType } from './listening.enums.js';
import type {
  ListeningItemState,
  ListeningWord,
  StartedListeningWord,
} from './listening.types.js';

export type ListeningConfig = {
  readonly [K in keyof typeof gameConfig.listening]: number;
};

// ---------------------------------------------------------------------------
// Normalización y comparación del dictado
// ---------------------------------------------------------------------------

const NUMBERS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
  'twenty',
];

/** Contracciones expandidas, en orden (las irregulares primero). */
const CONTRACTIONS: [RegExp, string][] = [
  [/\bcan't\b/g, 'can not'],
  [/\bcannot\b/g, 'can not'],
  [/\bwon't\b/g, 'will not'],
  [/\bshan't\b/g, 'shall not'],
  [/\blet's\b/g, 'let us'],
  [/\b(it|that|what|he|she|there|here|who|where|how)'s\b/g, '$1 is'],
  [/n't\b/g, ' not'],
  [/'re\b/g, ' are'],
  [/'m\b/g, ' am'],
  [/'ll\b/g, ' will'],
  [/'ve\b/g, ' have'],
  [/'d\b/g, ' would'],
];

/**
 * Texto comparable: minúsculas, contracciones expandidas, sin apóstrofos ni
 * puntuación (un guion separa palabras), los números del 0 al 20 como
 * palabras y un solo espacio entre palabras.
 */
export function normalizeListeningText(text: string): string {
  let result = text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[’‘`´]/g, "'");
  for (const [pattern, replacement] of CONTRACTIONS) {
    result = result.replace(pattern, replacement);
  }
  return result
    .replace(/'/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((token) => token !== '')
    .map((token) =>
      /^\d+$/.test(token) && Number(token) <= 20
        ? NUMBERS[Number(token)]
        : token,
    )
    .join(' ');
}

export interface DictationGrade {
  correct: boolean;
  /** Correcto con pequeños errores (dentro de la tolerancia). */
  almost: boolean;
  /** Vacío ("No lo entendí"): no es correcto, pero tampoco un fallo. */
  skipped: boolean;
}

/**
 * Califica un dictado: se comparan los textos normalizados. Igual es
 * correcto; con una distancia de Levenshtein de hasta 1 por cada
 * `typoCharsPerEdit` caracteres del esperado es `almost` (cuenta como
 * correcto). Vacío (o solo espacios) es `skipped`: "No lo entendí", ni
 * correcto ni fallo.
 */
export function gradeDictation(
  given: string,
  expected: string,
  config: ListeningConfig = gameConfig.listening,
): DictationGrade {
  if (given.trim() === '') {
    return { correct: false, almost: false, skipped: true };
  }
  const target = normalizeListeningText(expected);
  const answer = normalizeListeningText(given);
  const wrong = { correct: false, almost: false, skipped: false };
  if (answer === '' || target === '') return wrong;
  if (answer === target)
    return { correct: true, almost: false, skipped: false };
  const allowed = Math.floor(target.length / config.typoCharsPerEdit);
  const distance = levenshtein(answer, target);
  return distance <= allowed
    ? { correct: true, almost: true, skipped: false }
    : wrong;
}

// ---------------------------------------------------------------------------
// Puntos
// ---------------------------------------------------------------------------

/** Puntos de un ítem: 5 por `choose` y 8 por `dictation` correctos. */
export function pointsForItem(
  type: ListeningItemType,
  correct: boolean,
  config: ListeningConfig = gameConfig.listening,
): number {
  if (!correct) return 0;
  return type === 'choose' ? config.pointsChoose : config.pointsDictation;
}

/** La sesión es perfecta si acertó todos sus ítems (y tiene alguno). */
export function isPerfect(correct: number, total: number): boolean {
  return total > 0 && correct === total;
}

/** Bono de sesión perfecta. */
export function perfectBonus(
  perfect: boolean,
  config: ListeningConfig = gameConfig.listening,
): number {
  return perfect ? config.perfectBonus : 0;
}

/** Resumen de los ítems de una sesión. */
export interface ListeningTally {
  correct: number;
  total: number;
  answered: number;
  chooseCorrect: number;
  chooseTotal: number;
  dictationCorrect: number;
  dictationTotal: number;
  almostCount: number;
  /** Dictados saltados con "No lo entendí": ni aciertos ni fallos. */
  skipped: number;
  /** Ítems fallados: ni correctos ni saltados (los no respondidos cuentan). */
  wrong: number;
  /** Puntos de los ítems, sin el bono. */
  points: number;
}

/**
 * Cuenta los ítems; los no respondidos cuentan como incorrectos y los
 * saltados ("No lo entendí") no son ni aciertos ni fallos.
 */
export function tallyItems(
  items: readonly Pick<ListeningItemState, 'type' | 'answer'>[],
): ListeningTally {
  const tally: ListeningTally = {
    correct: 0,
    total: items.length,
    answered: 0,
    chooseCorrect: 0,
    chooseTotal: 0,
    dictationCorrect: 0,
    dictationTotal: 0,
    almostCount: 0,
    skipped: 0,
    wrong: 0,
    points: 0,
  };
  for (const item of items) {
    const correct = item.answer?.correct ?? false;
    if (item.type === 'choose') {
      tally.chooseTotal += 1;
      tally.chooseCorrect += correct ? 1 : 0;
    } else {
      tally.dictationTotal += 1;
      tally.dictationCorrect += correct ? 1 : 0;
    }
    if (item.answer) tally.answered += 1;
    tally.correct += correct ? 1 : 0;
    tally.almostCount += item.answer?.almost ? 1 : 0;
    const skipped = item.answer?.skipped ?? false;
    tally.skipped += skipped ? 1 : 0;
    tally.wrong += !correct && !skipped ? 1 : 0;
    tally.points += item.answer?.points ?? 0;
  }
  return tally;
}

// ---------------------------------------------------------------------------
// Generación de ítems
// ---------------------------------------------------------------------------

/** Opciones de un ítem `choose` (incluida la correcta). */
export const LISTENING_OPTIONS = gameConfig.choice.optionsCount;

/** Cantidad de palabras de una frase (separadas por espacios). */
function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Lo que se reproduce en un `dictation`: la frase de ejemplo (sin marcadores)
 * si tiene a lo sumo `dictationMaxWords` palabras; si no, el término.
 */
export function dictationAudioText(
  word: Pick<ListeningWord, 'term' | 'exampleEn'>,
  config: ListeningConfig = gameConfig.listening,
): string {
  if (word.exampleEn) {
    const sentence = stripMarkers(word.exampleEn).trim();
    if (sentence !== '' && wordCount(sentence) <= config.dictationMaxWords) {
      return sentence;
    }
  }
  return word.term;
}

/** Clave para no repetir términos: el término normalizado. */
const termKey = (word: Pick<ListeningWord, 'term'>) =>
  normalizeListeningText(word.term);

/**
 * Palabras de la sesión, sin repetir término normalizado: primero las
 * empezadas con repaso pendiente, luego las demás empezadas (al azar dentro
 * de cada grupo) y, si faltan, las del seed del nivel del usuario que aún no
 * empezó, al azar. `words` son las palabras disponibles para el usuario (su
 * nivel e inferiores, y las propias; fase 7) más las empezadas del nivel reto
 * (como en el repaso): las empezadas que no están en la lista (pausadas) se
 * descartan, y las nuevas solo salen del nivel del usuario. `null` si no
 * llegan a `count`.
 */
export function selectListeningWords<W extends ListeningWord>(input: {
  started: readonly StartedListeningWord[];
  words: readonly W[];
  userLevel: CefrLevel;
  count: number;
  random: Random;
}): W[] | null {
  const { started, words, userLevel, count, random } = input;
  const byId = new Map(words.map((word) => [word.id, word]));
  const startedIds = new Set(started.map((row) => row.wordId));
  const due = started.filter((row) => row.due).map((row) => row.wordId);
  const notDue = started.filter((row) => !row.due).map((row) => row.wordId);
  const fresh = shuffle(
    words.filter(
      (word) =>
        !startedIds.has(word.id) &&
        word.source === 'seed' &&
        word.cefrLevel === userLevel,
    ),
    random,
  );
  const candidates = [...shuffle(due, random), ...shuffle(notDue, random)]
    .map((id) => byId.get(id))
    .filter((word): word is W => word !== undefined)
    .concat(fresh);

  const picked: W[] = [];
  const terms = new Set<string>();
  for (const word of candidates) {
    if (picked.length >= count) break;
    const key = termKey(word);
    if (key === '' || terms.has(key)) continue;
    terms.add(key);
    picked.push(word);
  }
  return picked.length >= count ? picked : null;
}

/**
 * Términos distractores para un `choose`, con texto normalizado distinto del
 * objetivo y entre sí: primero del mismo nivel y tema, luego del mismo nivel
 * y, si no alcanzan, de cualquiera; al azar dentro de cada grupo. Menos de
 * `count` si no hay suficientes.
 */
export function pickTermDistractors<W extends ListeningWord>(
  target: ListeningWord,
  words: readonly W[],
  count: number,
  random: Random,
): W[] {
  const sameTopic: W[] = [];
  const sameLevel: W[] = [];
  const rest: W[] = [];
  for (const word of words) {
    if (word.id === target.id) continue;
    if (word.cefrLevel !== target.cefrLevel) rest.push(word);
    else if (word.topicId === target.topicId) sameTopic.push(word);
    else sameLevel.push(word);
  }
  const used = new Set([termKey(target)]);
  const picked: W[] = [];
  for (const group of [sameTopic, sameLevel, rest]) {
    for (const word of shuffle(group, random)) {
      if (picked.length >= count) return picked;
      const key = termKey(word);
      if (key === '' || used.has(key)) continue;
      used.add(key);
      picked.push(word);
    }
  }
  return picked;
}

/** Tipos de los ítems: `chooseItems` y `dictationItems`, barajados. */
export function itemTypes(
  random: Random,
  config: ListeningConfig = gameConfig.listening,
): ListeningItemType[] {
  const types: ListeningItemType[] = [
    ...Array.from({ length: config.chooseItems }, () => 'choose' as const),
    ...Array.from(
      { length: config.dictationItems },
      () => 'dictation' as const,
    ),
  ];
  return shuffle(types, random);
}

/**
 * Los ítems de una sesión nueva, o `null` si no hay `items` palabras
 * (409 `LISTENING_NOT_ENOUGH_WORDS`).
 */
export function buildListeningItems(input: {
  started: readonly StartedListeningWord[];
  words: readonly ListeningWord[];
  userLevel: CefrLevel;
  random: Random;
  newId: () => string;
  config?: ListeningConfig;
}): ListeningItemState[] | null {
  const { words, random, newId, config = gameConfig.listening } = input;
  const types = itemTypes(random, config);
  const picked = selectListeningWords({ ...input, count: types.length });
  if (!picked) return null;
  return picked.map((word, index): ListeningItemState => {
    const type = types[index];
    const base = {
      id: newId(),
      type,
      wordId: word.id,
      term: word.term,
      meaningEs: word.meaningEs,
      answer: null,
    };
    if (type === 'dictation') {
      return {
        ...base,
        audioText: dictationAudioText(word, config),
        options: [],
      };
    }
    const distractors = pickTermDistractors(
      word,
      words,
      LISTENING_OPTIONS - 1,
      random,
    );
    const options = shuffle(
      [
        { id: newId(), text: word.term, correct: true },
        ...distractors.map((d) => ({
          id: newId(),
          text: d.term,
          correct: false,
        })),
      ],
      random,
    );
    return { ...base, audioText: word.term, options };
  });
}
