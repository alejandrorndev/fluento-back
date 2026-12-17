import { Inject, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AchievementsService } from '../achievements/achievements.service.js';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { localDateIn } from '../common/clock/local-date.js';
import { GamificationService } from '../gamification/gamification.service.js';
import { displayedStreak } from '../gamification/streak.rules.js';
import type { User } from '../users/user.entity.js';
import { DailyGoalsService } from './daily-goals.service.js';
import type { ProgressUpdateDto } from './dto/progress-update.dto.js';

/** Opciones de `ProgressAwardService.award`. */
export interface AwardOptions {
  /** `false` = suma puntos sin contar como actividad del día. Por omisión `true`. */
  activity?: boolean;
}

/**
 * Punto único para otorgar progreso (corte 5.1): puntos, racha, bono diario
 * y logros. Lo usan todos los módulos al puntuar una respuesta y al completar.
 */
@Injectable()
export class ProgressAwardService {
  constructor(
    private readonly gamification: GamificationService,
    private readonly achievements: AchievementsService,
    private readonly dailyGoals: DailyGoalsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * En la transacción de quien llama: bloquea `user_stats`, registra la
   * actividad de hoy (racha y bono diario si es la primera del día), suma
   * `points` (>= 0), otorga el bonus de las metas del día si esta acción
   * cumplió la última (inicio H; sus puntos entran en `totalPoints`, no en
   * `pointsAwarded`) y evalúa logros. Escribe antes lo que deba contar para
   * los logros y las metas (respuesta, sesión completada...) con el mismo
   * `manager`.
   */
  async award(
    manager: EntityManager,
    user: User,
    points: number,
    opts: AwardOptions = {},
  ): Promise<ProgressUpdateDto> {
    const today = localDateIn(user.timezone, this.clock.now());
    const recorded = await this.gamification.recordActivity(
      manager,
      user.id,
      points,
      today,
      opts.activity ?? true,
    );
    const { outcome } = recorded;
    const withBonus = await this.dailyGoals.settle(
      manager,
      user,
      today,
      recorded.dailyBonusOn,
    );
    const state = withBonus ?? recorded.state;
    const newAchievements = await this.achievements.evaluate(manager, user.id);
    return {
      pointsAwarded: outcome.pointsAwarded,
      dailyBonus: outcome.dailyBonus,
      totalPoints: state.totalPoints,
      gameLevel: state.gameLevel,
      currentStreak: displayedStreak(state, today),
      streakExtended: outcome.streakExtended,
      newAchievements,
    };
  }

  /**
   * Fuera de una acción (al leer el panel): en su propia transacción, bloquea
   * `user_stats` y otorga el bonus de las metas del día si están cumplidas y
   * no se dio hoy (p. ej. la meta de palabras nuevas se cumplió al bajar el
   * cupo en `PATCH /me`). Evalúa logros si lo dio. Devuelve si lo dio.
   */
  settleDailyBonus(manager: EntityManager, user: User): Promise<boolean> {
    const today = localDateIn(user.timezone, this.clock.now());
    return manager.transaction(async (tx) => {
      const dailyBonusOn = await this.gamification.lockDailyBonusOn(
        tx,
        user.id,
      );
      const state = await this.dailyGoals.settle(tx, user, today, dailyBonusOn);
      if (!state) return false;
      await this.achievements.evaluate(tx, user.id);
      return true;
    });
  }

  /**
   * Progreso actual sin otorgar nada ni evaluar logros (p. ej. para repetir
   * una respuesta idempotente): puntos y bono en 0, `streakExtended: false`,
   * `newAchievements: []`. No bloquea.
   */
  async current(
    manager: EntityManager,
    user: User,
  ): Promise<ProgressUpdateDto> {
    const today = localDateIn(user.timezone, this.clock.now());
    const state = await this.gamification.read(manager, user.id);
    return {
      pointsAwarded: 0,
      dailyBonus: 0,
      totalPoints: state.totalPoints,
      gameLevel: state.gameLevel,
      currentStreak: displayedStreak(state, today),
      streakExtended: false,
      newAchievements: [],
    };
  }
}
