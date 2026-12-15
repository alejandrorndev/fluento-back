import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { DataSource, type EntityManager } from 'typeorm';
import { AchievementsService } from '../achievements/achievements.service.js';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import {
  AppError,
  ErrorCode,
  ValidationError,
} from '../common/errors/app-error.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import { toMeDto, type MeDto } from '../users/dto/me.dto.js';
import { User } from '../users/user.entity.js';
import type { AuthSession } from './auth-session.js';
import type { AuthUserDto } from './dto/auth.dto.js';
import {
  type ChangeEmailDto,
  type ChangePasswordDto,
  DELETE_CONFIRMATION,
  type DeleteMeDto,
  type LoginDto,
  type RegisterDto,
  type RegisterResponseDto,
} from './dto/account.dto.js';
import { PasswordHasher } from './password-hasher.js';
import { SessionsService } from './sessions.service.js';

/** Índice único sobre `lower(email)` (migración de la fase 5). */
export const EMAIL_UNIQUE_INDEX = 'users_email_lower_key';

export const INVALID_CREDENTIALS_MESSAGE = 'Correo o contraseña incorrectos.';

const emailTaken = () =>
  new AppError(
    HttpStatus.CONFLICT,
    ErrorCode.EMAIL_TAKEN,
    'Ese correo ya tiene una cuenta.',
  );

const wrongPassword = () =>
  new AppError(
    HttpStatus.FORBIDDEN,
    ErrorCode.WRONG_PASSWORD,
    'La contraseña no es correcta.',
  );

const notRegistered = () =>
  new AppError(
    HttpStatus.CONFLICT,
    ErrorCode.NOT_REGISTERED,
    'Primero crea tu cuenta.',
  );

/**
 * Registro y cuenta (fase 5, corte 15): pasar de invitado a registrado,
 * iniciar sesión con correo y contraseña, cambiar correo y contraseña, cerrar
 * todas las sesiones y borrar la cuenta.
 */
