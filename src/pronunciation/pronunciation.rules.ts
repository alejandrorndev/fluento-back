import { CEFR_LEVELS, type CefrLevel } from '../common/cefr-level.js';
import { gameConfig } from '../common/game.config.js';
import {
  normalizeText,
  type PronunciationQuality,
  type PronunciationScore,
} from '../common/speech/score.js';
import { shuffle, type Random } from '../study/exercise.rules.js';
import type { PronunciationItemKind } from './pronunciation.enums.js';
import type {
  PronunciationItemSource,
  PronunciationItemState,
} from './pronunciation.types.js';

/**
 * Reglas puras de Pronunciar (fase 4, corte 13). No dependen de Nest ni de la
 * base.
 */

export type PronunciationConfig = typeof gameConfig.pronunciation;

/** Algo que se puede practicar, con el nivel del que sale. */
export interface PronunciationCandidate {
  textEn: string;
  textEs: string | null;
  cefrLevel: CefrLevel;
  source: PronunciationItemSource;
}

/**
 * Prioridad de un nivel para el usuario: 0 su nivel, luego los inferiores del
 * más cercano al más lejano. Los superiores no están disponibles (fase 7,
 * corte 7.1): `null`, y nunca se eligen.
 */
function levelPriority(candidate: CefrLevel, user: CefrLevel): number | null {
  const diff = CEFR_LEVELS.indexOf(candidate) - CEFR_LEVELS.indexOf(user);
  return diff <= 0 ? -diff : null;
}

/** `true` si el texto sirve como frase: de 3 a 8 palabras normalizadas. */
export function isPhraseCandidate(
  text: string,
  config: PronunciationConfig = gameConfig.pronunciation,
): boolean {
  const tokens = normalizeText(text).length;
  return tokens >= config.phraseMinWords && tokens <= config.phraseMaxWords;
}

/** Clave para comparar textos: sus tokens normalizados. */
export function textKey(text: string): string {
  return normalizeText(text).join(' ');
}

/**
 * Elige hasta `count` candidatos: primero los del nivel del usuario y luego
 * los del nivel inmediatamente inferior (y los siguientes hacia abajo); al
 * azar dentro de cada nivel. Nunca los de niveles superiores (fase 7: solo
 * contenido `available`). No repite textos
 * (comparados ya normalizados) ni los de `exclude`, y descarta los vacíos.
 */
export function pickCandidates(
  candidates: readonly PronunciationCandidate[],
  level: CefrLevel,
  count: number,
  random: Random,
  exclude: ReadonlySet<string> = new Set(),
): PronunciationCandidate[] {
  const byPriority = new Map<number, PronunciationCandidate[]>();
  for (const candidate of candidates) {
    const priority = levelPriority(candidate.cefrLevel, level);
    if (priority === null) continue;
    byPriority.set(priority, [...(byPriority.get(priority) ?? []), candidate]);
  }
  const ordered = [...byPriority.keys()]
    .sort((a, b) => a - b)
    .flatMap((priority) => shuffle(byPriority.get(priority)!, random));

  const seen = new Set(exclude);
  const picked: PronunciationCandidate[] = [];
  for (const candidate of ordered) {
    if (picked.length >= count) break;
    const key = textKey(candidate.textEn);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    picked.push(candidate);
  }
  return picked;
}

/**
 * Los ítems de una sesión nueva: `words` palabras y luego `phrases` frases
 * (de 3 a 8 palabras), sin repetir textos. Si falta contenido del nivel, se
 * completa con el inferior (nunca con el superior); si falta del todo, la
 * sesión tiene menos ítems.
 */
