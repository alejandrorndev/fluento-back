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
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(user: User): Promise<DashboardDto> {
    const now = this.clock.now();
    const today = localDateIn(user.timezone, now);
    const manager = this.dataSource.manager;
    const [
      stats,
      counts,
      totalWords,
      unseenAvailable,
      openSessionId,
      grammar,
      dialogues,
      stories,
      achievements,
      listening,
      pronunciation,
      levelUp,
    ] = await Promise.all([
      this.gamification.getStats(user),
      this.review.counts(manager, user.id, today, user.cefrLevel),
      this.words.count(user.id),
      this.review.countUnseenAvailable(manager, user.id, user.cefrLevel),
      this.studySessions.openSessionId(user.id),
      this.grammar.summary(user),
      this.dialogues.summary(user),
      this.stories.summary(user),
      this.achievements.summary(user.id),
      this.listening.summary(user),
      this.pronunciation.summary(user.id),
      this.levelUp.suggestion(user, now),
    ]);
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
      levelUp,
      grammar,
      dialogues,
      stories,
      listening,
      pronunciation,
      achievements,
    };
  }
}
