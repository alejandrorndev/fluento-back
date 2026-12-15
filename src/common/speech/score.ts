/**
 * Puntaje de pronunciación (fase 4, corte 13; spec "Algoritmo de puntaje de
 * pronunciación"). Puro y sin dependencias: el front lo copia tal cual en
 * `src/shared/speech/score.ts` para puntuar en el cliente las opciones de un
 * diálogo. El back es la fuente de verdad: si cambias algo aquí, cámbialo
 * allá, junto con los casos de `score.spec.ts`.
 *
 * Algoritmo:
 * 1. Normalización, palabra por palabra (separadas por espacios): minúsculas,
 *    sin tildes (NFD), apóstrofos tipográficos a `'`, contracciones
 *    expandidas, apóstrofos fuera, todo lo que no sea `a-z0-9` pasa a espacio
 *    y los números enteros del 0 al 20 se escriben en palabras.
 * 2. Alineación por LCS (subsecuencia común más larga) entre los tokens del
 *    objetivo y los de lo que se oyó.
 * 3. Puntaje = tokens emparejados / tokens del objetivo, redondeado a 2
 *    decimales (0 si el objetivo no tiene tokens). Se toma la mejor de las alternativas; en empate, la
 *    primera (la más probable para el navegador).
 * 4. Calidad: `excellent` con 0.9 o más, `good` con 0.6 o más, si no `retry`.
 * 5. `words`: cada palabra del objetivo, tal como se escribió, con `matched`
 *    si todos sus tokens se emparejaron. Las palabras sin tokens (solo
 *    puntuación) no aparecen.
 */

export type PronunciationQuality = 'excellent' | 'good' | 'retry';

/** Umbrales de calidad (proporción de palabras emparejadas). */
export const QUALITY_THRESHOLDS = { excellent: 0.9, good: 0.6 } as const;

export interface ScoredWord {
  /** La palabra del objetivo, tal como se escribió (con su puntuación). */
  word: string;
  matched: boolean;
}

export interface PronunciationScore {
  /** Proporción de tokens del objetivo emparejados, de 0 a 1, con 2 decimales. */
  score: number;
  quality: PronunciationQuality;
  words: ScoredWord[];
  /** La alternativa que dio el mejor puntaje, tal como llegó. */
  transcript: string;
}

const NUMBER_WORDS = [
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

/** Contracciones irregulares: la palabra completa. */
const IRREGULAR_CONTRACTIONS: Record<string, string> = {
  "can't": 'can not',
  cannot: 'can not',
  "won't": 'will not',
};

/** `'s` que es "is" (no posesivo) en estas palabras. */
const IS_CONTRACTIONS = new Set([
  'it',
  'that',
  'what',
  'he',
  'she',
  'there',
  'here',
  'where',
  'who',
  'how',
]);

/** Sufijos regulares, en este orden. */
const SUFFIX_CONTRACTIONS: [string, string][] = [
  ["n't", ' not'],
  ["'re", ' are'],
  ["'m", ' am'],
  ["'ve", ' have'],
  ["'ll", ' will'],
  ["'d", ' would'],
];

function expandContraction(word: string): string {
  const irregular = IRREGULAR_CONTRACTIONS[word];
  if (irregular !== undefined) {
    return irregular;
  }
  for (const [suffix, expansion] of SUFFIX_CONTRACTIONS) {
    if (word.endsWith(suffix) && word.length > suffix.length) {
      return word.slice(0, -suffix.length) + expansion;
    }
  }
  if (word.endsWith("'s")) {
    const base = word.slice(0, -2);
    if (IS_CONTRACTIONS.has(base)) {
      return `${base} is`;
    }
  }
  return word;
}

/** Tokens normalizados de una sola palabra (sin espacios); puede dar 0 o más. */
export function normalizeWord(word: string): string[] {
  const lower = word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’ʼ`´]/g, "'");
  // Fuera la puntuación de los bordes (comas, comillas que envuelven la
  // palabra, etc.) antes de mirar las contracciones.
  const trimmed = lower.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  return expandContraction(trimmed)
    .replace(/'/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((token) => token !== '')
    .map((token) =>
      /^\d+$/.test(token) && Number(token) <= 20
        ? NUMBER_WORDS[Number(token)]
        : token,
    );
}

/** Palabras del texto tal como se escribieron, separadas por espacios. */
function splitWords(text: string): string[] {
  return text.split(/\s+/).filter((word) => word !== '');
}

/** Tokens normalizados de todo el texto. */
export function normalizeText(text: string): string[] {
  return splitWords(text).flatMap(normalizeWord);
}

/**
 * Alinea por LCS: para cada token de `target`, si quedó emparejado con uno de
 * `heard`. Se reconstruye de izquierda a derecha: si los tokens coinciden se
 * emparejan; si no, se avanza en `heard` cuando eso no reduce la LCS y, si
 * no, en `target`. Así, en empate quedan emparejados los primeros tokens del
 * objetivo.
 */
export function alignTokens(
  target: readonly string[],
  heard: readonly string[],
): boolean[] {
  const n = target.length;
  const m = heard.length;
  // lcs[i][j]: LCS de target[i..] y heard[j..].
  const lcs: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] =
        target[i] === heard[j]
          ? lcs[i + 1][j + 1] + 1
          : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const matched = new Array<boolean>(n).fill(false);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (target[i] === heard[j]) {
      matched[i] = true;
      i++;
      j++;
    } else if (lcs[i][j + 1] >= lcs[i + 1][j]) {
      j++;
    } else {
      i++;
    }
  }
  return matched;
}

/** Calidad de un puntaje según `QUALITY_THRESHOLDS`. */
export function qualityFor(score: number): PronunciationQuality {
  if (score >= QUALITY_THRESHOLDS.excellent) return 'excellent';
  if (score >= QUALITY_THRESHOLDS.good) return 'good';
  return 'retry';
}

/** Puntúa una sola alternativa contra el objetivo. */
export function scoreAlternative(
  target: string,
  heard: string,
): PronunciationScore {
  const words = splitWords(target).map((word) => ({
    word,
    tokens: normalizeWord(word),
  }));
  const targetTokens = words.flatMap((entry) => entry.tokens);
  const matched = alignTokens(targetTokens, normalizeText(heard));
  const matchedCount = matched.filter(Boolean).length;
  const score =
    targetTokens.length === 0
      ? 0
      : Math.round((matchedCount / targetTokens.length) * 100) / 100;

  let index = 0;
  const scored: ScoredWord[] = [];
  for (const { word, tokens } of words) {
    if (tokens.length === 0) continue;
    const flags = matched.slice(index, index + tokens.length);
    index += tokens.length;
    scored.push({ word, matched: flags.every(Boolean) });
  }
  return {
    score,
    quality: qualityFor(score),
    words: scored,
    transcript: heard,
  };
}

/**
 * Puntúa lo que oyó el navegador (sus alternativas, la más probable primero)
 * contra el objetivo y devuelve la mejor; en empate, la primera. Sin
 * alternativas, puntaje 0 con `transcript` vacío.
 */
export function scorePronunciation(
  target: string,
  alternatives: readonly string[],
): PronunciationScore {
  let best: PronunciationScore | null = null;
  for (const heard of alternatives) {
    const result = scoreAlternative(target, heard);
    if (!best || result.score > best.score) {
      best = result;
    }
  }
  return best ?? scoreAlternative(target, '');
}
