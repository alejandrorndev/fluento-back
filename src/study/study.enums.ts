import type { ExerciseType } from '../common/game.config.js';

/** Estado de una sesión de estudio. */
export const SESSION_STATUSES = ['open', 'completed'] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

/**
 * Modo de `POST /study-sessions`: `daily` respeta el cupo diario de palabras
 * nuevas; `extra` trae nuevas aunque la meta del día ya esté cumplida.
 */
export const SESSION_MODES = ['daily', 'extra'] as const;
export type SessionMode = (typeof SESSION_MODES)[number];

/** Tipos de ejercicio, en el orden del enum `exercise_type` de la base. */
export const EXERCISE_TYPES = [
  'choice',
  'write',
] as const satisfies readonly ExerciseType[];
