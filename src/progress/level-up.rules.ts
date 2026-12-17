import type { CefrLevel, SelectableCefrLevel } from '../common/cefr-level.js';
import { nextSelectableLevel } from '../common/level-window.js';

/** Umbrales de la sugerencia de subir de nivel (fase 7, D5). */
export const LEVEL_UP = {
  /** Porcentaje mínimo de palabras del seed del nivel consolidadas. */
  masteryPercent: 80,
  /** Caja desde la que una palabra cuenta como consolidada. */
  consolidatedBox: 3,
  /** Días que se oculta la sugerencia tras un "Ahora no". */
  dismissDays: 7,
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Datos del usuario en su nivel actual, ya leídos de la base. */
export interface LevelUpInput {
  userLevel: CefrLevel;
  /** Palabras del seed (no las propias) del nivel del usuario. */
  seedWordsAtLevel: number;
  /** De esas, las que el usuario tiene en caja >= `LEVEL_UP.consolidatedBox`. */
  consolidatedAtLevel: number;
  /** Lecciones de gramática del nivel del usuario. */
  grammarAtLevel: number;
  /** De esas, las aprobadas por el usuario. */
  grammarPassedAtLevel: number;
  /** Último "Ahora no"; null si nunca la descartó. */
  dismissedAt: Date | null;
  now: Date;
  /**
   * Si el usuario eligió su nivel. No cambia nada: el umbral es objetivo y
   * también se sugiere a quien conserva el nivel por defecto.
   */
  levelChosen: boolean;
}

export interface LevelUpSuggestion {
  nextLevel: SelectableCefrLevel;
  reason: 'mastery';
}

/**
 * Sugerencia de subir de nivel (D5). Una sola condición: al menos el 80 % de
 * las palabras del seed de su nivel consolidadas (caja >= 3) y toda la
 * gramática del nivel aprobada (o el nivel no tiene gramática). Nunca si no
 * hay un nivel seleccionable por encima (B2) ni durante los 7 días siguientes
 * a un "Ahora no". Haber visto todo no basta: eso es `today.levelExhausted`.
 */
export function levelUpSuggestion(
  input: LevelUpInput,
): LevelUpSuggestion | null {
  const nextLevel = nextSelectableLevel(input.userLevel);
  if (!nextLevel) return null;
  if (
    input.dismissedAt &&
    input.now.getTime() - input.dismissedAt.getTime() <
      LEVEL_UP.dismissDays * DAY_MS
  ) {
    return null;
  }
  if (input.seedWordsAtLevel <= 0) return null;
  const mastered =
    input.consolidatedAtLevel * 100 >=
    LEVEL_UP.masteryPercent * input.seedWordsAtLevel;
  const grammarDone =
    input.grammarAtLevel === 0 ||
    input.grammarPassedAtLevel >= input.grammarAtLevel;
  return mastered && grammarDone ? { nextLevel, reason: 'mastery' } : null;
}

/** Peso de la gramática en `levelProgress.percent` (el resto, palabras). */
export const LEVEL_PROGRESS = { grammarWeight: 0.25 } as const;

/** Avance hacia la sugerencia de subir de nivel (inicio H). */
export interface LevelProgress {
  /** Nivel al que se subiría; null si no hay uno seleccionable por encima. */
  nextLevel: SelectableCefrLevel | null;
  /** 0–100, entero; 100 solo si se cumple la condición de `levelUpSuggestion`. */
  percent: number;
  /** Palabras del seed del nivel en caja >= `LEVEL_UP.consolidatedBox`. */
  consolidated: number;
  /** Palabras consolidadas que pide el umbral: `ceil(80 % × seed del nivel)`. */
  required: number;
  grammarPassed: number;
  grammarTotal: number;
}

/** Datos del nivel actual que comparten la sugerencia y el avance. */
export type LevelProgressInput = Pick<
  LevelUpInput,
  | 'userLevel'
  | 'seedWordsAtLevel'
  | 'consolidatedAtLevel'
  | 'grammarAtLevel'
  | 'grammarPassedAtLevel'
>;

/** Avance vacío: sin nivel por encima (B2 o más) no se consulta nada. */
export const NO_LEVEL_PROGRESS: LevelProgress = {
  nextLevel: null,
  percent: 0,
  consolidated: 0,
  required: 0,
  grammarPassed: 0,
  grammarTotal: 0,
};

/**
 * Avance hacia la misma condición de `levelUpSuggestion` (sin mirar el
 * "Ahora no"):
 *
 * - palabras: `min(1, consolidated / required)`, con
 *   `required = ceil(masteryPercent % × seedWordsAtLevel)` (0 si el nivel no
 *   tiene palabras del seed: la condición no se puede cumplir y cuenta 0);
 * - gramática: `grammarPassed / grammarTotal` (1 si el nivel no tiene);
 * - `percent = floor(100 × ((1 − w) × palabras + w × gramática))`, con
 *   `w = LEVEL_PROGRESS.grammarWeight` (0,25) si el nivel tiene gramática y
 *   `w = 0` si no. Con `floor`, 100 solo cuando ambas partes están completas.
 */
export function levelProgress(input: LevelProgressInput): LevelProgress {
  const nextLevel = nextSelectableLevel(input.userLevel);
  if (!nextLevel) return NO_LEVEL_PROGRESS;
  const seed = Math.max(0, input.seedWordsAtLevel);
  const required = Math.ceil((LEVEL_UP.masteryPercent * seed) / 100);
  const consolidated = Math.max(0, input.consolidatedAtLevel);
  const words = required > 0 ? Math.min(1, consolidated / required) : 0;
  const grammarTotal = Math.max(0, input.grammarAtLevel);
  const grammarPassed = Math.min(
    Math.max(0, input.grammarPassedAtLevel),
    grammarTotal,
  );
  const weight = grammarTotal > 0 ? LEVEL_PROGRESS.grammarWeight : 0;
  const grammar = grammarTotal > 0 ? grammarPassed / grammarTotal : 1;
  const percent = Math.floor(100 * ((1 - weight) * words + weight * grammar));
  return {
    nextLevel,
    percent: Math.min(100, Math.max(0, percent)),
    consolidated,
    required,
    grammarPassed,
    grammarTotal,
  };
}
