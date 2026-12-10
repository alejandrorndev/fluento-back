/** Estado de una partida de Supervivencia. */
export const SURVIVAL_RUN_STATUSES = ['open', 'finished'] as const;
export type SurvivalRunStatus = (typeof SURVIVAL_RUN_STATUSES)[number];

/**
 * Por qué terminó una partida: `lost` se quedó sin vidas, `cleared` respondió
 * todas sus palabras empezadas, `abandoned` la terminó el usuario.
 */
export const SURVIVAL_FINISHED_REASONS = [
  'lost',
  'cleared',
  'abandoned',
] as const;
export type SurvivalFinishedReason = (typeof SURVIVAL_FINISHED_REASONS)[number];
