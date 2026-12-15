/** Tipo de un final: bueno, neutral o malo. */
export const STORY_ENDING_TYPES = ['good', 'neutral', 'bad'] as const;
export type StoryEndingType = (typeof STORY_ENDING_TYPES)[number];

/** Estado de una lectura de una historia. */
export const STORY_RUN_STATUSES = ['active', 'completed', 'abandoned'] as const;
export type StoryRunStatus = (typeof STORY_RUN_STATUSES)[number];
