import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { gameConfig } from '../common/game.config.js';
import { DialogueRun } from '../dialogues/dialogue-run.entity.js';
import { GamificationService } from '../gamification/gamification.service.js';
import type { StatsState } from '../gamification/stats.rules.js';
import { ReviewService } from '../review/review.service.js';
import { StudySession } from '../study/study-session.entity.js';
import type { User } from '../users/user.entity.js';
import {
  buildDailyGoals,
  dailyBonusAwarded,
  type DailyGoal,
  type DailyGoals,
  dialogueGoal,
  type NewWordsGoalInput,
  newWordsGoal,
  projectedSessionSize,
  sessionGoal,
  shouldAwardDailyBonus,
} from './daily-goals.rules.js';

/**
 * Conteos de hoy que también usa el panel: repasos vencidos, palabras
 * disponibles vistas hoy y disponibles sin ver.
 */
export interface TodayCounts extends Pick<
  NewWordsGoalInput,
  'seenToday' | 'unseenAvailable'
> {
  due: number;
}

/**
 * `"<alias>.<column>"` cae en el día local `:goalsDay` de la zona
 * `:goalsTimezone`, con límites de instante (usa el índice).
 */
function inLocalDay(column: string): string {
  return (
    `${column} >= (CAST(:goalsDay AS date)::timestamp AT TIME ZONE :goalsTimezone) ` +
    `AND ${column} < ((CAST(:goalsDay AS date) + 1)::timestamp AT TIME ZONE :goalsTimezone)`
  );
}

/**
 * Metas del día del panel (inicio H) y su bonus. Lee las tablas de cada
 * módulo (sesiones, `user_words`, partidas de diálogo) con el reloj de la
 * app: `completedAt`, `firstSeenOn` y `finishedAt` los fija el `CLOCK`.
 */
@Injectable()
export class DailyGoalsService {
  constructor(
    private readonly gamification: GamificationService,
    private readonly review: ReviewService,
  ) {}

  /**
   * Las tres metas de `today` (día local del usuario). `counts` evita
   * repetir los conteos si quien llama ya los tiene.
   */
  async goals(
    manager: EntityManager,
    user: User,
    today: string,
    counts?: TodayCounts,
  ): Promise<DailyGoals> {
    const load = this.countsLoader(manager, user, today, counts);
    const [session, words, dialogue] = await Promise.all([
      this.sessionGoal(manager, user, today, load),
      this.newWordsGoal(user, load),
      this.dialogueGoal(manager, user, today),
    ]);
    return buildDailyGoals(session, words, dialogue);
  }

  /**
   * En la transacción de quien llama, con `user_stats` ya bloqueada: si las
   * tres metas de `today` están cumplidas y el bonus aún no se dio, lo otorga
   * (`gameConfig.dailyBonus.points`). Corta en la primera meta sin cumplir
   * (la consulta de palabras nuevas, la más cara, va al final). Devuelve el
   * estado tras el bonus, o `null` si no lo dio.
   */
  async settle(
    manager: EntityManager,
    user: User,
    today: string,
    dailyBonusOn: string | null,
  ): Promise<StatsState | null> {
    if (dailyBonusAwarded(dailyBonusOn, today)) {
      return null;
    }
    const load = this.countsLoader(manager, user, today);
    const dialogue = await this.dialogueGoal(manager, user, today);
    if (!dialogue.completed) return null;
    const session = await this.sessionGoal(manager, user, today, load);
    if (!session.completed) return null;
    const words = await this.newWordsGoal(user, load);
    const goals = buildDailyGoals(session, words, dialogue);
    if (!shouldAwardDailyBonus(goals, dailyBonusOn, today)) {
      return null;
    }
    const { state, awarded } = await this.gamification.awardDailyBonus(
      manager,
      user.id,
      today,
      gameConfig.dailyBonus.points,
    );
    return awarded ? state : null;
  }

  /**
   * Lee los conteos de hoy una sola vez y solo si hacen falta (o usa los que
   * ya tiene quien llama).
   */
  private countsLoader(
    manager: EntityManager,
    user: User,
    today: string,
    counts?: TodayCounts,
  ): () => Promise<TodayCounts> {
    let pending: Promise<TodayCounts> | null = counts
      ? Promise.resolve(counts)
      : null;
    return () => {
      pending ??= Promise.all([
        this.review.counts(manager, user.id, today, user.cefrLevel),
        this.review.countUnseenAvailable(manager, user.id, user.cefrLevel),
      ]).then(([read, unseenAvailable]) => ({
        due: read.due,
        seenToday: read.firstSeenToday,
        unseenAvailable,
      }));
      return pending;
    };
  }

  private async sessionGoal(
    manager: EntityManager,
    user: User,
    today: string,
    load: () => Promise<TodayCounts>,
  ): Promise<DailyGoal> {
    const sessions = await manager
      .getRepository(StudySession)
      .createQueryBuilder('session')
      .select([
        'session.id',
        'session.status',
        'session.plan',
        'session.correctCount',
        'session.wrongCount',
      ])
      .where('session.userId = :userId', { userId: user.id })
      .andWhere(
        `(session.status = 'open' OR (session.status = 'completed' AND ${inLocalDay('session.completedAt')}))`,
        { goalsDay: today, goalsTimezone: user.timezone },
      )
      .getMany();
    const completed = sessions.filter((s) => s.status === 'completed');
    const open = sessions.find((s) => s.status === 'open');
    // Sin sesión hoy: el tamaño que tendría la del día (objetivo estable).
    let projectedSize = 0;
    if (completed.length === 0 && !open) {
      const counts = await load();
      projectedSize = projectedSessionSize({
        ...counts,
        newWordsPerDay: user.newWordsPerDay,
      });
    }
    return sessionGoal({
      projectedSize,
      completedTodayExercises:
        completed.length > 0
          ? completed.reduce((sum, s) => sum + s.correctCount + s.wrongCount, 0)
          : null,
      open: open
        ? {
            answered: open.correctCount + open.wrongCount,
            size: open.plan.filter((item) => !item.isRetry).length,
          }
        : null,
    });
  }

  private async newWordsGoal(
    user: User,
    load: () => Promise<TodayCounts>,
  ): Promise<DailyGoal> {
    const { seenToday, unseenAvailable } = await load();
    return newWordsGoal({
      seenToday,
      unseenAvailable,
      perDay: user.newWordsPerDay,
    });
  }

  private async dialogueGoal(
    manager: EntityManager,
    user: User,
    today: string,
  ): Promise<DailyGoal> {
    const completed = await manager
      .getRepository(DialogueRun)
      .createQueryBuilder('run')
      .where('run.userId = :userId', { userId: user.id })
      .andWhere("run.status = 'completed'")
      .andWhere(inLocalDay('run.finishedAt'), {
        goalsDay: today,
        goalsTimezone: user.timezone,
      })
      .getCount();
    return dialogueGoal(completed);
  }
}
