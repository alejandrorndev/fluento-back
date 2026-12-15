import { randomInt } from 'node:crypto';
import { RECOVERY_WORDS } from './recovery-words.js';
import { sha256Hex } from './token.js';

/** Entero aleatorio en `[0, max)`. */
export type RandomInt = (max: number) => number;

/**
 * Token de la fuente de azar del código de recuperación. En la app es
 * `crypto.randomInt` (el código es una credencial); las pruebas lo reemplazan.
 */
export const RECOVERY_RANDOM = Symbol('RECOVERY_RANDOM');

export const recoveryRandomProvider = {
  provide: RECOVERY_RANDOM,
  useValue: ((max: number) => randomInt(max)) satisfies RandomInt,
};

/** Palabras y dígitos del código. */
export const RECOVERY_CODE_WORDS = 3;
export const RECOVERY_CODE_DIGITS = 4;

/**
 * Código `palabra-palabra-palabra-NNNN`, p. ej. `luna-tigre-sol-4721`:
 * 256³ × 10⁴ ≈ 1,7 × 10¹¹ combinaciones (unos 37 bits). La recuperación no
 * apunta a un usuario (cualquier invitado puede coincidir), por eso hace falta
 * esa entropía además del límite de intentos.
 */
export function generateRecoveryCode(random: RandomInt): string {
  const words = Array.from(
    { length: RECOVERY_CODE_WORDS },
    () => RECOVERY_WORDS[random(RECOVERY_WORDS.length)],
  );
  const digits = String(random(10 ** RECOVERY_CODE_DIGITS)).padStart(
    RECOVERY_CODE_DIGITS,
    '0',
  );
  return [...words, digits].join('-');
}

/**
 * Normaliza lo que escribe el usuario: minúsculas, sin espacios a los lados y
 * con guiones entre las partes (acepta espacios, guiones bajos o varios
 * guiones como separador).
 */
export function normalizeRecoveryCode(code: string): string {
  return code
    .trim()
    .toLowerCase()
    .split(/[\s_-]+/)
    .filter((part) => part.length > 0)
    .join('-');
}

/** Forma válida de un código ya normalizado. */
const RECOVERY_CODE_PATTERN = /^[a-z]+-[a-z]+-[a-z]+-\d{4}$/;

export function isRecoveryCodeShape(normalized: string): boolean {
  return RECOVERY_CODE_PATTERN.test(normalized);
}

/** SHA-256 del código normalizado (lo que guarda `users.recovery_code_hash`). */
export function hashRecoveryCode(code: string): string {
  return sha256Hex(normalizeRecoveryCode(code));
}
