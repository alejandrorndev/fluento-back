import { addDays, localDateIn } from './local-date.js';

describe('localDateIn', () => {
  const instant = new Date('2026-12-11T03:30:00Z');

  it('devuelve la fecha local de la zona', () => {
    expect(localDateIn('America/Bogota', instant)).toBe('2026-12-10');
  });

  it('devuelve la fecha en UTC', () => {
    expect(localDateIn('UTC', instant)).toBe('2026-12-11');
  });

  it('lanza un error con una zona inválida', () => {
    expect(() => localDateIn('Mars/Olympus', instant)).toThrow(RangeError);
  });
});

describe('addDays', () => {
  it('suma días dentro del mes', () => {
    expect(addDays('2026-12-10', 1)).toBe('2026-12-11');
    expect(addDays('2026-12-10', 16)).toBe('2026-12-26');
  });

  it('con 0 devuelve la misma fecha', () => {
    expect(addDays('2026-12-10', 0)).toBe('2026-12-10');
  });

  it('cruza fin de mes', () => {
    expect(addDays('2026-04-30', 1)).toBe('2026-05-01');
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
  });

  it('cruza fin de año', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-12-24', 16)).toBe('2027-01-09');
  });

  it('respeta el 29 de febrero de un año bisiesto', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
  });

  it('acepta días negativos', () => {
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  });

  it('lanza un error con una fecha o días inválidos', () => {
    expect(() => addDays('2026-13-01', 1)).toThrow(RangeError);
    expect(() => addDays('2027-02-29', 1)).toThrow(RangeError);
    expect(() => addDays('10/12/2026', 1)).toThrow(RangeError);
    expect(() => addDays('2026-12-10', 1.5)).toThrow(RangeError);
  });
});
