import { createHash } from 'node:crypto';
import {
  generateRecoveryCode,
  hashRecoveryCode,
  isRecoveryCodeShape,
  normalizeRecoveryCode,
  recoveryRandomProvider,
} from './recovery-code.js';
import { RECOVERY_WORDS } from './recovery-words.js';

/** Fuente de azar que devuelve los valores dados, en orden. */
function sequence(...values: number[]): (max: number) => number {
  let i = 0;
  return (max) => {
    const value = values[i++];
    if (value === undefined || value >= max) {
      throw new Error(`valor fuera de rango: ${value} (max ${max})`);
    }
    return value;
  };
}

describe('RECOVERY_WORDS', () => {
  it('tiene 256 palabras sin repetir', () => {
    expect(RECOVERY_WORDS).toHaveLength(256);
    expect(new Set(RECOVERY_WORDS).size).toBe(256);
  });

  it('solo usa letras a-z (sin tildes ni ñ), de 2 a 8 letras', () => {
    expect(RECOVERY_WORDS.filter((w) => !/^[a-z]{2,8}$/.test(w))).toEqual([]);
  });
});

describe('generateRecoveryCode', () => {
  it('arma palabra-palabra-palabra-NNNN con la fuente de azar', () => {
    const code = generateRecoveryCode(sequence(0, 1, 2, 4721));

    expect(code).toBe(
      `${RECOVERY_WORDS[0]}-${RECOVERY_WORDS[1]}-${RECOVERY_WORDS[2]}-4721`,
    );
  });

  it('rellena el número con ceros a la izquierda', () => {
    expect(generateRecoveryCode(sequence(5, 5, 5, 7))).toMatch(/-0007$/);
    expect(generateRecoveryCode(sequence(5, 5, 5, 0))).toMatch(/-0000$/);
  });

  it('pide índices dentro de la lista y un número de 0 a 9999 (~37 bits)', () => {
    const maxes: number[] = [];
    generateRecoveryCode((max) => {
      maxes.push(max);
      return 0;
    });

    const n = RECOVERY_WORDS.length;
    expect(maxes).toEqual([n, n, n, 10_000]);
    expect(Math.log2(n ** 3 * 10_000)).toBeGreaterThan(37);
  });

  it('con la fuente real (crypto) produce códigos normalizados y válidos', () => {
    for (let i = 0; i < 50; i++) {
      const code = generateRecoveryCode(recoveryRandomProvider.useValue);
      expect(normalizeRecoveryCode(code)).toBe(code);
      expect(isRecoveryCodeShape(code)).toBe(true);
    }
  });
});

describe('normalizeRecoveryCode', () => {
  it.each([
    ['luna-tigre-sol-4721', 'luna-tigre-sol-4721'],
    ['  LUNA-Tigre-SOL-4721  ', 'luna-tigre-sol-4721'],
    ['luna tigre sol 4721', 'luna-tigre-sol-4721'],
    ['luna_tigre_sol_4721', 'luna-tigre-sol-4721'],
    ['luna--tigre - sol -4721', 'luna-tigre-sol-4721'],
  ])('%p -> %p', (input, expected) => {
    expect(normalizeRecoveryCode(input)).toBe(expected);
  });

  it('una entrada vacía queda vacía', () => {
    expect(normalizeRecoveryCode('   ')).toBe('');
  });
});

describe('isRecoveryCodeShape', () => {
  it('acepta tres palabras y cuatro dígitos', () => {
    expect(isRecoveryCodeShape('luna-tigre-sol-4721')).toBe(true);
  });

  it.each([
    'luna-tigre-47',
    'luna-tigre-sol-47',
    'luna-tigre-sol-47210',
    'luna-tigre-4721',
    'luna-tigre-sol-luz-4721',
    'luna-tigre-sol-abcd',
    'Luna-tigre-sol-4721',
    '',
  ])('rechaza %p', (code) => {
    expect(isRecoveryCodeShape(code)).toBe(false);
  });
});

describe('hashRecoveryCode', () => {
  it('es el SHA-256 en hex del código normalizado', () => {
    const expected = createHash('sha256')
      .update('luna-tigre-sol-4721')
      .digest('hex');

    expect(hashRecoveryCode('luna-tigre-sol-4721')).toBe(expected);
  });

  it('da el mismo hash para variantes de escritura del mismo código', () => {
    expect(hashRecoveryCode(' LUNA tigre_sol 4721 ')).toBe(
      hashRecoveryCode('luna-tigre-sol-4721'),
    );
  });

  it('da hashes distintos para códigos distintos', () => {
    expect(hashRecoveryCode('luna-tigre-sol-4721')).not.toBe(
      hashRecoveryCode('luna-tigre-sol-4722'),
    );
  });
});
