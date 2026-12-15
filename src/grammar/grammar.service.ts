import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, MoreThan } from 'typeorm';
import { AchievementsService } from '../achievements/achievements.service.js';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { GamificationService } from '../gamification/gamification.service.js';
import type { Random } from '../study/exercise.rules.js';
import { RANDOM } from '../study/random.js';
import type { User } from '../users/user.entity.js';
import type {
  DashboardGrammarDto,
  GrammarAttemptDto,
  GrammarAttemptResultDto,
  GrammarExerciseDto,
  GrammarExerciseResultDto,
  GrammarLessonDto,
  GrammarLessonSummaryDto,
} from './dto/grammar.dto.js';
import type { SubmitGrammarAttemptDto } from './dto/grammar-requests.dto.js';
import { GrammarAttempt } from './grammar-attempt.entity.js';
import { GrammarLesson } from './grammar-lesson.entity.js';
import type { GrammarLessonStatus } from './grammar.enums.js';
import { GrammarErrors } from './grammar.errors.js';
import {
  buildAttemptExercises,
  gradeAttempt,
  grammarPoints,
  isPassed,
  lessonStatuses,
} from './grammar.rules.js';
import type { AttemptExercise } from './grammar.types.js';
import { UserGrammarLesson } from './user-grammar-lesson.entity.js';

/** Una lección con el estado y el progreso del usuario. */
interface LessonView {
  lesson: GrammarLesson;
  status: GrammarLessonStatus;
  bestScore: number | null;
}

/**
 * Lecciones e intentos de Gramática (fase 2, corte 8). Los puntos se suman
 * con `addPoints`; no toca la racha, el bono diario ni el repaso espaciado.
 */
