import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { contentLevelLocked } from '../common/errors/content-level.errors.js';
import { type LevelState, unlockLevel } from '../common/level-window.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import { ProgressAwardService } from '../progress-award/progress-award.service.js';
import type { Random } from '../study/exercise.rules.js';
import { RANDOM } from '../study/random.js';
import { User } from '../users/user.entity.js';
import type {
  DashboardGrammarDto,
  GrammarAnswerResultDto,
  GrammarAttemptDto,
  GrammarAttemptResultDto,
  GrammarExerciseDto,
  GrammarExerciseResultDto,
  GrammarLessonDto,
  GrammarLessonSummaryDto,
} from './dto/grammar.dto.js';
import type {
  GrammarAnswerDto,
  SubmitGrammarAttemptDto,
} from './dto/grammar-requests.dto.js';
import {
  GrammarAttempt,
  OPEN_ATTEMPT_INDEX,
} from './grammar-attempt.entity.js';
import { GrammarLesson } from './grammar-lesson.entity.js';
import type { GrammarLessonStatus } from './grammar.enums.js';
import { GrammarErrors } from './grammar.errors.js';
import {
  answerPoints,
  buildAttemptExercises,
  finishBonus,
  gradeAnswer,
  gradeAttempt,
  isPassed,
  lacksTranslations,
  lessonStatuses,
  withLessonTranslations,
} from './grammar.rules.js';
import type { AttemptExercise } from './grammar.types.js';
import { UserGrammarLesson } from './user-grammar-lesson.entity.js';

/** Una lección con el estado y el progreso del usuario. */
interface LessonView {
  lesson: GrammarLesson;
  status: GrammarLessonStatus;
  levelState: LevelState;
  review: boolean;
  bestScore: number | null;
  openAttemptId: string | null;
}

/** Lo que hace falta del usuario para su camino: id y nivel. */
type PathUser = Pick<User, 'id' | 'cefrLevel'>;

/** Resultado de `startAttempt`: el intento y si se creó ahora. */
export interface StartGrammarAttemptResult {
  attempt: GrammarAttemptDto;
  created: boolean;
}

/**
 * Lecciones e intentos de Gramática (fase 2, corte 8; corte 5.1). Cada
 * respuesta se guarda y puntúa al momento (`ProgressAwardService.award`:
 * puntos, racha, bono diario y logros); terminar el intento solo suma el bono
 * de primera aprobación. No toca el repaso espaciado.
 */
