import { localDateIn } from '../common/clock/local-date.js';
import { buildWeek, weekRange } from './week.rules.js';

describe('weekRange', () => {
  it('va de lunes a domingo', () => {
    // 2026-12-17 es jueves.
    expect(weekRange('2026-12-17')).toEqual({
      from: '2026-12-14',
      to: '2026-12-20',
    });
  });

  it('el lunes empieza la semana', () => {
    expect(weekRange('2026-12-14')).toEqual({
      from: '2026-12-14',
      to: '2026-12-20',
    });
  });

  it('el domingo cierra la semana (no empieza otra)', () => {
    expect(weekRange('2026-12-20')).toEqual({
      from: '2026-12-14',
      to: '2026-12-20',
    });
  });

  it('cruza meses y años', () => {
    // 2027-01-01 es viernes.
    expect(weekRange('2027-01-01')).toEqual({
      from: '2026-12-28',
      to: '2027-01-03',
    });
  });
});

describe('buildWeek', () => {
  it('7 días de lunes a domingo con su inicial, hoy y los estudiados', () => {
    expect(
      buildWeek('2026-12-16', ['2026-12-14', '2026-12-16', '2026-12-10']),
    ).toEqual([
      { date: '2026-12-14', weekday: 'L', studied: true, isToday: false },
      { date: '2026-12-15', weekday: 'M', studied: false, isToday: false },
      { date: '2026-12-16', weekday: 'X', studied: true, isToday: true },
      { date: '2026-12-17', weekday: 'J', studied: false, isToday: false },
      { date: '2026-12-18', weekday: 'V', studied: false, isToday: false },
      { date: '2026-12-19', weekday: 'S', studied: false, isToday: false },
      { date: '2026-12-20', weekday: 'D', studied: false, isToday: false },
    ]);
  });

  it('el domingo es el último día; el lunes siguiente empieza una semana nueva vacía', () => {
    const sunday = buildWeek('2026-12-20', ['2026-12-20']);
    expect(sunday.at(-1)).toEqual({
      date: '2026-12-20',
      weekday: 'D',
      studied: true,
      isToday: true,
    });

    const monday = buildWeek('2026-12-21', ['2026-12-20']);
    expect(monday[0]).toEqual({
      date: '2026-12-21',
      weekday: 'L',
      studied: false,
      isToday: true,
    });
    expect(monday.every((day) => !day.studied)).toBe(true);
  });

  it('usa el día local del usuario: el mismo instante cae en semanas distintas según la zona', () => {
    // Lunes 2026-12-21 02:00 UTC: en Bogotá (UTC-5) aún es domingo 20.
    const instant = new Date('2026-12-21T02:00:00Z');
    const bogota = buildWeek(localDateIn('America/Bogota', instant), []);
    const madrid = buildWeek(localDateIn('Europe/Madrid', instant), []);

    expect(bogota[0].date).toBe('2026-12-14');
    expect(bogota.find((day) => day.isToday)).toMatchObject({
      date: '2026-12-20',
      weekday: 'D',
    });
    expect(madrid[0].date).toBe('2026-12-21');
    expect(madrid.find((day) => day.isToday)).toMatchObject({
      date: '2026-12-21',
      weekday: 'L',
    });
  });
});
