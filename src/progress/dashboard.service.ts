import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AchievementsService } from '../achievements/achievements.service.js';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { localDateIn } from '../common/clock/local-date.js';
import { WordsService } from '../content/words.service.js';
import { DialoguesService } from '../dialogues/dialogues.service.js';
import { GamificationService } from '../gamification/gamification.service.js';
import { GrammarService } from '../grammar/grammar.service.js';
import { ListeningService } from '../listening/listening.service.js';
import { buildWeek, weekRange } from '../gamification/week.rules.js';
import {
  dailyBonusView,
  shouldAwardDailyBonus,
} from '../progress-award/daily-goals.rules.js';
import { DailyGoalsService } from '../progress-award/daily-goals.service.js';
import { ProgressAwardService } from '../progress-award/progress-award.service.js';
import { PronunciationService } from '../pronunciation/pronunciation.service.js';
import { ReviewService } from '../review/review.service.js';
import { StoriesService } from '../stories/stories.service.js';
import { StudySessionsService } from '../study/study-sessions.service.js';
import { toMeSummary } from '../users/dto/me.dto.js';
import type { User } from '../users/user.entity.js';
import { buildDashboardProgress } from './dashboard.rules.js';
import type { DashboardDto } from './dto/dashboard.dto.js';
import { LevelUpService } from './level-up.service.js';

/** Panel de inicio: progreso del usuario y lo que toca hoy (spec 5.1). */
@Injectable()
export class DashboardService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly gamification: GamificationService,
    private readonly review: ReviewService,
    private readonly words: WordsService,
    private readonly studySessions: StudySessionsService,
    private readonly grammar: GrammarService,
    private readonly achievements: AchievementsService,
    private readonly dialogues: DialoguesService,
    private readonly stories: StoriesService,
    private readonly listening: ListeningService,
    private readonly pronunciation: PronunciationService,
    private readonly levelUp: LevelUpService,
    private readonly dailyGoals: DailyGoalsService,
    private readonly progressAward: ProgressAwardService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(user: User): Promise<DashboardDto> {
    const now = this.clock.now();
    const today = localDateIn(user.timezone, now);
    const manager = this.dataSource.manager;
    const { from, to } = weekRange(today);
    const countsPromise = this.review.counts(
      manager,
      user.id,
      today,
      user.cefrLevel,
    );
    const unseenPromise = this.review.countUnseenAvailable(
      manager,
      user.id,
      user.cefrLevel,
    );
    const goalsPromise = Promise.all([countsPromise, unseenPromise]).then(
      ([counts, unseenAvailable]) =>
        this.dailyGoals.goals(manager, user, today, {
          due: counts.due,
          seenToday: counts.firstSeenToday,
          unseenAvailable,
        }),
    );
    const [
      statsRead,
      counts,
      totalWords,
      unseenAvailable,
      openSessionId,
      grammar,
      dialogues,
      stories,
      achievementsRead,
      listening,
      pronunciation,
      levelOverview,
      dailyGoals,
      dailyBonusOnRead,
      studyDays,
    ] = await Promise.all([
      this.gamification.getStats(user),
      countsPromise,
      this.words.count(user.id),
      unseenPromise,
      this.studySessions.openSessionId(user.id),
      this.grammar.summary(user),
      this.dialogues.summary(user),
      this.stories.summary(user),
      this.achievements.summary(user.id),
      this.listening.summary(user),
      this.pronunciation.summary(user.id),
      this.levelUp.overview(user, now),
      goalsPromise,
      this.gamification.dailyBonusOn(manager, user.id),
      this.gamification.studyDays(manager, user.id, from, to),
    ]);
    let stats = statsRead;
    let achievements = achievementsRead;
    let dailyBonusOn = dailyBonusOnRead;
    // Respaldo: las metas se cumplieron sin una acción que diera el bonus
    // (p. ej. bajó el cupo de palabras nuevas). Se da aquí, una sola vez.
    if (shouldAwardDailyBonus(dailyGoals, dailyBonusOn, today)) {
      if (await this.progressAward.settleDailyBonus(manager, user)) {
        [stats, achievements] = await Promise.all([
          this.gamification.getStats(user),
          this.achievements.summary(user.id),
        ]);
      }
      dailyBonusOn = await this.gamification.dailyBonusOn(manager, user.id);
    }
    return {
      user: { ...toMeSummary(user), levelSource: user.levelSource ?? null },
      stats,
      ...buildDashboardProgress({
        counts,
        totalWords,
        unseenAvailable,
        newWordsPerDay: user.newWordsPerDay,
        openSessionId,
      }),
      week: buildWeek(today, studyDays),
      dailyGoals,
      dailyBonus: dailyBonusView(dailyBonusOn, today),
      levelUp: levelOverview.levelUp,
      levelProgress: levelOverview.levelProgress,
      grammar,
      dialogues,
      stories,
      listening,
      pronunciation,
      achievements,
    };
  }
}
