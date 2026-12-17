import type { CefrLevel } from '../common/cefr-level.js';
import type {
  PlacementClientItem,
  PlacementItemKey,
  PlacementLevelScore,
  PlacementSkillScore,
  PlacementSuggestion,
} from './placement.rules.js';
import type { PlacementLevel } from './placement.enums.js';

/** Estado de un intento: abierto en la etapa 1 o 2, terminado o abandonado. */
export const PLACEMENT_ATTEMPT_STATUSES = [
  'stage1',
  'stage2',
  'finished',
  'abandoned',
] as const;
export type PlacementAttemptStatus =
  (typeof PLACEMENT_ATTEMPT_STATUSES)[number];

/** Estados con el intento abierto (índice único parcial). */
export const OPEN_PLACEMENT_STATUSES = ['stage1', 'stage2'] as const;

/** Qué hizo el usuario con el resultado. */
export const PLACEMENT_APPLIED = ['accepted', 'declined'] as const;
export type PlacementApplied = (typeof PLACEMENT_APPLIED)[number];

/** Ítems servidos al cliente, por etapa (`stage2` nulo hasta enrutar). */
export interface PlacementAttemptItems {
  stage1: PlacementClientItem[];
  stage2: PlacementClientItem[] | null;
}

/** Clave de corrección por etapa: nunca se envía al cliente. */
export interface PlacementAttemptKey {
  stage1: Record<string, PlacementItemKey>;
  stage2: Record<string, PlacementItemKey> | null;
}

/** Resultado guardado al terminar (`placement_attempts.result`). */
export interface PlacementAttemptResult {
  level: PlacementLevel;
  /** "B2 o superior" si aprobó el tope del bloque alto; si no, el nivel. */
  label: string;
  capped: boolean;
  perLevel: PlacementLevelScore[];
  perSkill: PlacementSkillScore[];
  listeningIncluded: boolean;
  /** Nivel del usuario al terminar, con el que se calculó `suggestion`. */
  currentLevel: CefrLevel;
  suggestion: PlacementSuggestion;
}