@Injectable()
export class GrammarService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly progressAward: ProgressAwardService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(RANDOM) private readonly random: Random,
  ) {}

  /** El camino de lecciones con su estado (`GET /grammar/lessons`). */
  async list(user: User): Promise<GrammarLessonSummaryDto[]> {
    const views = await this.lessonViews(this.dataSource.manager, user);
    return views.map(toSummaryDto);
  }

  /**
   * Explicación, tabla y ejemplos. Una lección bloqueada por nivel se puede
   * ver (200 con `levelState = locked`, como diálogos e historias, D7): el
   * bloqueo por nivel solo impide empezar un intento nuevo. 403
   * `GRAMMAR_LESSON_LOCKED` si falta aprobar la anterior de su camino.
   */
  async detail(user: User, slug: string): Promise<GrammarLessonDto> {
    const view = await this.findLesson(this.dataSource.manager, user, slug);
    if (view.levelState !== 'locked' && view.status === 'locked') {
      throw GrammarErrors.lessonLocked();
    }
    const { explanationEs, table, examples } = view.lesson.content;
    return { ...toSummaryDto(view), explanationEs, table, examples };
  }

  /**
   * Empieza un intento, o devuelve el abierto de esa lección (con lo ya
   * respondido) para continuarlo. Uno nuevo lleva los ejercicios con ids
   * opacos y las opciones y palabras barajadas.
   */
  async startAttempt(
    user: User,
    slug: string,
  ): Promise<StartGrammarAttemptResult> {
    const manager = this.dataSource.manager;
    const view = await this.findLesson(manager, user, slug);
    const { lesson } = view;
    // Un intento abierto se puede terminar aunque la lección haya quedado
    // bloqueada (p. ej. al bajar de nivel, D7): se devuelve para continuarlo.
    const open = await this.findOpenAttempt(manager, user.id, lesson.id);
    if (open) {
      return { attempt: toAttemptDto(open, lesson), created: false };
    }
    assertUnlocked(view);

    const exercises = buildAttemptExercises(
      lesson.exercises,
      this.random,
      randomUUID,
    );
    try {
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
      return { attempt: toAttemptDto(attempt, lesson), created: true };
    } catch (error) {
      // Otra petición lo creó al mismo tiempo: se devuelve ese.
      if (isUniqueViolation(error, OPEN_ATTEMPT_INDEX)) {
        const existing = await this.findOpenAttempt(
          manager,
          user.id,
          lesson.id,
        );
        if (existing) {
          return {
            attempt: toAttemptDto(existing, lesson),
            created: false,
          };
        }
      }
      throw error;
    }
  }

  /** El intento con lo ya respondido, si es del usuario (para continuar). */
  async getAttempt(user: User, attemptId: string): Promise<GrammarAttemptDto> {
    const attempt = await this.dataSource.manager.findOne(GrammarAttempt, {
      where: { id: attemptId, userId: user.id },
      relations: { lesson: true },
    });
    if (!attempt) {
      throw GrammarErrors.attemptNotFound();
    }
    // Solo lectura: la traducción que falte se completa en la respuesta, sin
    // guardarla (se guarda al responder o terminar).
    return toAttemptDto(attempt, attempt.lesson);
  }

  /**
   * Guarda y corrige la respuesta de un ejercicio y otorga sus puntos al
   * momento. En una transacción con el intento bloqueado: cada ejercicio se
   * responde una sola vez.
   */
  answer(
    user: User,
    attemptId: string,
    answer: GrammarAnswerDto,
  ): Promise<GrammarAnswerResultDto> {
    return this.dataSource.transaction(async (manager) => {
      const attempt = await this.lockOpenAttempt(manager, user.id, attemptId);
      await this.fillLessonTranslations(manager, attempt);
      const index = attempt.exercises.findIndex(
        (exercise) => exercise.exerciseId === answer.exerciseId,
      );
      if (index === -1) {
        throw GrammarErrors.exerciseNotFound();
      }
      const exercise = attempt.exercises[index];
      if (exercise.outcome !== null) {
        throw GrammarErrors.exerciseAlreadyAnswered();
      }
      const graded = gradeAnswer(exercise, answer);
      if (!graded.ok) {
        throw GrammarErrors.invalidAnswers(graded.problems);
      }

      const points = answerPoints(graded.outcome.correct);
      const answered: AttemptExercise = {
        ...exercise,
        outcome: graded.outcome,
      };
      attempt.exercises = attempt.exercises.map((current, i) =>
        i === index ? answered : current,
      );
      attempt.pointsAwarded += points;
      await manager.save(attempt);

      const progress = await this.progressAward.award(manager, user, points);
      return {
        result: toResultDto(answered),
        pointsAwarded: points,
        answered: attempt.exercises.filter((e) => e.outcome !== null).length,
        total: attempt.total,
        attemptPoints: attempt.pointsAwarded,
        progress,
      };
    });
  }

  /**
   * Termina el intento con las respuestas guardadas. En una transacción, con
   * el intento y el progreso de la lección bloqueados: resultado, mejor
   * puntaje, aprobación, lección desbloqueada y solo el bono de primera
   * aprobación. Por compatibilidad acepta en el cuerpo las respuestas de los
   * ejercicios que aún no tienen una guardada; esos aciertos suman aquí.
   */
  submit(
    user: User,
    attemptId: string,
    body: SubmitGrammarAttemptDto = {},
  ): Promise<GrammarAttemptResultDto> {
    return this.dataSource.transaction(async (manager) => {
      const attempt = await this.lockOpenAttempt(manager, user.id, attemptId);
      await this.fillLessonTranslations(manager, attempt);

      // Ejercicios sin respuesta guardada: se corrigen con las del cuerpo.
      // Las del cuerpo para ejercicios ya respondidos se ignoran.
      const pending = attempt.exercises.filter((e) => e.outcome === null);
      const answeredIds = new Set(
        attempt.exercises
          .filter((e) => e.outcome !== null)
          .map((e) => e.exerciseId),
      );
      const graded = gradeAttempt(
        pending,
        (body.answers ?? []).filter((a) => !answeredIds.has(a.exerciseId)),
      );
      if (!graded.ok) {
        throw GrammarErrors.invalidAnswers(graded.problems);
      }
      const outcomes = new Map(
        pending.map((e, i) => [e.exerciseId, graded.outcomes[i]]),
      );
      const exercises: AttemptExercise[] = attempt.exercises.map(
        (exercise) => ({
          ...exercise,
          outcome: exercise.outcome ?? outcomes.get(exercise.exerciseId)!,
        }),
      );
      const newlyCorrect = graded.outcomes.filter((o) => o.correct).length;
      const score = exercises.filter((e) => e.outcome!.correct).length;
      const passed = isPassed(score, attempt.total);
      const now = this.clock.now();

      const lessonProgress = await this.lockProgress(
        manager,
        user.id,
        attempt.lessonId,
      );
      const firstPass = passed && lessonProgress.passedAt === null;
      lessonProgress.attempts += 1;
      lessonProgress.bestScore = Math.max(lessonProgress.bestScore, score);
      if (firstPass) {
        lessonProgress.passedAt = now;
      }
      await manager.save(lessonProgress);

      const pointsAwarded =
        newlyCorrect * answerPoints(true) + finishBonus(firstPass);
      attempt.exercises = exercises;
      attempt.status = 'submitted';
      attempt.score = score;
      attempt.pointsAwarded += pointsAwarded;
      attempt.submittedAt = now;
      await manager.save(attempt);

      const unlocked = firstPass
        ? await this.unlockedBy(manager, user, attempt.lessonId)
        : null;
      // Terminar no es responder: solo cuenta como actividad del día si se
      // corrigieron respuestas en esta llamada (compatibilidad).
      const progress = await this.progressAward.award(
        manager,
        user,
        pointsAwarded,
        { activity: pending.length > 0 },
      );

      return {
        score,
        total: attempt.total,
        passed,
        pointsAwarded,
        attemptPoints: attempt.pointsAwarded,
        firstPass,
        bestScore: lessonProgress.bestScore,
        unlockedLesson: unlocked
          ? { slug: unlocked.slug, title: unlocked.title }
          : null,
        results: exercises.map(toResultDto),
        stats: {
          totalPoints: progress.totalPoints,
          gameLevel: progress.gameLevel,
        },
        newAchievements: progress.newAchievements,
        progress,
      };
    });
  }

  /**
   * Bloque `grammar` del panel: próxima lección (la primera abierta de su
   * camino, sin contar el repaso) y lecciones aprobadas. Acepta el usuario
   * (con su nivel) o, por compatibilidad, solo su id: entonces lee el nivel.
   */
  async summary(user: PathUser | string): Promise<DashboardGrammarDto> {
    const manager = this.dataSource.manager;
    const pathUser =
      typeof user === 'string'
        ? await manager.findOneOrFail(User, {
            select: { id: true, cefrLevel: true },
            where: { id: user },
          })
        : user;
    const views = await this.lessonViews(manager, pathUser);
    const next = views.find(
      (view) => view.status === 'available' && !view.review,
    );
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
    user: PathUser,
  ): Promise<LessonView[]> {
    const userId = user.id;
    const [lessons, progress, open] = await Promise.all([
      manager.find(GrammarLesson, { order: { order: 'ASC' } }),
      manager.findBy(UserGrammarLesson, { userId }),
      manager.find(GrammarAttempt, {
        select: { id: true, lessonId: true },
        where: { userId, status: 'open' },
        order: { startedAt: 'ASC' },
      }),
    ]);
    // El más reciente gana si quedara más de uno (no debería, por el índice).
    const openByLesson = new Map(open.map((row) => [row.lessonId, row.id]));
    const byLesson = new Map(progress.map((row) => [row.lessonId, row]));
    const passedIds = new Set(
      progress
        .filter((row) => row.passedAt !== null)
        .map((row) => row.lessonId),
    );
    const states = lessonStatuses(lessons, passedIds, user.cefrLevel);
    return lessons.map((lesson, index) => ({
      lesson,
      ...states[index],
      bestScore: byLesson.get(lesson.id)?.bestScore ?? null,
      openAttemptId: openByLesson.get(lesson.id) ?? null,
    }));
  }

  /** La lección por `slug` con su estado: 404 si no existe. */
  private async findLesson(
    manager: EntityManager,
    user: PathUser,
    slug: string,
  ): Promise<LessonView> {
    const view = (await this.lessonViews(manager, user)).find(
      (candidate) => candidate.lesson.slug === slug,
    );
    if (!view) {
      throw GrammarErrors.lessonNotFound();
    }
    return view;
  }

  /** El intento abierto del usuario en la lección, si hay. */
  private findOpenAttempt(
    manager: EntityManager,
    userId: string,
    lessonId: string,
  ): Promise<GrammarAttempt | null> {
    return manager.findOne(GrammarAttempt, {
      where: { userId, lessonId, status: 'open' },
      order: { startedAt: 'DESC' },
    });
  }

  /**
   * El intento del usuario, bloqueado: 404 si no existe o es de otro, 409 si
   * ya se terminó.
   */
  private async lockOpenAttempt(
    manager: EntityManager,
    userId: string,
    attemptId: string,
  ): Promise<GrammarAttempt> {
    const attempt = await manager.findOne(GrammarAttempt, {
      where: { id: attemptId, userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!attempt) {
      throw GrammarErrors.attemptNotFound();
    }
    if (attempt.status === 'submitted') {
      throw GrammarErrors.attemptSubmitted();
    }
    return attempt;
  }

  /**
   * Intento antiguo (algún `choice` sin `translationEs`): la toma de la
   * lección (`withLessonTranslations`) para que el resultado la muestre y
   * quede guardada con el intento. Solo entonces consulta la lección.
   */
  private async fillLessonTranslations(
    manager: EntityManager,
    attempt: GrammarAttempt,
  ): Promise<void> {
    if (!lacksTranslations(attempt.exercises)) return;
    const lesson = await manager.findOne(GrammarLesson, {
      select: { id: true, exercises: true },
      where: { id: attempt.lessonId },
    });
    attempt.exercises = withLessonTranslations(
      attempt.exercises,
      lesson?.exercises ?? [],
    );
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

  /**
   * Lección que se abre al aprobar por primera vez `lessonId` (ya guardada la
   * aprobación): la siguiente de su camino (su nivel y el reto), si ahora está
   * `available`. Aprobar una de repaso no abre ninguna.
   */
  private async unlockedBy(
    manager: EntityManager,
    user: PathUser,
    lessonId: string,
  ): Promise<GrammarLesson | null> {
    const views = await this.lessonViews(manager, user);
    const index = views.findIndex((view) => view.lesson.id === lessonId);
    if (index === -1 || !inPath(views[index])) return null;
    const next = views.slice(index + 1).find(inPath);
    return next?.status === 'available' ? next.lesson : null;
  }
}

/** Lección del camino secuencial: su nivel o el reto (ni repaso ni locked). */
function inPath(view: LessonView): boolean {
  return !view.review && view.levelState !== 'locked';
}

/**
 * 403 si la lección está bloqueada: `CONTENT_LEVEL_LOCKED` si es por nivel
 * (con el nivel que la abre) y `GRAMMAR_LESSON_LOCKED` si falta aprobar la
 * anterior del camino.
 */
function assertUnlocked(view: LessonView): void {
  if (view.levelState === 'locked') {
    throw contentLevelLocked(unlockLevel(view.lesson.cefrLevel));
  }
  if (view.status === 'locked') {
    throw GrammarErrors.lessonLocked();
  }
}

function toSummaryDto({
  lesson,
  status,
  levelState,
  review,
  bestScore,
  openAttemptId,
}: LessonView): GrammarLessonSummaryDto {
  return {
    slug: lesson.slug,
    order: lesson.order,
    title: lesson.title,
    cefrLevel: lesson.cefrLevel,
    summaryEs: lesson.summaryEs,
    status,
    levelState,
    review,
    bestScore,
    total: lesson.exercises.length,
    openAttemptId,
  };
}

/**
 * El intento para el cliente: ejercicios sin respuesta y lo ya respondido.
 * Los resultados de un intento antiguo toman `translationEs` de la lección.
 */
function toAttemptDto(
  attempt: GrammarAttempt,
  lesson: Pick<GrammarLesson, 'slug' | 'exercises'>,
): GrammarAttemptDto {
  const exercises = withLessonTranslations(attempt.exercises, lesson.exercises);
  return {
    id: attempt.id,
    lessonSlug: lesson.slug,
    total: attempt.total,
    status: attempt.status,
    exercises: exercises.map(toExerciseDto),
    results: exercises
      .filter((exercise) => exercise.outcome !== null)
      .map(toResultDto),
    attemptPoints: attempt.pointsAwarded,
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
    // Ya rellenada desde la lección (withLessonTranslations) si faltaba.
    translationEs:
      exercise.type === 'choice' ? (exercise.translationEs ?? null) : null,
  };
}
