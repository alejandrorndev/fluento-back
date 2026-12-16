import { createHash, randomBytes } from 'node:crypto';

/** Token de sesión: 32 bytes aleatorios en base64url. Solo viaja en la cookie. */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Token del enlace para restablecer la contraseña: 32 bytes aleatorios en
 * base64url. Solo viaja en el correo; la base guarda su SHA-256.
 */
export function generatePasswordResetToken(): string {
  return randomBytes(32).toString('base64url');
}

/** SHA-256 en hexadecimal. La base guarda el hash, nunca el token ni el código. */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
