import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type Repository } from 'typeorm';
import { appConfig, type AppConfigType } from '../common/config/app.config.js';
import { AppError, ErrorCode } from '../common/errors/app-error.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import { ensureUserStats } from '../gamification/user-stats.seed.js';
import { DEFAULT_USER_PROFILE } from '../users/default-user.js';
import { User } from '../users/user.entity.js';
import { authConfig } from './auth.config.js';
import {
  generateRecoveryCode,
  hashRecoveryCode,
  isRecoveryCodeShape,
  normalizeRecoveryCode,
  RECOVERY_RANDOM,
  type RandomInt,
} from './recovery-code.js';

/** Índice único (parcial) de `users.recovery_code_hash`. */
export const RECOVERY_CODE_INDEX = 'users_recovery_code_hash_key';

/** Invitados, su código de recuperación y el usuario fijo. */
@Injectable()
export class GuestsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(User) private readonly users: Repository<User>,
    @Inject(RECOVERY_RANDOM) private readonly random: RandomInt,
    @Inject(appConfig.KEY) private readonly config: AppConfigType,
  ) {}

  /**
   * Crea el invitado (con los valores por defecto del usuario fijo y el nivel
   * sin elegir), su fila de estadísticas y su código de recuperación.
   */
  createGuest(name: string): Promise<{ user: User; recoveryCode: string }> {
    return this.withFreshCode(async (recoveryCode) =>
      this.dataSource.transaction(async (manager) => {
        const user = await manager.save(
          manager.create(User, {
            timezone: DEFAULT_USER_PROFILE.timezone,
            cefrLevel: DEFAULT_USER_PROFILE.cefrLevel,
            levelSource: DEFAULT_USER_PROFILE.levelSource,
            newWordsPerDay: DEFAULT_USER_PROFILE.newWordsPerDay,
            name,
            kind: 'guest',
            levelChosenAt: null,
            recoveryCodeHash: hashRecoveryCode(recoveryCode),
          }),
        );
        await ensureUserStats(manager, user.id);
        return { user, recoveryCode };
      }),
    );
  }

  /** Regenera el código del invitado; el anterior deja de servir. */
  regenerateCode(user: User): Promise<string> {
    if (user.kind !== 'guest') {
      throw new AppError(
        HttpStatus.CONFLICT,
        ErrorCode.ALREADY_REGISTERED,
        'Tu cuenta ya está registrada: entra con tu correo y contraseña.',
      );
    }
    return this.withFreshCode(async (recoveryCode) => {
      await this.users.update(
        { id: user.id },
        { recoveryCodeHash: hashRecoveryCode(recoveryCode) },
      );
      return recoveryCode;
    });
  }

  /** El invitado dueño del código, o 401 INVALID_RECOVERY_CODE. */
  async findByRecoveryCode(code: string): Promise<User> {
    const normalized = normalizeRecoveryCode(code);
    const user = isRecoveryCodeShape(normalized)
      ? await this.users.findOneBy({
          recoveryCodeHash: hashRecoveryCode(normalized),
          kind: 'guest',
        })
      : null;
    if (!user) {
      throw new AppError(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.INVALID_RECOVERY_CODE,
        'El código no es válido. Revisa que esté bien escrito.',
      );
    }
    return user;
  }

  /**
   * El usuario fijo, si `DEFAULT_USER_ID` está configurado, existe y sigue
   * siendo invitado; si no, null.
   */
  async findDefaultUser(): Promise<User | null> {
    const id = this.config.defaultUserId;
    if (!id) return null;
    const user = await this.users.findOneBy({ id });
    return user?.kind === 'guest' ? user : null;
  }

  /** Como `findDefaultUser`, pero 404 DEFAULT_USER_NOT_AVAILABLE si no hay. */
  async requireDefaultUser(): Promise<User> {
    const user = await this.findDefaultUser();
    if (!user) {
      throw new AppError(
        HttpStatus.NOT_FOUND,
        ErrorCode.DEFAULT_USER_NOT_AVAILABLE,
        'No hay un usuario predeterminado disponible.',
      );
    }
    return user;
  }

  /**
   * Genera un código y llama a `write` con él; si choca con el de otro
   * usuario (índice único), lo intenta con otro código.
   */
  private async withFreshCode<T>(
    write: (code: string) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await write(generateRecoveryCode(this.random));
      } catch (error) {
        if (
          attempt >= authConfig.recoveryCodeAttempts ||
          !isUniqueViolation(error, RECOVERY_CODE_INDEX)
        ) {
          throw error;
        }
      }
    }
  }
}