@Injectable()
export class AccountService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sessions: SessionsService,
    private readonly achievements: AchievementsService,
    private readonly hasher: PasswordHasher,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Convierte al invitado actual en registrado, conservando el mismo usuario
   * y su progreso. Anula el código de recuperación, cierra todas sus sesiones
   * de invitado y abre una de registrado.
   */
  async register(
    user: User,
    body: RegisterDto,
    res: Response,
    userAgent: string | null,
  ): Promise<RegisterResponseDto> {
    if (user.kind === 'registered') {
      throw alreadyRegistered();
    }
    // Antes del hash (caro): un correo ocupado responde sin gastar argon2.
    await this.ensureEmailFree(this.dataSource.manager, body.email, user.id);
    const passwordHash = await this.hasher.hash(body.password);
    const { registered, newAchievements } = await this.dataSource.transaction(
      async (manager) => {
        // Bloquea la fila: dos registros a la vez no deben pisarse.
        const current = await manager.findOne(User, {
          where: { id: user.id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!current) {
          throw unauthenticated();
        }
        if (current.kind === 'registered') {
          throw alreadyRegistered();
        }
        await this.ensureEmailFree(manager, body.email, user.id);
        const changes = {
          kind: 'registered' as const,
          email: body.email,
          passwordHash,
          registeredAt: this.clock.now(),
          recoveryCodeHash: null,
        };
        await this.withEmailCheck(() =>
          manager.update(User, { id: user.id }, changes),
        );
        return {
          registered: { ...current, ...changes },
          newAchievements: await this.achievements.evaluate(manager, user.id),
        };
      },
    );
    // Cierra todas las sesiones de invitado (también las abiertas en otros
    // dispositivos con el código, que ya no sirve) y abre la de registrado.
    await this.sessions.destroyAllForUser(user.id);
    await this.sessions.create(user.id, 'registered', res, userAgent);
    return { user: toMeDto(registered), newAchievements };
  }

  /**
   * Inicia sesión con correo y contraseña. Responde lo mismo, y tarda lo
   * mismo, exista o no el correo. Si la cookie traía otra sesión, la cierra.
   */
  async login(
    body: LoginDto,
    req: Request,
    res: Response,
    userAgent: string | null,
  ): Promise<AuthUserDto> {
    const user = await this.dataSource.manager
      .createQueryBuilder(User, 'user')
      .where('lower(user.email) = :email', { email: body.email })
      .andWhere("user.kind = 'registered'")
      .getOne();
    const valid = user?.passwordHash
      ? await this.hasher.verify(user.passwordHash, body.password)
      : await this.hasher.verifyNobody(body.password);
    if (!user || !valid) {
      throw new AppError(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.INVALID_CREDENTIALS,
        INVALID_CREDENTIALS_MESSAGE,
      );
    }
    await this.sessions.destroyFromRequest(req);
    await this.sessions.create(user.id, 'registered', res, userAgent);
    return { user: toMeDto(user) };
  }

  /** Cambia el correo de un registrado; pide la contraseña actual. */
  async changeEmail(user: User, body: ChangeEmailDto): Promise<MeDto> {
    await this.checkPassword(user, body.currentPassword);
    if (body.email !== user.email) {
      await this.dataSource.transaction(async (manager) => {
        await this.ensureEmailFree(manager, body.email, user.id);
        await this.withEmailCheck(() =>
          manager.update(User, { id: user.id }, { email: body.email }),
        );
      });
    }
    return toMeDto({ ...user, email: body.email });
  }

  /**
   * Cambia la contraseña de un registrado y cierra sus otras sesiones; la
   * actual sigue abierta.
   */
  async changePassword(
    user: User,
    session: AuthSession | null,
    body: ChangePasswordDto,
  ): Promise<void> {
    await this.checkPassword(user, body.currentPassword);
    const passwordHash = await this.hasher.hash(body.newPassword);
    await this.dataSource.manager.update(
      User,
      { id: user.id },
      { passwordHash },
    );
    await this.sessions.destroyAllForUser(user.id, session?.id);
  }

  /** Cierra todas las sesiones del usuario, incluida la actual. */
  async logoutAll(user: User, res: Response): Promise<void> {
    await this.sessions.destroyAllForUser(user.id);
    this.sessions.clearCookie(res);
  }

  /**
   * Borra el usuario; su progreso y sus sesiones se van en cascada. Un
   * registrado confirma con su contraseña y un invitado con "BORRAR".
   */
  async deleteAccount(
    user: User,
    body: DeleteMeDto,
    res: Response,
  ): Promise<void> {
    if (user.kind === 'registered') {
      if (body.password === undefined) {
        throw new ValidationError([
          {
            field: 'password',
            messages: ['Escribe tu contraseña para borrar la cuenta.'],
          },
        ]);
      }
      await this.checkPassword(user, body.password);
    } else if (body.confirm !== DELETE_CONFIRMATION) {
      throw new ValidationError([
        {
          field: 'confirm',
          messages: [
            `Escribe ${DELETE_CONFIRMATION} para confirmar que borras la cuenta.`,
          ],
        },
      ]);
    }
    await this.dataSource.manager.delete(User, { id: user.id });
    this.sessions.clearCookie(res);
  }

  /** Exige un registrado con esa contraseña. */
  private async checkPassword(user: User, password: string): Promise<void> {
    if (user.kind !== 'registered' || !user.passwordHash) {
      throw notRegistered();
    }
    if (!(await this.hasher.verify(user.passwordHash, password))) {
      throw wrongPassword();
    }
  }

  /** 409 EMAIL_TAKEN si otro usuario ya tiene ese correo (sin mayúsculas). */
  private async ensureEmailFree(
    manager: EntityManager,
    email: string,
    userId: string,
  ): Promise<void> {
    const rows = await manager.query<unknown[]>(
      'SELECT 1 FROM users WHERE lower(email) = lower($1) AND id <> $2',
      [email, userId],
    );
    if (rows.length > 0) {
      throw emailTaken();
    }
  }

  /** Traduce la violación del índice único (carrera) a 409 EMAIL_TAKEN. */
  private async withEmailCheck<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (isUniqueViolation(error, EMAIL_UNIQUE_INDEX)) {
        throw emailTaken();
      }
      throw error;
    }
  }
}

function alreadyRegistered(): AppError {
  return new AppError(
    HttpStatus.CONFLICT,
    ErrorCode.ALREADY_REGISTERED,
    'Ya tienes una cuenta registrada.',
  );
}

function unauthenticated(): AppError {
  return new AppError(
    HttpStatus.UNAUTHORIZED,
    ErrorCode.UNAUTHENTICATED,
    'Inicia sesión para continuar.',
  );
}
