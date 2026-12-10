import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { localDateIn } from '../common/clock/local-date.js';
import { isNewSurvivalRecord } from '../survival/survival.rules.js';
import type { User } from '../users/user.entity.js';
import type { MeStatsDto } from './dto/stats.dto.js';
import { GamificationErrors } from './gamification.errors.js';
import {
  addPoints,
  type CompletionOutcome,
  completeSessionStats,
  type StatsState,
  toStatsView,
} from './stats.rules.js';
import { UserStats } from './user-stats.entity.js';

function stateOf(stats: UserStats): StatsState {
  return {
    totalPoints: stats.totalPoints,
    gameLevel: stats.gameLevel,
    currentStreak: stats.currentStreak,
    longestStreak: stats.longestStreak,
    lastStudyOn: stats.lastStudyOn,
  };
}

/**
 * Puntos totales, nivel de juego y racha (`user_stats`). Las escrituras
 * reciben el `EntityManager` de la transacción en curso y bloquean la fila.
 */
@Injectable()
export class GamificationService {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Estadísticas para mostrar (`GET /me/stats`). */
  async getStats(user: User): Promise<MeStatsDto> {
    const stats = await this.dataSource.manager.findOneBy(UserStats, {
      userId: user.id,
    });
    if (!stats) {
      throw GamificationErrors.statsMissing();
    }
    const today = localDateIn(user.timezone, this.clock.now());
    return toStatsView(stateOf(stats), today);
  }

  /** Estado actual, sin bloquear (p. ej. para un resumen ya guardado). */
  async read(manager: EntityManager, userId: string): Promise<StatsState> {
    const stats = await manager.findOneBy(UserStats, { userId });
    if (!stats) {
      throw GamificationErrors.statsMissing();
    }
    return stateOf(stats);
  }

  /** Suma los puntos de una respuesta y recalcula el nivel. */
  async addPoints(
    manager: EntityManager,
    userId: string,
    points: number,
  ): Promise<StatsState> {
    const stats = await this.lock(manager, userId);
    if (points <= 0) {
      return stateOf(stats);
    }
    return this.save(manager, stats, addPoints(stateOf(stats), points));
  }

  /** Récord de Supervivencia (aciertos de la mejor partida), sin bloquear. */
  async bestSurvivalScore(
    manager: EntityManager,
    userId: string,
  ): Promise<number> {
    const stats = await manager.findOneBy(UserStats, { userId });
    if (!stats) {
      throw GamificationErrors.statsMissing();
    }
    return stats.bestSurvivalScore;
  }

  /**
   * Guarda el puntaje de una partida de Supervivencia terminada: si supera el
   * récord (empatarlo no cuenta), lo reemplaza. No toca puntos ni racha.
   */
  async recordSurvivalScore(
    manager: EntityManager,
    userId: string,
    score: number,
  ): Promise<{ bestScore: number; isNewRecord: boolean }> {
    const stats = await this.lock(manager, userId);
    if (!isNewSurvivalRecord(score, stats.bestSurvivalScore)) {
      return { bestScore: stats.bestSurvivalScore, isNewRecord: false };
    }
    stats.bestSurvivalScore = score;
    await manager.save(stats);
    return { bestScore: score, isNewRecord: true };
  }

  /**
   * Cierre de una sesión completada `today`: bono de primera sesión del día,
   * racha y nivel. `sessionPoints` son los puntos de la sesión sin el bono.
   */
  async completeSession(
    manager: EntityManager,
    userId: string,
    sessionPoints: number,
    today: string,
  ): Promise<CompletionOutcome> {
    const stats = await this.lock(manager, userId);
    const { state, outcome } = completeSessionStats(
      stateOf(stats),
      sessionPoints,
      today,
    );
    await this.save(manager, stats, state);
    return outcome;
  }

  private async lock(
    manager: EntityManager,
    userId: string,
  ): Promise<UserStats> {
    const stats = await manager.findOne(UserStats, {
      where: { userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!stats) {
      throw GamificationErrors.statsMissing();
    }
    return stats;
  }

  private async save(
    manager: EntityManager,
    stats: UserStats,
    state: StatsState,
  ): Promise<StatsState> {
    Object.assign(stats, state);
    await manager.save(stats);
    return state;
  }
}
