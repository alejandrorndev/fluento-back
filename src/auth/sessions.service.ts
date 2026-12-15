import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request, Response } from 'express';
import { LessThanOrEqual, Not, type Repository } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { appConfig, type AppConfigType } from '../common/config/app.config.js';
import type { UserKind } from '../users/user-kind.js';
import { User } from '../users/user.entity.js';
import { authConfig } from './auth.config.js';
import type { AuthSession } from './auth-session.js';
import { Session } from './session.entity.js';
import {
  readSessionToken,
  SESSION_COOKIE,
  sessionCookieOptions,
} from './session-cookie.js';
import { generateSessionToken, sha256Hex } from './token.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Largo máximo del User-Agent guardado. */
const USER_AGENT_MAX = 512;

/** Duración de la sesión según el tipo de usuario. */
export function sessionDurationMs(kind: UserKind): number {
  return authConfig.sessionDays[kind] * DAY_MS;
}

/**
 * Vencimiento de una sesión usada en `now`: `now` + la duración del tipo, sin
 * pasar del tope absoluto del registrado (`registeredMaxDays` desde que se
 * creó la sesión). El invitado no tiene tope.
 */
export function sessionExpiry(
  kind: UserKind,
  createdAt: Date,
  now: Date,
): Date {
  const sliding = now.getTime() + sessionDurationMs(kind);
  if (kind !== 'registered') return new Date(sliding);
  const absolute = createdAt.getTime() + authConfig.registeredMaxDays * DAY_MS;
  return new Date(Math.min(sliding, absolute));
}

/** Sesión vigente resuelta a partir de una cookie. */
export interface ResolvedSession {
  session: AuthSession;
  user: User;
}

function toAuthSession(session: Session): AuthSession {
  return {
    id: session.id,
    userId: session.userId,
    expiresAt: session.expiresAt,
  };
}

/**
 * Crea, resuelve, renueva y borra sesiones, y escribe la cookie. Lo usan el
 * `SessionGuard` y los endpoints de auth (cortes 14 y 15).
 */
@Injectable()
export class SessionsService {
  constructor(
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(appConfig.KEY) private readonly config: AppConfigType,
  ) {}

  /**
   * Crea una sesión para el usuario y pone la cookie. Aprovecha para borrar
   * las sesiones vencidas del mismo usuario.
   */
  async create(
    userId: string,
    kind: UserKind,
    res: Response,
    userAgent?: string | null,
  ): Promise<AuthSession> {
    const now = this.clock.now();
    const token = generateSessionToken();
    const expiresAt = sessionExpiry(kind, now, now);
    await this.sessions.delete({
      userId,
      expiresAt: LessThanOrEqual(now),
    });
    const session = await this.sessions.save(
      this.sessions.create({
        userId,
        tokenHash: sha256Hex(token),
        createdAt: now,
        expiresAt,
        lastUsedAt: now,
        userAgent: userAgent ? userAgent.slice(0, USER_AGENT_MAX) : null,
      }),
    );
    await this.users.update({ id: userId }, { lastSeenAt: now });
    this.setCookie(res, token, expiresAt.getTime() - now.getTime());
    return toAuthSession(session);
  }

  /** Borra la sesión; con `res`, también limpia la cookie. */
  async destroy(sessionId: string, res?: Response): Promise<void> {
    await this.sessions.delete({ id: sessionId });
    if (res) this.clearCookie(res);
  }

  /** Borra todas las sesiones del usuario, salvo `exceptSessionId` si se da. */
  async destroyAllForUser(
    userId: string,
    exceptSessionId?: string,
  ): Promise<void> {
    await this.sessions.delete(
      exceptSessionId ? { userId, id: Not(exceptSessionId) } : { userId },
    );
  }

  /** Borra `oldSessionId` (si hay) y crea una sesión nueva con su cookie. */
  async rotate(
    oldSessionId: string | null,
    userId: string,
    kind: UserKind,
    res: Response,
    userAgent?: string | null,
  ): Promise<AuthSession> {
    if (oldSessionId) await this.sessions.delete({ id: oldSessionId });
    return this.create(userId, kind, res, userAgent);
  }

  /**
   * Borra la sesión de la cookie del request, si hay (vigente o no). No toca
   * la cookie: quien llama la reemplaza o la limpia.
   */
  async destroyFromRequest(req: Request): Promise<void> {
    const token = readSessionToken(req);
    if (token) await this.sessions.delete({ tokenHash: sha256Hex(token) });
  }

  /**
   * Busca la sesión vigente del token. Si venció, la borra y devuelve null.
   * Renueva el vencimiento (y la cookie, si se da `res`) como mucho una vez
   * cada `authConfig.renewEveryMs`.
   */
  async resolve(
    token: string,
    res?: Response,
  ): Promise<ResolvedSession | null> {
    const session = await this.sessions.findOne({
      where: { tokenHash: sha256Hex(token) },
      relations: { user: true },
    });
    if (!session?.user) return null;
    const now = this.clock.now();
    if (session.expiresAt.getTime() <= now.getTime()) {
      await this.sessions.delete({ id: session.id });
      return null;
    }
    const { user } = session;
    if (
      now.getTime() - session.lastUsedAt.getTime() >=
      authConfig.renewEveryMs
    ) {
      // Con el tope absoluto del registrado, el vencimiento puede no moverse.
      session.expiresAt = sessionExpiry(user.kind, session.createdAt, now);
      session.lastUsedAt = now;
      await this.sessions.update(
        { id: session.id },
        { expiresAt: session.expiresAt, lastUsedAt: now },
      );
      await this.users.update({ id: user.id }, { lastSeenAt: now });
      user.lastSeenAt = now;
      if (res) {
        this.setCookie(res, token, session.expiresAt.getTime() - now.getTime());
      }
    }
    return { session: toAuthSession(session), user };
  }

  /** Borra la cookie de sesión del navegador. */
  clearCookie(res: Response): void {
    res.clearCookie(SESSION_COOKIE, this.cookieOptions());
  }

  private setCookie(res: Response, token: string, maxAgeMs: number): void {
    res.cookie(SESSION_COOKIE, token, {
      ...this.cookieOptions(),
      maxAge: maxAgeMs,
    });
  }

  private cookieOptions() {
    return sessionCookieOptions(this.config.cookieSecure);
  }
}
