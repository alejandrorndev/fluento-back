import type { ExerciseType } from '../common/game.config.js';

/** Estado de una sesión de estudio. */
export const SESSION_STATUSES = ['open', 'completed'] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

/**
 * Modo de `POST /study-sessions`:
 *
 * - `daily` respeta el cupo diario de palabras nuevas;
 * - `extra` trae nuevas aunque la meta del día ya esté cumplida, con un tope
 *   diario (fase 7, D4);
 * - `challenge` trae solo palabras nuevas del nivel siguiente, fuera del cupo
 *   y sin repasos (fase 7, D2).
 */
export const SESSION_MODES = ['daily', 'extra', 'challenge'] as const;
export type SessionMode = (typeof SESSION_MODES)[number];

/**
 * Motivo de `NOTHING_TO_STUDY` (`details.reason`):
 *
 * - `up-to-date`: sin repasos y con el cupo diario de nuevas ya cumplido;
 * - `level-exhausted`: quedaba cupo pero no hay palabras disponibles sin
 *   empezar (de su nivel o inferiores; del tema, si se pidió uno);
 * - `extra-limit`: el tope diario de palabras nuevas extra ya se alcanzó;
 * - `no-challenge`: no hay palabras sin empezar del nivel siguiente;
 * - `challenge-limit`: ya se vieron hoy las `challengeNewWords` palabras del
 *   nivel reto (tope diario de la sesión reto, D2).
 */
export const NOTHING_TO_STUDY_REASONS = [
  'up-to-date',
  'level-exhausted',
  'extra-limit',
  'no-challenge',
  'challenge-limit',
] as const;
export type NothingToStudyReason = (typeof NOTHING_TO_STUDY_REASONS)[number];

/** Tipos de ejercicio, en el orden del enum `exercise_type` de la base. */
export const EXERCISE_TYPES = [
  'choice',
  'write',
] as const satisfies readonly ExerciseType[];
