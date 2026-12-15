import { Injectable } from '@nestjs/common';
import { argon2id, hash, verify } from 'argon2';

/** Longitud de una contraseña nueva (registro y cambio). */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * Contraseñas con argon2id (fase 5, corte 15). El hash lleva la sal y los
 * parámetros, así que `verify` sirve aunque cambien los valores por defecto.
 */
@Injectable()
export class PasswordHasher {
  /** Hash de una contraseña válida que nadie conoce, para `verifyNobody`. */
  private dummyHash: Promise<string> | null = null;

  hash(password: string): Promise<string> {
    return hash(password, { type: argon2id });
  }

  /** `true` si `password` corresponde a `passwordHash`; nunca lanza por un hash raro. */
  async verify(passwordHash: string, password: string): Promise<boolean> {
    try {
      return await verify(passwordHash, password);
    } catch {
      return false;
    }
  }

  /**
   * Gasta lo mismo que una verificación real y responde `false`. El login la
   * usa cuando el correo no existe, para no delatarlo por el tiempo.
   */
  async verifyNobody(password: string): Promise<false> {
    this.dummyHash ??= this.hash('fluento-sin-usuario');
    await this.verify(await this.dummyHash, password);
    return false;
  }
}
