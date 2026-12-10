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