export function pickItems(
  input: {
    words: readonly PronunciationCandidate[];
    phrases: readonly PronunciationCandidate[];
    level: CefrLevel;
    random: Random;
    newId: () => string;
  },
  config: PronunciationConfig = gameConfig.pronunciation,
): PronunciationItemState[] {
  const words = pickCandidates(
    input.words,
    input.level,
    config.words,
    input.random,
  );
  const phrases = pickCandidates(
    input.phrases.filter((candidate) =>
      isPhraseCandidate(candidate.textEn, config),
    ),
    input.level,
    config.phrases,
    input.random,
    new Set(words.map((word) => textKey(word.textEn))),
  );
  const item = (
    kind: PronunciationItemKind,
    candidate: PronunciationCandidate,
  ): PronunciationItemState => ({
    itemId: input.newId(),
    kind,
    textEn: candidate.textEn,
    textEs: candidate.textEs,
    source: candidate.source,
    attempts: [],
    bestScore: null,
    bestQuality: null,
    bestWords: null,
    skipped: false,
    awards: [],
  });
  return [
    ...words.map((candidate) => item('word', candidate)),
    ...phrases.map((candidate) => item('phrase', candidate)),
  ];
}

/** Intentos que le quedan al ítem (0 si se saltó). */
export function attemptsLeft(
  item: PronunciationItemState,
  config: PronunciationConfig = gameConfig.pronunciation,
): number {
  return item.skipped
    ? 0
    : Math.max(0, config.maxAttempts - item.attempts.length);
}

/**
 * Agrega un intento al ítem. Se queda con el mejor: el nuevo reemplaza al
 * anterior solo si su puntaje es mayor (un empate no lo reemplaza).
 */
export function applyAttempt(
  item: PronunciationItemState,
  result: PronunciationScore,
): PronunciationItemState {
  const better = item.bestScore === null || result.score > item.bestScore;
  return {
    ...item,
    attempts: [
      ...item.attempts,
      {
        score: result.score,
        quality: result.quality,
        transcript: result.transcript,
      },
    ],
    ...(better
      ? {
          bestScore: result.score,
          bestQuality: result.quality,
          bestWords: result.words,
        }
      : {}),
  };
}

/** Puntos de un ítem según su mejor calidad. */
export function itemPoints(
  quality: PronunciationQuality | null,
  config: PronunciationConfig = gameConfig.pronunciation,
): number {
  if (quality === 'excellent') return config.pointsExcellent;
  if (quality === 'good') return config.pointsGood;
  return 0;
}

export interface SessionTally {
  excellent: number;
  good: number;
  retry: number;
  /** Ítems sin ningún intento (saltados o no). */
  skipped: number;
  /** Puntos antes del tope diario. */
  pointsEarned: number;
}

/**
 * Cuenta los ítems por mejor calidad (los cuatro conteos suman el total) y
 * suma sus puntos.
 */
export function tallySession(
  items: readonly PronunciationItemState[],
  config: PronunciationConfig = gameConfig.pronunciation,
): SessionTally {
  const count = (quality: PronunciationQuality) =>
    items.filter((item) => item.bestQuality === quality).length;
  return {
    excellent: count('excellent'),
    good: count('good'),
    retry: count('retry'),
    skipped: items.filter((item) => item.bestQuality === null).length,
    pointsEarned: items.reduce(
      (sum, item) => sum + itemPoints(item.bestQuality, config),
      0,
    ),
  };
}

/**
 * Puntos que acredita un intento (corte 5.1): la primera vez que el ítem se
 * puntúa, lo que vale su calidad; si después sube su mejor calidad, solo la
 * diferencia. Una calidad igual o peor no acredita nada, así que la misma
 * calidad nunca se paga dos veces. Con el tope diario aplicado.
 */
export function attemptAward(
  previous: PronunciationQuality | null,
  next: PronunciationQuality | null,
  awardedToday: number,
  config: PronunciationConfig = gameConfig.pronunciation,
): { awarded: number; capReached: boolean } {
  const delta = itemPoints(next, config) - itemPoints(previous, config);
  return cappedPoints(delta, awardedToday, config);
}

/**
 * Aplica el tope diario: se otorga `min(earned, cap − awardedToday)`.
 * `capReached` si, tras otorgarlos, lo de hoy llega al tope.
 */
export function cappedPoints(
  earned: number,
  awardedToday: number,
  config: PronunciationConfig = gameConfig.pronunciation,
): { awarded: number; capReached: boolean } {
  const room = Math.max(0, config.dailyPointsCap - awardedToday);
  const awarded = Math.min(Math.max(0, earned), room);
  return {
    awarded,
    capReached: awardedToday + awarded >= config.dailyPointsCap,
  };
}
