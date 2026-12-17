import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, In } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { localDateIn } from '../common/clock/local-date.js';
import { gameConfig } from '../common/game.config.js';
import { TopicsService } from '../content/topics.service.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import { Word } from '../content/word.entity.js';
import {
  availableWordsWhere,
  visibleWordsWhere,
} from '../content/word-visibility.js';
import { challengeLevel } from '../common/level-window.js';
import { GamificationService } from '../gamification/gamification.service.js';
import { displayedStreak } from '../gamification/streak.rules.js';
import { ProgressAwardService } from '../progress-award/progress-award.service.js';
import { ReviewService } from '../review/review.service.js';
import type { User } from '../users/user.entity.js';
import { Attempt } from './attempt.entity.js';
import type {
  AnswerResultDto,
  CompleteSessionResponseDto,
  SessionSummaryDto,
  StudySessionDto,
} from './dto/study-session.dto.js';
import type { SubmitAnswerDto } from './dto/study-requests.dto.js';
import { gradeAnswer } from './answer-grading.js';
import type { Random } from './exercise.rules.js';
import { pointsForAnswer } from './points.rules.js';
import { RANDOM } from './random.js';
import {
  buildPlan,
  buildRetry,
  type DueReview,
  newWordsQuota,
  nothingToStudyReason,
  selectNewWords,
} from './session-plan.js';
import { StudySession } from './study-session.entity.js';
import {
  buildSummary,
  completionOutcome,
  planWordIds,
  retriesExhausted,
  toExerciseDto,
  toExerciseResult,
  toProgress,
  toStudySessionDto,
  type WordsById,
} from './study-session.view.js';
import type { SessionMode } from './study.enums.js';
import { StudyErrors } from './study.errors.js';

const OPEN_SESSION_INDEX = 'study_sessions_user_id_open_key';
const ATTEMPT_UNIQUE_INDEX = 'attempts_session_id_exercise_id_key';

export interface StartSessionOptions {
  /** Tema del que salen las palabras nuevas. */
  topicId?: string;
  /**
   * `daily` (por defecto) respeta el cupo diario; `extra` lo supera con un
   * tope diario; `challenge` trae solo nuevas del nivel siguiente.
   */
  mode?: SessionMode;
}

export interface StartSessionResult {
  session: StudySessionDto;
  /** `false` si se devolvió la sesión abierta que ya existía. */
  created: boolean;
}

