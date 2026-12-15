/** Categoría de un diálogo: trabajo en tecnología o vida diaria. */
export const DIALOGUE_CATEGORIES = ['work', 'daily'] as const;
export type DialogueCategory = (typeof DIALOGUE_CATEGORIES)[number];

/** Calidad de una opción: la mejor, aceptable o no adecuada. */
export const DIALOGUE_CHOICE_QUALITIES = ['best', 'ok', 'wrong'] as const;
export type DialogueChoiceQuality = (typeof DIALOGUE_CHOICE_QUALITIES)[number];

/** Estado de una partida de diálogo. */
export const DIALOGUE_RUN_STATUSES = [
  'active',
  'completed',
  'abandoned',
] as const;
export type DialogueRunStatus = (typeof DIALOGUE_RUN_STATUSES)[number];
