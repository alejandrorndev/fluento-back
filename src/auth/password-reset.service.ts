import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource, IsNull, LessThanOrEqual } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { appConfig, type AppConfigType } from '../common/config/app.config.js';
import { AppError, ErrorCode } from '../common/errors/app-error.js';
import { MAILER, type Mailer } from '../mail/mailer.js';
import { User } from '../users/user.entity.js';
import { authConfig } from './auth.config.js';
import { PasswordHasher } from './password-hasher.js';
import {
  passwordResetEmail,
  passwordResetLink,
} from './password-reset-email.js';
import { PasswordResetToken } from './password-reset-token.entity.js';
import { SessionsService } from './sessions.service.js';
import { generatePasswordResetToken, sha256Hex } from './token.js';

const MINUTE_MS = 60 * 1000;

export const PASSWORD_RESET_TOKEN_INVALID_MESSAGE =
  'El enlace no es válido o ya caducó. Pide uno nuevo.';

const invalidToken = () =>
  new AppError(
    HttpStatus.BAD_REQUEST,
    ErrorCode.PASSWORD_RESET_TOKEN_INVALID,
    PASSWORD_RESET_TOKEN_INVALID_MESSAGE,
  );

/** El token sirve: existe, no se usó y no caducó. */
function isUsable(
  token: PasswordResetToken | null,
  now: Date,
): token is PasswordResetToken {
  return (
    token !== null &&
    token.usedAt === null &&
    token.expiresAt.getTime() > now.getTime()
  );
}

/**
 * Restablecer la contraseña por correo (fase 6): pedir el enlace y elegir la
 * contraseña nueva con su token.
 */
@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly sessions: SessionsService,
    private readonly hasher: PasswordHasher,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(appConfig.KEY) private readonly config: AppConfigType,
  ) {}

  /**
   * Si `email` (ya normalizado) es de una cuenta registrada, anula sus
   * enlaces abiertos, crea uno nuevo y manda el correo. Si no, no hace nada.
   * Quien llama responde igual en ambos casos.
   *
   * El correo sale en segundo plano: un fallo del proveedor solo queda en el
   * log y la respuesta no espera a Brevo (ni delata por el tiempo que la
   * cuenta existe).
   */
  async request(email: string): Promise<void> {
    const user = await this.dataSource.manager
      .createQueryBuilder(User, 'user')
      .where('lower(user.email) = :email', { email })
      .andWhere("user.kind = 'registered'")
      .getOne();
    if (!user?.email) return;

    const token = generatePasswordResetToken();
    const now = this.clock.now();
    await this.dataSource.transaction(async (manager) => {
      // Limpia los vencidos del usuario y anula los que seguían abiertos:
      // solo vale el último enlace.
      await manager.delete(PasswordResetToken, {
        userId: user.id,
        expiresAt: LessThanOrEqual(now),
      });
      await manager.update(
        PasswordResetToken,
        { userId: user.id, usedAt: IsNull() },
        { usedAt: now },
      );
      await manager.insert(PasswordResetToken, {
        userId: user.id,
        tokenHash: sha256Hex(token),
        createdAt: now,
        expiresAt: new Date(
          now.getTime() + authConfig.passwordResetTokenMinutes * MINUTE_MS,
        ),
        usedAt: null,
      });
    });
    void this.deliver(user.email, token);
  }

  /**
   * Comprueba que el token del enlace sirve (existe, no se usó y no caducó)
   * sin consumirlo ni cambiar nada: el front lo llama al abrir el enlace para
   * no pedir una contraseña con un enlace muerto. 400
   * `PASSWORD_RESET_TOKEN_INVALID` si no sirve, igual que `confirm`.
   */
  async verify(token: string): Promise<void> {
    const found = await this.dataSource.manager.findOne(PasswordResetToken, {
      where: { tokenHash: sha256Hex(token) },
    });
    if (!isUsable(found, this.clock.now())) throw invalidToken();
  }

  /**
   * Cambia la contraseña con el token del enlace, lo marca usado (y anula
   * los demás abiertos del usuario) y cierra todas sus sesiones. No toca el
   * código de recuperación. 400 `PASSWORD_RESET_TOKEN_INVALID` si el token
   * no existe, ya se usó o caducó.
   */
  async confirm(token: string, newPassword: string): Promise<void> {
    const tokenHash = sha256Hex(token);
    const found = await this.dataSource.manager.findOne(PasswordResetToken, {
      where: { tokenHash },
    });
    // Antes del hash (caro): un token que no sirve responde sin gastar argon2.
    if (!isUsable(found, this.clock.now())) throw invalidToken();
    const passwordHash = await this.hasher.hash(newPassword);

    const userId = await this.dataSource.transaction(async (manager) => {
      // Bloquea la fila: dos confirmaciones a la vez no deben usar el mismo token.
      const row = await manager.findOne(PasswordResetToken, {
        where: { id: found.id },
        lock: { mode: 'pessimistic_write' },
      });
      const now = this.clock.now();
      if (!isUsable(row, now)) throw invalidToken();
      const updated = await manager.update(
        User,
        { id: row.userId, kind: 'registered' },
        { passwordHash },
      );
      if (!updated.affected) throw invalidToken();
      await manager.update(
        PasswordResetToken,
        { userId: row.userId, usedAt: IsNull() },
        { usedAt: now },
      );
      return row.userId;
    });
    await this.sessions.destroyAllForUser(userId);
  }

  /** Manda el correo; un fallo queda en el log, sin el token ni la clave. */
  private async deliver(to: string, token: string): Promise<void> {
    try {
      const link = passwordResetLink(this.config.corsOrigin, token);
      await this.mailer.send(
        passwordResetEmail(to, link, authConfig.passwordResetTokenMinutes),
      );
    } catch (error) {
      this.logger.error(
        `No se pudo enviar el correo para restablecer la contraseña: ${
          error instanceof Error ? error.message : 'error desconocido'
        }`,
      );
    }
  }
}