/** Armado, lectura, respuesta y cierre de sesiones de estudio (spec 4 y 5). */
@Injectable()
export class StudySessionsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly review: ReviewService,
    private readonly topics: TopicsService,
    private readonly gamification: GamificationService,
    private readonly progressAward: ProgressAwardService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(RANDOM) private readonly random: Random,
  ) {}

  /**
   * Devuelve la sesión abierta del usuario o arma una nueva (spec 4.1). Si
   * hay una abierta, `topicId` y `mode` se ignoran.
   */
  async start(
    user: User,
    { topicId, mode = 'daily' }: StartSessionOptions = {},
  ): Promise<StartSessionResult> {
    const open = await this.findOpen(user.id);
    if (open) {
      return { session: await this.toDto(open, user), created: false };
    }
    if (topicId && !(await this.topics.exists(topicId))) {
      throw StudyErrors.topicNotFound();
    }

    try {
      const session = await this.dataSource.transaction((manager) =>
        this.createSession(manager, user, topicId ?? null, mode),
      );
      return { session: await this.toDto(session, user), created: true };
    } catch (error) {
      // Otra petición creó la sesión al mismo tiempo: se devuelve esa.
      if (isUniqueViolation(error, OPEN_SESSION_INDEX)) {
        const existing = await this.findOpen(user.id);
        if (existing) {
          return { session: await this.toDto(existing, user), created: false };
        }
      }
      throw error;
    }
  }

  /** La sesión, si es del usuario. */
  async get(user: User, id: string): Promise<StudySessionDto> {
    const session = await this.dataSource.manager.findOneBy(StudySession, {
      id,
      userId: user.id,
    });
    if (!session) {
      throw StudyErrors.sessionNotFound();
    }
    return this.toDto(session, user);
  }

  /**
   * Califica una respuesta. En una sola transacción, con la fila de la sesión
   * bloqueada: intento, `user_words`, plan y contadores de la sesión, y el
   * progreso (corte 5.1): puntos, nivel, racha y bono diario si es la primera
   * actividad del día, y logros.
   */
  answer(
    user: User,
    sessionId: string,
    { exerciseId, answer }: SubmitAnswerDto,
  ): Promise<AnswerResultDto> {
    return this.dataSource.transaction(async (manager) => {
      const session = await this.lockSession(manager, user.id, sessionId);
      if (session.status === 'completed') {
        throw StudyErrors.sessionAlreadyCompleted();
      }
      const index = session.plan.findIndex(
        (item) => item.exerciseId === exerciseId,
      );
      if (index < 0) {
        throw StudyErrors.exerciseNotFound();
      }
      const item = session.plan[index];
      if (item.answered) {
        throw StudyErrors.exerciseAlreadyAnswered();
      }

      const word = await manager.findOneByOrFail(Word, { id: item.wordId });
      const { answerGiven, isCorrect } = gradeAnswer(item, word, answer);

      const now = this.clock.now();
      const outcome = item.isRetry
        ? null
        : await this.review.applyAnswer(manager, {
            userId: user.id,
            wordId: word.id,
            isCorrect,
            today: localDateIn(user.timezone, now),
            now,
          });
      const points = pointsForAnswer({
        type: item.type,
        isCorrect,
        isRetry: item.isRetry,
        consecutiveCorrectBefore: session.consecutiveCorrect,
      });

      const attempt = manager.create(Attempt, {
        sessionId: session.id,
        userId: user.id,
        wordId: word.id,
        exerciseId,
        exerciseType: item.type,
        answerGiven,
        isCorrect,
        isRetry: item.isRetry,
        points: points.total,
        streakBonus: points.streakBonus,
        previousBox: outcome?.previousBox ?? null,
        newBox: outcome?.newBox ?? null,
        nextReviewOn: outcome?.nextReviewOn ?? null,
      });
      try {
        await manager.insert(Attempt, attempt);
      } catch (error) {
        if (isUniqueViolation(error, ATTEMPT_UNIQUE_INDEX)) {
          throw StudyErrors.exerciseAlreadyAnswered();
        }
        throw error;
      }

      const plan = session.plan.map((planItem, i) =>
        i === index ? { ...planItem, answered: true } : planItem,
      );
      const retry =
        !isCorrect && !item.isRetry && !retriesExhausted(plan, item.wordId)
          ? buildRetry(item, this.random, randomUUID)
          : null;
      if (retry) {
        plan.push(retry);
      }

      session.plan = plan;
      session.pointsEarned += points.total;
      session.consecutiveCorrect = points.consecutiveCorrectAfter;
      if (!item.isRetry) {
        if (isCorrect) {
          session.correctCount += 1;
        } else {
          session.wrongCount += 1;
        }
      }
      await manager.save(session);
      const progress = await this.progressAward.award(
        manager,
        user,
        points.total,
      );

      const words = await this.wordsById(
        manager,
        planWordIds(retry ? [item, retry] : [item]),
      );
      // Ya con el `wrongCount` de esta respuesta.
      const wrongCounts = retry
        ? await this.review.wrongCounts(manager, user.id, [retry.wordId])
        : undefined;
      return {
        ...toExerciseResult(item, word, attempt),
        retryExercise: retry
          ? toExerciseDto(retry, words, undefined, wrongCounts)
          : null,
        sessionProgress: toProgress(session),
        stats: {
          totalPoints: progress.totalPoints,
          gameLevel: progress.gameLevel,
        },
        progress,
      };
    });
  }

  /**
   * Cierra la sesión si todos sus ejercicios están respondidos y devuelve el
   * resumen. Desde el corte 5.1 no da bono diario ni mueve la racha (lo hace
   * la primera respuesta del día): solo evalúa logros. El resumen se guarda en
   * la sesión: completarla otra vez devuelve el mismo.
   */
  complete(user: User, sessionId: string): Promise<CompleteSessionResponseDto> {
    return this.dataSource.transaction(async (manager) => {
      const session = await this.lockSession(manager, user.id, sessionId);
      if (session.status === 'completed') {
        return {
          summary: await this.summaryOf(manager, session, user),
          newAchievements: [],
          progress: await this.progressAward.current(manager, user),
        };
      }
      if (session.plan.some((item) => !item.answered)) {
        throw StudyErrors.sessionNotFinished();
      }

      session.dailyBonus = 0;
      session.status = 'completed';
      session.completedAt = this.clock.now();
      // La sesión ya cuenta como completada para los logros.
      await manager.save(session);
      const progress = await this.progressAward.award(manager, user, 0, {
        activity: false,
      });

      const attempts = await manager.findBy(Attempt, {
        sessionId: session.id,
      });
      const words = await this.wordsById(manager, planWordIds(session.plan));
      const summary = buildSummary(
        session,
        attempts,
        words,
        completionOutcome(progress, session.pointsEarned),
      );
      session.summary = summary;
      await manager.save(session);
      return { summary, newAchievements: progress.newAchievements, progress };
    });
  }

  /**
   * Resumen de una sesión completada: el guardado al completarla. Los
   * guardados antes del corte 5 no tienen `isNewStreakRecord`: se lee como
   * `false`. Una sesión completada antes del corte 4 no tiene resumen; se arma
   * con sus contadores, sin bono, y con el nivel y la racha actuales como
   * "antes" y "después".
   */
  private async summaryOf(
    manager: EntityManager,
    session: StudySession,
    user: User,
  ): Promise<SessionSummaryDto> {
    if (session.summary) {
      return {
        ...session.summary,
        isNewStreakRecord: session.summary.isNewStreakRecord ?? false,
      };
    }
    const stats = await this.gamification.read(manager, user.id);
    const streak = displayedStreak(
      stats,
      localDateIn(user.timezone, this.clock.now()),
    );
    const attempts = await manager.findBy(Attempt, { sessionId: session.id });
    const words = await this.wordsById(manager, planWordIds(session.plan));
    return buildSummary(session, attempts, words, {
      dailyBonus: session.dailyBonus,
      levelBefore: stats.gameLevel,
      levelAfter: stats.gameLevel,
      streakBefore: streak,
      streakAfter: streak,
      isNewStreakRecord: false,
      totalPoints: stats.totalPoints,
    });
  }

  /** Id de la sesión abierta del usuario, o `null` si no tiene. */
  async openSessionId(userId: string): Promise<string | null> {
    const open = await this.dataSource.manager.findOne(StudySession, {
      select: { id: true },
      where: { userId, status: 'open' },
    });
    return open?.id ?? null;
  }

  private findOpen(userId: string): Promise<StudySession | null> {
    return this.dataSource.manager.findOneBy(StudySession, {
      userId,
      status: 'open',
    });
  }

  private async lockSession(
    manager: EntityManager,
    userId: string,
    id: string,
  ): Promise<StudySession> {
    const session = await manager.findOne(StudySession, {
      where: { id, userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!session) {
      throw StudyErrors.sessionNotFound();
    }
    return session;
  }

  private async createSession(
    manager: EntityManager,
    user: User,
    topicId: string | null,
    mode: SessionMode,
  ): Promise<StudySession> {
    const now = this.clock.now();
    const today = localDateIn(user.timezone, now);
    const { maxExercises } = gameConfig.session;
    const level = user.cefrLevel;

    // La sesión reto no trae repasos: solo palabras nuevas del nivel siguiente.
    const due =
      mode === 'challenge'
        ? []
        : await this.review.findDue(
            manager,
            user.id,
            today,
            maxExercises,
            level,
          );
    // Solo cuentan las palabras disponibles: las del reto quedan fuera del cupo.
    const seenToday = await this.review.countFirstSeenOn(
      manager,
      user.id,
      today,
      level,
    );
    // Tope diario de la sesión reto (D2): como mucho `challengeNewWords`
    // palabras del nivel siguiente por día local del usuario.
    const challengeSeenToday =
      mode === 'challenge'
        ? await this.review.countChallengeFirstSeenOn(
            manager,
            user.id,
            today,
            level,
          )
        : 0;
    const newQuota = newWordsQuota({
      mode,
      reviewCount: due.length,
      newWordsPerDay: user.newWordsPerDay,
      seenToday,
      challengeSeenToday,
    });

    // Los distractores salen de todo lo que ve el usuario (las del seed y las
    // suyas, de cualquier nivel): son significados en español y no enseñan
    // palabras nuevas. Los candidatos a nuevas, en cambio, salen solo de las
    // disponibles para su nivel (o del nivel siguiente, en `challenge`).
    const allWords = await manager.find(Word, {
      where: visibleWordsWhere(user.id),
      order: { id: 'ASC' },
    });
    const words = new Map(allWords.map((word) => [word.id, word]));
    const started = await this.review.startedWordIds(manager, user.id);
    const unseen = (word: Word): boolean =>
      !started.has(word.id) && (topicId === null || word.topicId === topicId);
    let newWords: Word[];
    if (mode === 'challenge') {
      const target = challengeLevel(level);
      const candidates = allWords.filter(
        (word) =>
          word.source === 'seed' && word.cefrLevel === target && unseen(word),
      );
      newWords = selectNewWords(
        candidates,
        target ?? level,
        newQuota,
        this.random,
      );
    } else {
      const available = await manager.find(Word, {
        select: { id: true },
        where: availableWordsWhere(user.id, level),
      });
      const availableIds = new Set(available.map((word) => word.id));
      const candidates = allWords.filter(
        (word) => availableIds.has(word.id) && unseen(word),
      );
      newWords = selectNewWords(
        candidates,
        level,
        newQuota,
        this.random,
        (word) => word.source === 'user',
      );
    }
    const reviews = due.flatMap((userWord): DueReview<Word>[] => {
      const word = words.get(userWord.wordId);
      return word ? [{ word, box: userWord.box }] : [];
    });
    if (reviews.length === 0 && newWords.length === 0) {
      throw StudyErrors.nothingToStudy(nothingToStudyReason(mode, newQuota));
    }

    const plan = buildPlan({
      reviews,
      newWords,
      pool: allWords,
      random: this.random,
      newId: randomUUID,
    });
    return manager.save(
      manager.create(StudySession, {
        userId: user.id,
        topicId,
        status: 'open',
        plan,
        startedAt: now,
        completedAt: null,
        pointsEarned: 0,
        dailyBonus: 0,
        correctCount: 0,
        wrongCount: 0,
        consecutiveCorrect: 0,
        summary: null,
      }),
    );
  }

  private async toDto(
    session: StudySession,
    user: User,
  ): Promise<StudySessionDto> {
    const manager = this.dataSource.manager;
    const attempts = await manager.findBy(Attempt, { sessionId: session.id });
    const words = await this.wordsById(manager, planWordIds(session.plan));
    const summary =
      session.status === 'completed'
        ? await this.summaryOf(manager, session, user)
        : null;
    const wrongCounts = await this.review.wrongCounts(
      manager,
      user.id,
      session.plan.map((item) => item.wordId),
    );
    return toStudySessionDto(session, attempts, words, summary, wrongCounts);
  }

  private async wordsById(
    manager: EntityManager,
    ids: string[],
  ): Promise<WordsById> {
    const words =
      ids.length > 0 ? await manager.findBy(Word, { id: In(ids) }) : [];
    return new Map(words.map((word) => [word.id, word]));
  }
}
