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
