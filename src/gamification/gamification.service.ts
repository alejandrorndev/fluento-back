import { Inject, Injectable } from '@nestjs/common';
import { Between, DataSource, type EntityManager } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { localDateIn } from '../common/clock/local-date.js';
import { isNewSurvivalRecord } from '../survival/survival.rules.js';
import type { User } from '../users/user.entity.js';
import type { MeStatsDto } from './dto/stats.dto.js';
import { GamificationErrors } from './gamification.errors.js';
import {
  type ActivityOutcome,
  addPoints,
  recordActivity,
  type StatsState,
  toStatsView,
} from './stats.rules.js';
import { UserStats } from './user-stats.entity.js';
import { UserStudyDay } from './user-study-day.entity.js';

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

  /**
   * Suma puntos y recalcula el nivel, sin racha ni bono diario. Para puntuar
   * respuestas usa `ProgressAwardService.award` (corte 5.1).
   */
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

  /**
   * Registra una actividad del usuario `today` (su zona): bloquea la fila,
   * suma `points` y, si es la primera actividad del día, el bono diario, la
   * racha y el día en `user_study_days` (semana del panel). Idempotente el
   * mismo día. Con `activity: false` solo suma puntos. Devuelve además
   * `dailyBonusOn` (bonus de las metas del día) de la fila bloqueada.
   */
  async recordActivity(
    manager: EntityManager,
    userId: string,
    points: number,
    today: string,
    activity = true,
  ): Promise<{
    state: StatsState;
    outcome: ActivityOutcome;
    dailyBonusOn: string | null;
  }> {
    const stats = await this.lock(manager, userId);
    const result = recordActivity(stateOf(stats), points, today, activity);
    if (
      result.outcome.pointsAwarded > 0 ||
      result.outcome.dailyBonus > 0 ||
      result.outcome.streakExtended
    ) {
      await this.save(manager, stats, result.state);
    }
    if (result.outcome.streakExtended) {
      await manager
        .createQueryBuilder()
        .insert()
        .into(UserStudyDay)
        .values({ userId, day: today })
        .orIgnore()
        .execute();
    }
    return { ...result, dailyBonusOn: stats.dailyBonusOn };
  }

  /**
   * Otorga el bonus de las metas del día (`points`) si aún no se dio `today`:
   * bloquea la fila, marca `dailyBonusOn = today` y suma los puntos con
   * `addPoints` (recalcula el nivel). Idempotente: con la fila bloqueada, dos
   * llamadas el mismo día solo suman una vez. `awarded` dice si lo dio esta
   * llamada.
   */
  async awardDailyBonus(
    manager: EntityManager,
    userId: string,
    today: string,
    points: number,
  ): Promise<{ state: StatsState; awarded: boolean }> {
    const stats = await this.lock(manager, userId);
    if (stats.dailyBonusOn === today) {
      return { state: stateOf(stats), awarded: false };
    }
    stats.dailyBonusOn = today;
    const state = await this.save(
      manager,
      stats,
      addPoints(stateOf(stats), points),
    );
    return { state, awarded: true };
  }

  /**
   * Bloquea la fila (como las escrituras) y devuelve `dailyBonusOn`: para
   * decidir el bonus de las metas del día dentro de una transacción.
   */
  async lockDailyBonusOn(
    manager: EntityManager,
    userId: string,
  ): Promise<string | null> {
    return (await this.lock(manager, userId)).dailyBonusOn;
  }

  /** Último día en que se dio el bonus de las metas del día, sin bloquear. */
  async dailyBonusOn(
    manager: EntityManager,
    userId: string,
  ): Promise<string | null> {
    const stats = await manager.findOne(UserStats, {
      select: { id: true, dailyBonusOn: true },
      where: { userId },
    });
    if (!stats) {
      throw GamificationErrors.statsMissing();
    }
    return stats.dailyBonusOn;
  }

  /**
   * Días entre `from` y `to` (inclusive, `YYYY-MM-DD`) que contaron para la
   * racha (`user_study_days`), en orden.
   */
  async studyDays(
    manager: EntityManager,
    userId: string,
    from: string,
    to: string,
  ): Promise<string[]> {
    const rows = await manager.find(UserStudyDay, {
      select: { day: true },
      where: { userId, day: Between(from, to) },
      order: { day: 'ASC' },
    });
    return rows.map((row) => row.day);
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
