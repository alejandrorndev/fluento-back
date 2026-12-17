import { SELECTABLE_CEFR_LEVELS } from '../common/cefr-level.js';

/** Niveles que mide el examen de nivel, del más básico al más avanzado. */
export const PLACEMENT_LEVELS = SELECTABLE_CEFR_LEVELS;
export type PlacementLevel = (typeof PLACEMENT_LEVELS)[number];

/** Habilidades que mide el examen (todas receptivas, opción múltiple). */
export const PLACEMENT_SKILLS = [
  'grammar',
  'vocabulary',
  'reading',
  'listening',
] as const;
export type PlacementSkill = (typeof PLACEMENT_SKILLS)[number];

/** Bloques de la etapa 2, según los aciertos de la etapa 1. */
export const PLACEMENT_BLOCKS = ['low', 'medium', 'high'] as const;
export type PlacementBlock = (typeof PLACEMENT_BLOCKS)[number];

/** Formas paralelas del examen, para repetirlo con otras preguntas. */
export const PLACEMENT_FORMS = ['A', 'B'] as const;
export type PlacementForm = (typeof PLACEMENT_FORMS)[number];

/** Etapas: 1 enruta, 2 precisa dentro de los dos niveles del bloque. */
export const PLACEMENT_STAGES = [1, 2] as const;
export type PlacementStage = (typeof PLACEMENT_STAGES)[number];
