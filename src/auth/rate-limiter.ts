import { Inject, Injectable, Optional } from '@nestjs/common';
import type { RateLimitRule } from './auth.config.js';

/** Resultado de contar un intento. */
export type RateLimitResult =
  | { allowed: true; remaining: number }
  | { allowed: false; retryAfterSeconds: number };

interface Window {
  count: number;
  /** Instante (ms) en que la ventana termina y el contador vuelve a cero. */
  resetAt: number;
}

export interface RateLimiterOptions {
  /** Cada cuánto (ms) se barren las ventanas vencidas, como mínimo. */
  pruneEveryMs?: number;
  /** Tope de claves en memoria; al alcanzarlo se rechazan las claves nuevas. */
  maxKeys?: number;
}

/** Token opcional de `RateLimiterOptions`. */
export const RATE_LIMITER_OPTIONS = Symbol('RATE_LIMITER_OPTIONS');

const DEFAULT_PRUNE_EVERY_MS = 60 * 1000;
const DEFAULT_MAX_KEYS = 50_000;

/**
 * Límite de intentos en memoria con ventana fija por clave (p. ej.
 * `recover:203.0.113.7`). No conoce el reloj: quien llama pasa `nowMs`, que en
 * la app sale de `CLOCK`.
 *
 * La memoria queda acotada: las ventanas vencidas se barren como mucho cada
 * `pruneEveryMs`, y si aun así se llega a `maxKeys` se rechazan las claves
 * nuevas (nunca se reinicia un contador activo).
 */
@Injectable()
export class RateLimiter {
  private readonly windows = new Map<string, Window>();
  private readonly pruneEveryMs: number;
  private readonly maxKeys: number;
  private lastPruneAt = Number.NEGATIVE_INFINITY;

  constructor(
    @Optional()
    @Inject(RATE_LIMITER_OPTIONS)
    options: RateLimiterOptions | null = null,
  ) {
    this.pruneEveryMs = options?.pruneEveryMs ?? DEFAULT_PRUNE_EVERY_MS;
    this.maxKeys = options?.maxKeys ?? DEFAULT_MAX_KEYS;
  }

  /**
   * Cuenta un intento de `key`. Si ya se gastaron los `rule.max` de la ventana,
   * no lo cuenta y dice cuántos segundos faltan para que se abra la siguiente.
   *
   * Con la memoria llena (y sin ventanas vencidas que barrer) NO descarta
   * contadores activos, que reiniciaría el límite de alguien: rechaza la
   * clave nueva hasta que se libere espacio.
   */
  hit(key: string, rule: RateLimitRule, nowMs: number): RateLimitResult {
    this.maybePrune(nowMs);

    const current = this.windows.get(key);
    if (!current || current.resetAt <= nowMs) {
      if (current) {
        this.windows.delete(key);
      } else if (this.windows.size >= this.maxKeys) {
        this.prune(nowMs);
        if (this.windows.size >= this.maxKeys) {
          return {
            allowed: false,
            retryAfterSeconds: this.fullRetryAfter(nowMs),
          };
        }
      }
      this.windows.set(key, { count: 1, resetAt: nowMs + rule.windowMs });
      return { allowed: true, remaining: rule.max - 1 };
    }

    if (current.count >= rule.max) {
      return {
        allowed: false,
        retryAfterSeconds: secondsUntil(current.resetAt, nowMs),
      };
    }

    current.count += 1;
    return { allowed: true, remaining: rule.max - current.count };
  }

  /**
   * Segundos que faltan si `key` ya agotó la regla; null si aún le quedan
   * intentos. No cuenta nada.
   */
  blockedFor(key: string, rule: RateLimitRule, nowMs: number): number | null {
    const current = this.windows.get(key);
    if (!current || current.resetAt <= nowMs || current.count < rule.max) {
      return null;
    }
    return secondsUntil(current.resetAt, nowMs);
  }

  /** Borra las ventanas vencidas en `nowMs`. */
  prune(nowMs: number): void {
    this.lastPruneAt = nowMs;
    for (const [key, window] of this.windows) {
      if (window.resetAt <= nowMs) {
        this.windows.delete(key);
      }
    }
  }

  /** Olvida todos los contadores. */
  reset(): void {
    this.windows.clear();
  }

  /** Claves en memoria (para pruebas y diagnóstico). */
  get size(): number {
    return this.windows.size;
  }

  private maybePrune(nowMs: number): void {
    if (nowMs - this.lastPruneAt >= this.pruneEveryMs) {
      this.prune(nowMs);
    }
  }

  /** Con la memoria llena: hasta que venza la ventana más próxima. */
  private fullRetryAfter(nowMs: number): number {
    let soonest = Number.POSITIVE_INFINITY;
    for (const window of this.windows.values()) {
      soonest = Math.min(soonest, window.resetAt);
    }
    return Number.isFinite(soonest) ? secondsUntil(soonest, nowMs) : 1;
  }
}

function secondsUntil(resetAt: number, nowMs: number): number {
  return Math.max(1, Math.ceil((resetAt - nowMs) / 1000));
}
