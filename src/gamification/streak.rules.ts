import { addDays } from '../common/clock/local-date.js';

/**
 * Racha diaria (spec 4.7). Reglas puras: las fechas son `YYYY-MM-DD` en la
 * zona del usuario (ver `localDateIn`).
 */
export interface StreakState {
  currentStreak: number;
  longestStreak: number;
  lastStudyOn: string | null;
}

/**
 * Racha tras la primera actividad de `today` (corte 5.1: la primera respuesta
 * puntuada del día en cualquier módulo): igual si ya estudió hoy, +1 si
 * estudió ayer y 1 en cualquier otro caso. Luego `lastStudyOn = today` y el
 * récord es el máximo entre el anterior y la racha actual.
 */
export function nextStreak(state: StreakState, today: string): StreakState {
  if (state.lastStudyOn === today) {
    return { ...state };
  }
  const currentStreak =
    state.lastStudyOn === addDays(today, -1) ? state.currentStreak + 1 : 1;
  return {
    currentStreak,
    longestStreak: Math.max(state.longestStreak, currentStreak),
    lastStudyOn: today,
  };
}

/**
 * Racha que se muestra `today`: 0 si nunca estudió o si `lastStudyOn` es
 * anterior a ayer (aunque el valor guardado no se haya reiniciado).
 */
export function displayedStreak(
  state: Pick<StreakState, 'currentStreak' | 'lastStudyOn'>,
  today: string,
): number {
  if (state.lastStudyOn === null || state.lastStudyOn < addDays(today, -1)) {
    return 0;
  }
  return state.currentStreak;
}

/** `true` si aún no hubo actividad `today` (racha y bono diario pendientes). */
export function isFirstActivityOfDay(
  lastStudyOn: string | null,
  today: string,
): boolean {
  return lastStudyOn !== today;
}
