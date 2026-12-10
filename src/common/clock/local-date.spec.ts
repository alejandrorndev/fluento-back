import { localDateIn } from './local-date.js';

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
