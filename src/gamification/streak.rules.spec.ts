import { localDateIn } from '../common/clock/local-date.js';
import {
  displayedStreak,
  isFirstActivityOfDay,
  nextStreak,
} from './streak.rules.js';

const today = '2026-12-10';

describe('nextStreak', () => {
  it('no cambia si ya estudió hoy', () => {
    const state = { currentStreak: 3, longestStreak: 5, lastStudyOn: today };
    expect(nextStreak(state, today)).toEqual(state);
  });

  it('suma 1 si estudió ayer', () => {
    expect(
      nextStreak(
        { currentStreak: 3, longestStreak: 5, lastStudyOn: '2026-12-09' },
        today,
      ),
    ).toEqual({ currentStreak: 4, longestStreak: 5, lastStudyOn: today });
  });

  it('reinicia a 1 tras un día saltado', () => {
    expect(
      nextStreak(
        { currentStreak: 3, longestStreak: 5, lastStudyOn: '2026-12-08' },
        today,
      ),
    ).toEqual({ currentStreak: 1, longestStreak: 5, lastStudyOn: today });
  });

  it('reinicia a 1 tras varios días saltados', () => {
    expect(
      nextStreak(
        { currentStreak: 7, longestStreak: 7, lastStudyOn: '2026-11-20' },
        today,
      ),
    ).toEqual({ currentStreak: 1, longestStreak: 7, lastStudyOn: today });
  });

  it('empieza en 1 la primera vez', () => {
    expect(
      nextStreak(
        { currentStreak: 0, longestStreak: 0, lastStudyOn: null },
        today,
      ),
    ).toEqual({ currentStreak: 1, longestStreak: 1, lastStudyOn: today });
  });

  it('sube el récord cuando la racha lo supera', () => {
    expect(
      nextStreak(
        { currentStreak: 5, longestStreak: 5, lastStudyOn: '2026-12-09' },
        today,
      ),
    ).toEqual({ currentStreak: 6, longestStreak: 6, lastStudyOn: today });
  });

  it('cruza el fin de mes', () => {
    expect(
      nextStreak(
        { currentStreak: 2, longestStreak: 2, lastStudyOn: '2026-11-30' },
        '2026-12-01',
      ),
    ).toEqual({
      currentStreak: 3,
      longestStreak: 3,
      lastStudyOn: '2026-12-01',
    });
  });
});

describe('displayedStreak', () => {
  it('muestra la racha si estudió hoy', () => {
    expect(
      displayedStreak({ currentStreak: 4, lastStudyOn: today }, today),
    ).toBe(4);
  });

  it('muestra la racha si estudió ayer', () => {
    expect(
      displayedStreak({ currentStreak: 4, lastStudyOn: '2026-12-09' }, today),
    ).toBe(4);
  });

  it('muestra 0 si estudió hace dos días', () => {
    expect(
      displayedStreak({ currentStreak: 4, lastStudyOn: '2026-12-08' }, today),
    ).toBe(0);
  });

  it('muestra 0 si nunca estudió', () => {
    expect(
      displayedStreak({ currentStreak: 0, lastStudyOn: null }, today),
    ).toBe(0);
  });

  it('usa la fecha local del usuario cerca de la medianoche', () => {
    const state = { currentStreak: 4, lastStudyOn: '2026-12-08' };
    // 23:30 del 9 en Bogotá (UTC-5) ya es el 10 en UTC.
    const beforeMidnight = new Date('2026-12-10T04:30:00Z');
    // 00:30 del 10 en Bogotá.
    const afterMidnight = new Date('2026-12-10T05:30:00Z');

    expect(localDateIn('UTC', beforeMidnight)).toBe('2026-12-10');
    expect(
      displayedStreak(state, localDateIn('America/Bogota', beforeMidnight)),
    ).toBe(4);
    expect(
      displayedStreak(state, localDateIn('America/Bogota', afterMidnight)),
    ).toBe(0);
  });
});

describe('isFirstActivityOfDay', () => {
  it('es la primera si nunca estudió', () => {
    expect(isFirstActivityOfDay(null, today)).toBe(true);
  });

  it('es la primera si estudió otro día', () => {
    expect(isFirstActivityOfDay('2026-12-09', today)).toBe(true);
  });

  it('no es la primera si ya estudió hoy', () => {
    expect(isFirstActivityOfDay(today, today)).toBe(false);
  });
});
