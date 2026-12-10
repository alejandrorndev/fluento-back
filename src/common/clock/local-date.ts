/**
 * Fecha calendario (`YYYY-MM-DD`) de `instant` en la zona IANA `timezone`.
 * Es la base de "hoy" para la racha y los repasos.
 *
 * Lanza un `RangeError` si la zona no es válida.
 */
export function localDateIn(timezone: string, instant: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);

  const part = (type: 'year' | 'month' | 'day') =>
    parts.find((p) => p.type === type)?.value ?? '';

  return `${part('year')}-${part('month')}-${part('day')}`;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Suma `days` días (pueden ser negativos) a una fecha `YYYY-MM-DD` y devuelve
 * otra fecha `YYYY-MM-DD`. Opera en calendario puro, sin zonas horarias.
 *
 * Lanza un `RangeError` si la fecha no es válida o `days` no es entero.
 */
export function addDays(date: string, days: number): string {
  const match = ISO_DATE.exec(date);
  if (!match || !Number.isInteger(days)) {
    throw new RangeError(`Fecha o días inválidos: ${date}, ${days}`);
  }
  const [year, month, day] = match.slice(1).map(Number);
  const value = new Date(Date.UTC(year, month - 1, day));
  if (
    value.getUTCFullYear() !== year ||
    value.getUTCMonth() !== month - 1 ||
    value.getUTCDate() !== day
  ) {
    throw new RangeError(`Fecha inválida: ${date}`);
  }
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