@Injectable()
export class GrammarService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly gamification: GamificationService,
    private readonly achievements: AchievementsService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(RANDOM) private readonly random: Random,
  ) {}

  /** El camino de lecciones con su estado (`GET /grammar/lessons`). */
  async list(user: User): Promise<GrammarLessonSummaryDto[]> {
    const views = await this.lessonViews(this.dataSource.manager, user.id);
    return views.map(toSummaryDto);
  }

  /** Explicación, tabla y ejemplos; 403 si está bloqueada. */
  async detail(user: User, slug: string): Promise<GrammarLessonDto> {
    const view = await this.unlockedLesson(
      this.dataSource.manager,
      user.id,
      slug,
    );
    const { explanationEs, table, examples } = view.lesson.content;
    return { ...toSummaryDto(view), explanationEs, table, examples };
  }

  /**
   * Empieza un intento nuevo: ejercicios de la lección con ids opacos y las
   * opciones y palabras barajadas. Cada llamada crea uno nuevo.
   */
  async startAttempt(user: User, slug: string): Promise<GrammarAttemptDto> {
    const manager = this.dataSource.manager;
    const { lesson } = await this.unlockedLesson(manager, user.id, slug);
    const exercises = buildAttemptExercises(
      lesson.exercises,
      this.random,
      randomUUID,
    );
    const attempt = await manager.save(
      manager.create(GrammarAttempt, {
        userId: user.id,
        lessonId: lesson.id,
        exercises,
        status: 'open',
        score: null,
        total: exercises.length,
        pointsAwarded: 0,
        startedAt: this.clock.now(),
        submittedAt: null,
      }),
    );
    return {
      id: attempt.id,
      lessonSlug: lesson.slug,
      total: attempt.total,
      exercises: exercises.map(toExerciseDto),
    };
  }

  /**
   * Corrige y cierra el intento. En una transacción, con el intento y el
   * progreso de la lección bloqueados: resultado, mejor puntaje, aprobación,
   * puntos (`addPoints`) y lección desbloqueada.
   */
  submit(
    user: User,
    attemptId: string,
    { answers }: SubmitGrammarAttemptDto,
  ): Promise<GrammarAttemptResultDto> {
    return this.dataSource.transaction(async (manager) => {
      const attempt = await manager.findOne(GrammarAttempt, {
        where: { id: attemptId, userId: user.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!attempt) {
        throw GrammarErrors.attemptNotFound();
      }
      if (attempt.status === 'submitted') {
        throw GrammarErrors.attemptSubmitted();
      }

      const graded = gradeAttempt(attempt.exercises, answers);
      if (!graded.ok) {
        throw GrammarErrors.invalidAnswers(graded.problems);
      }
      const exercises: AttemptExercise[] = attempt.exercises.map(
        (exercise, index) => ({ ...exercise, outcome: graded.outcomes[index] }),
      );
      const score = graded.outcomes.filter((o) => o.correct).length;
      const passed = isPassed(score, attempt.total);
      const now = this.clock.now();

      const progress = await this.lockProgress(
        manager,
        user.id,
        attempt.lessonId,
      );
      const firstPass = passed && progress.passedAt === null;
      progress.attempts += 1;
      progress.bestScore = Math.max(progress.bestScore, score);
      if (firstPass) {
        progress.passedAt = now;
      }
      await manager.save(progress);

      const pointsAwarded = grammarPoints(score, firstPass);
      attempt.exercises = exercises;
      attempt.status = 'submitted';
      attempt.score = score;
      attempt.pointsAwarded = pointsAwarded;
      attempt.submittedAt = now;
      await manager.save(attempt);

      const stats = await this.gamification.addPoints(
        manager,
        user.id,
        pointsAwarded,
      );
      const unlocked = firstPass
        ? await this.nextLesson(manager, attempt.lessonId)
        : null;
      const newAchievements = await this.achievements.evaluate(
        manager,
        user.id,
      );

      return {
        score,
        total: attempt.total,
        passed,
        pointsAwarded,
        firstPass,
        bestScore: progress.bestScore,
        unlockedLesson: unlocked
          ? { slug: unlocked.slug, title: unlocked.title }
          : null,
        results: exercises.map(toResultDto),
        stats: { totalPoints: stats.totalPoints, gameLevel: stats.gameLevel },
        newAchievements,
      };
    });
  }

  /** Bloque `grammar` del panel: próxima lección y lecciones aprobadas. */
  async summary(userId: string): Promise<DashboardGrammarDto> {
    const views = await this.lessonViews(this.dataSource.manager, userId);
    const next = views.find((view) => view.status === 'available');
    return {
      nextLesson: next
        ? {
            slug: next.lesson.slug,
            title: next.lesson.title,
            cefrLevel: next.lesson.cefrLevel,
            order: next.lesson.order,
          }
        : null,
      passed: views.filter((view) => view.status === 'passed').length,
      total: views.length,
    };
  }

  /** Todas las lecciones por `order`, con el estado y progreso del usuario. */
  private async lessonViews(
    manager: EntityManager,
    userId: string,
  ): Promise<LessonView[]> {
    const [lessons, progress] = await Promise.all([
      manager.find(GrammarLesson, { order: { order: 'ASC' } }),
      manager.findBy(UserGrammarLesson, { userId }),
    ]);
    const byLesson = new Map(progress.map((row) => [row.lessonId, row]));
    const passedIds = new Set(
      progress
        .filter((row) => row.passedAt !== null)
        .map((row) => row.lessonId),
    );
    const statuses = lessonStatuses(lessons, passedIds);
    return lessons.map((lesson, index) => ({
      lesson,
      status: statuses[index],
      bestScore: byLesson.get(lesson.id)?.bestScore ?? null,
    }));
  }

  /** La lección por `slug`: 404 si no existe, 403 si está bloqueada. */
  private async unlockedLesson(
    manager: EntityManager,
    userId: string,
    slug: string,
  ): Promise<LessonView> {
    const view = (await this.lessonViews(manager, userId)).find(
      (candidate) => candidate.lesson.slug === slug,
    );
    if (!view) {
      throw GrammarErrors.lessonNotFound();
    }
    if (view.status === 'locked') {
      throw GrammarErrors.lessonLocked();
    }
    return view;
  }

  /** Progreso del usuario en la lección, creado si falta y bloqueado. */
  private async lockProgress(
    manager: EntityManager,
    userId: string,
    lessonId: string,
  ): Promise<UserGrammarLesson> {
    await manager
      .createQueryBuilder()
      .insert()
      .into(UserGrammarLesson)
      .values({ userId, lessonId })
      .orIgnore()
      .execute();
    return manager.findOneOrFail(UserGrammarLesson, {
      where: { userId, lessonId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  /** La lección que sigue a `lessonId` en el camino, si hay. */
  private async nextLesson(
    manager: EntityManager,
    lessonId: string,
  ): Promise<GrammarLesson | null> {
    const current = await manager.findOneByOrFail(GrammarLesson, {
      id: lessonId,
    });
    return manager.findOne(GrammarLesson, {
      where: { order: MoreThan(current.order) },
      order: { order: 'ASC' },
    });
  }
}

function toSummaryDto({
  lesson,
  status,
  bestScore,
}: LessonView): GrammarLessonSummaryDto {
  return {
    slug: lesson.slug,
    order: lesson.order,
    title: lesson.title,
    cefrLevel: lesson.cefrLevel,
    summaryEs: lesson.summaryEs,
    status,
    bestScore,
    total: lesson.exercises.length,
  };
}

/** Ejercicio sin respuesta ni resultado, para el cliente. */
function toExerciseDto(exercise: AttemptExercise): GrammarExerciseDto {
  if (exercise.type === 'choice') {
    return {
      exerciseId: exercise.exerciseId,
      type: 'choice',
      promptEn: exercise.promptEn,
      options: exercise.options.map(({ optionId, text }) => ({
        id: optionId,
        text,
      })),
    };
  }
  return {
    exerciseId: exercise.exerciseId,
    type: 'order',
    promptEs: exercise.promptEs,
    words: exercise.words.map(({ wordId, text }) => ({ id: wordId, text })),
  };
}

function toResultDto(exercise: AttemptExercise): GrammarExerciseResultDto {
  const outcome = exercise.outcome!;
  return {
    exerciseId: exercise.exerciseId,
    type: exercise.type,
    correct: outcome.correct,
    answerGiven: outcome.answerGiven,
    correctAnswer: exercise.answer,
    explanationEs: exercise.explanationEs,
  };
}
