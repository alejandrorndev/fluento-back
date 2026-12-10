import type { CefrLevel } from '../common/cefr-level.js';
import { gameConfig, type ExerciseType } from '../common/game.config.js';
import {
  exerciseTypeForBox,
  orderNewWordsByLevel,
  pickDistractors,
  type Random,
  shuffle,
  type WordLike,
} from './exercise.rules.js';
import type { SessionMode } from './study.enums.js';

/** Un ejercicio del plan de la sesión (spec 4.1), guardado en `plan` (JSONB). */
export interface PlanItem {
  exerciseId: string;
  wordId: string;
  type: ExerciseType;
  isNew: boolean;
  isRetry: boolean;
  /**
   * Opciones ya mezcladas; solo en `choice`. `optionId` es opaco (la API
   * solo expone ese id) y `wordId` es la palabra cuyo significado muestra.
   */
  options?: PlanOption[];
  answered: boolean;
}

/** Una opción de un ejercicio `choice`. */
export interface PlanOption {
  optionId: string;
  wordId: string;
}

/** Repaso pendiente: la palabra y su caja actual. */
export interface DueReview<W extends WordLike = WordLike> {
  word: W;
  box: number;
}

export interface BuildPlanInput<W extends WordLike> {
  /** Repasos, ya ordenados y recortados. */
  reviews: DueReview<W>[];
  /** Palabras nuevas, ya elegidas. */
  newWords: W[];
  /** Palabras de donde salen los distractores de `choice`. */
  pool: W[];
  random: Random;
  newId: () => string;
}

export interface NewWordsQuotaInput {
  mode: SessionMode;
  /** Repasos que ya entran en la sesión. */
  reviewCount: number;
  /** Cupo diario de palabras nuevas del usuario. */
  newWordsPerDay: number;
  /** Palabras vistas por primera vez hoy. */
  seenToday: number;
}

/**
 * Cuántas palabras nuevas caben en la sesión. En `daily`, lo que queda del
 * cupo diario; en `extra`, `extraNewWords` sin mirar el cupo. En ambos, el
 * total de la sesión no pasa de `maxExercises`.
 */
export function newWordsQuota({
  mode,
  reviewCount,
  newWordsPerDay,
  seenToday,
}: NewWordsQuotaInput): number {
  const { maxExercises, extraNewWords } = gameConfig.session;
  const wanted =
    mode === 'extra' ? extraNewWords : Math.max(0, newWordsPerDay - seenToday);
  return Math.max(0, Math.min(maxExercises - reviewCount, wanted));
}

/**
 * Elige hasta `count` palabras nuevas (spec 4.1): primero las que cumplen
 * `isPriority` (las palabras propias del usuario, fase 2 corte 7), al azar;
 * después las demás, al azar y luego por preferencia de nivel.
 */
export function selectNewWords<W extends WordLike>(
  candidates: W[],
  userLevel: CefrLevel,
  count: number,
  random: Random,
  isPriority: (word: W) => boolean = () => false,
): W[] {
  if (count <= 0) return [];
  const shuffled = shuffle(candidates, random);
  const priority = shuffled.filter((word) => isPriority(word));
  const rest = shuffled.filter((word) => !isPriority(word));
  return [...priority, ...orderNewWordsByLevel(rest, userLevel)].slice(
    0,
    count,
  );
}

function choiceOptions<W extends WordLike>(
  target: W,
  pool: W[],
  random: Random,
  newId: () => string,
): PlanOption[] {
  const distractors = pickDistractors(
    target,
    pool,
    gameConfig.choice.optionsCount - 1,
    random,
  );
  return shuffle(
    [target, ...distractors].map((word) => ({
      optionId: newId(),
      wordId: word.id,
    })),
    random,
  );
}

export interface BuildExerciseInput<W extends WordLike> {
  word: W;
  /** Caja actual; `null` si la palabra es nueva (se trata como caja 1). */
  box: number | null;
  isNew: boolean;
  /** Palabras de donde salen los distractores de `choice`. */
  pool: W[];
  random: Random;
  newId: () => string;
}

/**
 * Un ejercicio (sin responder) de una palabra: el tipo sale de la caja y, en
 * `choice`, las opciones son el objetivo y sus distractores, mezclados y con
 * ids opacos. Lo usan la sesión de estudio y Supervivencia.
 */
export function buildExercise<W extends WordLike>({
  word,
  box,
  isNew,
  pool,
  random,
  newId,
}: BuildExerciseInput<W>): PlanItem {
  const type = exerciseTypeForBox(box);
  return {
    exerciseId: newId(),
    wordId: word.id,
    type,
    isNew,
    isRetry: false,
    ...(type === 'choice'
      ? { options: choiceOptions(word, pool, random, newId) }
      : {}),
    answered: false,
  };
}

/** Arma el plan: un ejercicio por palabra, mezclados al azar (spec 4.1). */
export function buildPlan<W extends WordLike>({
  reviews,
  newWords,
  pool,
  random,
  newId,
}: BuildPlanInput<W>): PlanItem[] {
  const entries = [
    ...reviews.map(({ word, box }) => ({ word, box, isNew: false })),
    ...newWords.map((word) => ({ word, box: null, isNew: true })),
  ];
  const items = entries.map(({ word, box, isNew }) =>
    buildExercise({ word, box, isNew, pool, random, newId }),
  );
  return shuffle(items, random);
}

/**
 * Reintento de un ejercicio fallado (spec 4.4): misma palabra y tipo, con las
 * mismas opciones en otro orden.
 */
export function buildRetry(
  original: PlanItem,
  random: Random,
  newId: () => string,
): PlanItem {
  return {
    exerciseId: newId(),
    wordId: original.wordId,
    type: original.type,
    isNew: original.isNew,
    isRetry: true,
    ...(original.options ? { options: shuffle(original.options, random) } : {}),
    answered: false,
  };
}
