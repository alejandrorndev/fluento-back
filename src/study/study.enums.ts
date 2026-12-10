import type { ExerciseType } from '../common/game.config.js';

/** Estado de una sesión de estudio. */
export const SESSION_STATUSES = ['open', 'completed'] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

/** Tipos de ejercicio, en el orden del enum `exercise_type` de la base. */
export const EXERCISE_TYPES = [
  'choice',
  'write',
] as const satisfies readonly ExerciseType[];
