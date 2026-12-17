import { addDays } from '../common/clock/local-date.js';

/**
 * Semana del panel (inicio H). Reglas puras: las fechas son `YYYY-MM-DD` en
 * la zona del usuario (ver `localDateIn`).
 */

/** Inicial del día en español, de lunes a domingo (`X` = miércoles). */
export const WEEKDAY_LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'] as const;
export type WeekdayLetter = (typeof WEEKDAY_LETTERS)[number];

export interface WeekDay {
  date: string;
  weekday: WeekdayLetter;
  /** Ese día contó para la racha (hubo actividad, ver `nextStreak`). */
  studied: boolean;
  isToday: boolean;
}

/** Índice del día en la semana que empieza el lunes: 0 = lunes, 6 = domingo. */
function mondayIndex(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  const sundayFirst = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return (sundayFirst + 6) % 7;
}

/** Lunes y domingo de la semana de `today` (semana de lunes a domingo). */
export function weekRange(today: string): { from: string; to: string } {
  const from = addDays(today, -mondayIndex(today));
  return { from, to: addDays(from, 6) };
}

/**
 * Los 7 días de la semana de `today`, de lunes a domingo. `studiedDays` son
 * los días (en la zona del usuario) que contaron para la racha; los que caen
 * fuera de la semana se ignoran.
 */
export function buildWeek(
  today: string,
  studiedDays: Iterable<string>,
): WeekDay[] {
  const studied = new Set(studiedDays);
  const { from } = weekRange(today);
  return WEEKDAY_LETTERS.map((weekday, index) => {
    const date = addDays(from, index);
    return {
      date,
      weekday,
      studied: studied.has(date),
      isToday: date === today,
    };
  });
}
