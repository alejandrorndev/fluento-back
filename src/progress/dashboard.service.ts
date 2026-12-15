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
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(user: User): Promise<DashboardDto> {
    const today = localDateIn(user.timezone, this.clock.now());
    const [
      stats,
      counts,
      totalWords,
      openSessionId,
      grammar,
      dialogues,
      stories,
      achievements,
      listening,
      pronunciation,
    ] = await Promise.all([
      this.gamification.getStats(user),
      this.review.counts(this.dataSource.manager, user.id, today),
      this.words.count(user.id),
      this.studySessions.openSessionId(user.id),
      this.grammar.summary(user.id),
      this.dialogues.summary(user),
      this.stories.summary(user),
      this.achievements.summary(user.id),
      this.listening.summary(user),
      this.pronunciation.summary(user.id),
    ]);
    return {
      user: toMeSummary(user),
      stats,
      ...buildDashboardProgress({
        counts,
        totalWords,
        newWordsPerDay: user.newWordsPerDay,
        openSessionId,
      }),
      grammar,
      dialogues,
      stories,
      listening,
      pronunciation,
      achievements,
    };
  }
}
