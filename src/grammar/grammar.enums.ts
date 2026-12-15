/** Estado de una lección para el usuario. */
export const GRAMMAR_LESSON_STATUSES = [
  'locked',
  'available',
  'passed',
] as const;
export type GrammarLessonStatus = (typeof GRAMMAR_LESSON_STATUSES)[number];

/** Estado de un intento de gramática. */
export const GRAMMAR_ATTEMPT_STATUSES = ['open', 'submitted'] as const;
export type GrammarAttemptStatus = (typeof GRAMMAR_ATTEMPT_STATUSES)[number];

/** Tipos de ejercicio de gramática. */
export const GRAMMAR_EXERCISE_TYPES = ['choice', 'order'] as const;
export type GrammarExerciseType = (typeof GRAMMAR_EXERCISE_TYPES)[number];
