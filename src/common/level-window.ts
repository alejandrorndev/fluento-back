import {
  CEFR_LEVELS,
  type CefrLevel,
  SELECTABLE_CEFR_LEVELS,
  type SelectableCefrLevel,
} from './cefr-level.js';
import type { WordSource } from '../content/content.enums.js';

/**
 * Estado de un contenido según el nivel del usuario (fase 7, Parte A):
 *
 * - `available`: de su nivel o inferior; se estudia con normalidad;
 * - `challenge`: un nivel por encima; se ofrece como reto opcional;
 * - `locked`: dos o más niveles por encima; se ve con candado.
 */
export const LEVEL_STATES = ['available', 'challenge', 'locked'] as const;

export type LevelState = (typeof LEVEL_STATES)[number];

function rank(level: CefrLevel): number {
  return CEFR_LEVELS.indexOf(level);
}

/** Estado de un contenido de nivel `itemLevel` para un usuario de `userLevel`. */
export function levelWindow(
  userLevel: CefrLevel,
  itemLevel: CefrLevel,
): LevelState {
  const distance = rank(itemLevel) - rank(userLevel);
  if (distance <= 0) return 'available';
  if (distance === 1) return 'challenge';
  return 'locked';
}

/** Niveles disponibles: el del usuario y todos los inferiores (de A1 hacia arriba). */
export function availableLevels(userLevel: CefrLevel): CefrLevel[] {
  return CEFR_LEVELS.slice(0, rank(userLevel) + 1);
}

/** Nivel del reto: el siguiente al del usuario; `null` en C2. */
export function challengeLevel(userLevel: CefrLevel): CefrLevel | null {
  return CEFR_LEVELS[rank(userLevel) + 1] ?? null;
}

/**
 * Nivel del usuario con el que un contenido de `itemLevel` deja de estar
 * bloqueado (pasa a reto): el anterior al del contenido (A1 para A1). Es el
 * `details.requiredLevel` de `CONTENT_LEVEL_LOCKED`.
 */
export function unlockLevel(itemLevel: CefrLevel): CefrLevel {
  return CEFR_LEVELS[Math.max(rank(itemLevel) - 1, 0)];
}

/**
 * Siguiente nivel que el usuario puede elegir (subir de nivel). `null` en B2 o
 * superior, porque no hay contenido seleccionable más arriba.
 */
export function nextSelectableLevel(
  level: CefrLevel,
): SelectableCefrLevel | null {
  const next = challengeLevel(level);
  return SELECTABLE_CEFR_LEVELS.find((selectable) => selectable === next) ?? null;
}

/**
 * Estado de una palabra. Las palabras propias del usuario (`source = 'user'`)
 * siempre están disponibles, sea cual sea su nivel.
 */
export function wordLevelState(
  word: { source: WordSource; cefrLevel: CefrLevel },
  userLevel: CefrLevel,
): LevelState {
  if (word.source === 'user') return 'available';
  return levelWindow(userLevel, word.cefrLevel);
}
