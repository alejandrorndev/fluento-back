import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, In } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { gameConfig } from '../common/game.config.js';
import { Word } from '../content/word.entity.js';
import { visibleWordsWhere } from '../content/word-visibility.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import { GamificationService } from '../gamification/gamification.service.js';
import type { ProgressUpdateDto } from '../progress-award/dto/progress-update.dto.js';
import { ProgressAwardService } from '../progress-award/progress-award.service.js';
import { ReviewService } from '../review/review.service.js';
import { gradeAnswer } from '../study/answer-grading.js';
import type { SubmitAnswerDto } from '../study/dto/study-requests.dto.js';
import { exerciseTypeForBox, type Random } from '../study/exercise.rules.js';
import { RANDOM } from '../study/random.js';
import { buildExercise, type PlanItem } from '../study/session-plan.js';
import {
  correctAnswerFor,
  planWordIds,
  toExerciseDto,
  type WordsById,
} from '../study/study-session.view.js';
import type { User } from '../users/user.entity.js';
import type { ExerciseDto } from '../study/dto/study-session.dto.js';
import type {
  SurvivalAbandonResultDto,
  SurvivalAnswerResultDto,
  SurvivalRunDto,
  SurvivalStatusDto,
} from './dto/survival.dto.js';
import { SurvivalRun } from './survival-run.entity.js';
import type { SurvivalFinishedReason } from './survival.enums.js';
import { SurvivalErrors } from './survival.errors.js';
import {
  applySurvivalAnswer,
  isSurvivalUnlocked,
  pickNextWord,
  survivalAnswerPoints,
  survivalOwedPoints,
} from './survival.rules.js';

const OPEN_RUN_INDEX = 'survival_runs_user_id_open_key';

export interface StartRunResult {
  run: SurvivalRunDto;
  /** `false` si se devolvió la partida abierta que ya existía. */
  created: boolean;
}

/**
 * Partidas de Supervivencia (fase 2, corte 6). No toca el repaso espaciado
 * (`user_words` solo se lee). Desde el corte 5.1 cada acierto acredita sus
 * puntos al instante con `ProgressAwardService.award`, y toda respuesta
 * cuenta como actividad (racha y bono diario); terminar la partida solo
 * registra el récord y evalúa logros (no hay bono final).
 */
@Injectable()
export class SurvivalService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly review: ReviewService,
    private readonly gamification: GamificationService,
    private readonly progress: ProgressAwardService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(RANDOM) private readonly random: Random,
  ) {}

  /** Desbloqueo, récord y partida abierta (`GET /survival`). */
  async status(user: User): Promise<SurvivalStatusDto> {
    const manager = this.dataSource.manager;
    // Solo las palabras empezadas disponibles: las pausadas no cuentan.
    const startedWords = await this.review.countStartedAvailable(
      manager,
      user.id,
      user.cefrLevel,
    );
    const bestScore = await this.gamification.bestSurvivalScore(
      manager,
      user.id,
    );
    const open = await manager.findOne(SurvivalRun, {
      select: { id: true },
      where: { userId: user.id, status: 'open' },
    });
    return {
      unlocked: isSurvivalUnlocked(startedWords),
      startedWords,
      requiredWords: gameConfig.survival.unlockStartedWords,
      bestScore,
      openRunId: open?.id ?? null,
    };
  }

  /** Devuelve la partida abierta del usuario o empieza una nueva. */
  async start(user: User): Promise<StartRunResult> {
    const open = await this.findOpen(user.id);
    if (open) {
      return { run: await this.toDto(open), created: false };
    }
    try {
      const run = await this.dataSource.transaction((manager) =>
        this.createRun(manager, user),
      );
      return { run: await this.toDto(run), created: true };
    } catch (error) {
      // Otra petición creó la partida al mismo tiempo: se devuelve esa.
      if (isUniqueViolation(error, OPEN_RUN_INDEX)) {
        const existing = await this.findOpen(user.id);
        if (existing) {
          return { run: await this.toDto(existing), created: false };
        }
      }
      throw error;
    }
  }

  /** La partida, si es del usuario. */
  async get(user: User, id: string): Promise<SurvivalRunDto> {
    const run = await this.dataSource.manager.findOneBy(SurvivalRun, {
      id,
      userId: user.id,
    });
    if (!run) {
      throw SurvivalErrors.runNotFound();
    }
    return this.toDto(run);
  }

  /**
   * Califica la respuesta al ejercicio vigente. En una sola transacción, con
   * la fila de la partida bloqueada: vidas, aciertos, siguiente ejercicio,
   * los puntos del acierto (0 si falla, que igual es actividad) y, si la
   * partida termina, el récord en `user_stats`.
   */
  answer(
    user: User,
    runId: string,
    { exerciseId, answer }: SubmitAnswerDto,
  ): Promise<SurvivalAnswerResultDto> {
    return this.dataSource.transaction(async (manager) => {
      const run = await this.lockRun(manager, user.id, runId);
      const current = run.currentExercise;
      if (run.status === 'finished' || !current) {
        throw SurvivalErrors.runFinished();
      }
      if (current.exerciseId !== exerciseId) {
        throw SurvivalErrors.exerciseAlreadyAnswered();
      }

      const word = await manager.findOneByOrFail(Word, { id: current.wordId });
      const { isCorrect } = gradeAnswer(current, word, answer);
      const { lives, score, lost } = applySurvivalAnswer(run, isCorrect);
      const points = survivalAnswerPoints(run.score, score);
      run.lives = lives;
      run.score = score;
      run.pointsAwarded += points;

      let reason: SurvivalFinishedReason | null = lost ? 'lost' : null;
      let next: PlanItem | null = null;
      if (!reason) {
        next = await this.nextExercise(manager, user, run.usedWordIds);
        if (next) {
          run.usedWordIds = [...run.usedWordIds, next.wordId];
        } else {
          reason = 'cleared';
        }
      }
      run.currentExercise = next;

      let isNewRecord = false;
      let owed = 0;
      if (reason) {
        ({ isNewRecord, owed } = await this.finish(manager, run, reason));
      } else {
        await manager.save(run);
      }
      // Después del récord, para que `award` evalúe los logros con él.
      const progress = await this.progress.award(manager, user, points + owed);

      return {
        correct: isCorrect,
        correctAnswer: {
          term: word.term,
          meaningEs: word.meaningEs,
          text: correctAnswerFor(current, word),
        },
        lives: run.lives,
        score: run.score,
        finished: reason !== null,
        finishedReason: run.finishedReason,
        pointsAwarded: run.pointsAwarded,
        isNewRecord,
        nextExercise: next
          ? await this.exerciseDto(manager, user.id, next)
          : null,
        newAchievements: progress.newAchievements,
        progress,
      };
    });
  }

  /**
   * Termina la partida a pedido del usuario. Sus puntos ya se acreditaron en
   * cada acierto: registra el récord y evalúa logros, sin contar como
   * actividad.
   */
  abandon(user: User, runId: string): Promise<SurvivalAbandonResultDto> {
    return this.dataSource.transaction(async (manager) => {
      const run = await this.lockRun(manager, user.id, runId);
      if (run.status === 'finished') {
        throw SurvivalErrors.runFinished();
      }
      const { owed } = await this.finish(manager, run, 'abandoned');
      const progress: ProgressUpdateDto = await this.progress.award(
        manager,
        user,
        owed,
        { activity: false },
      );
      return {
        ...(await this.toDto(run, manager)),
        newAchievements: progress.newAchievements,
        progress,
      };
    });
  }

  private findOpen(userId: string): Promise<SurvivalRun | null> {
    return this.dataSource.manager.findOneBy(SurvivalRun, {
      userId,
      status: 'open',
    });
  }

  private async lockRun(
    manager: EntityManager,
    userId: string,
    id: string,
  ): Promise<SurvivalRun> {
    const run = await manager.findOne(SurvivalRun, {
      where: { id, userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!run) {
      throw SurvivalErrors.runNotFound();
    }
    return run;
  }

  private async createRun(
    manager: EntityManager,
    user: User,
  ): Promise<SurvivalRun> {
    const startedWords = await this.review.countStartedAvailable(
      manager,
      user.id,
      user.cefrLevel,
    );
    if (!isSurvivalUnlocked(startedWords)) {
      throw SurvivalErrors.locked(startedWords);
    }
    const first = await this.nextExercise(manager, user, []);
    if (!first) {
      throw SurvivalErrors.locked(0);
    }
    return manager.save(
      manager.create(SurvivalRun, {
        userId: user.id,
        status: 'open',
        finishedReason: null,
        lives: gameConfig.survival.lives,
        score: 0,
        currentExercise: first,
        usedWordIds: [first.wordId],
        pointsAwarded: 0,
        startedAt: this.clock.now(),
        finishedAt: null,
      }),
    );
  }

  /**
   * Ejercicio de una palabra empezada y disponible para el nivel del usuario
   * (las pausadas no salen) que no salió en la partida, elegida al azar; el
   * tipo sale de su caja. `null` si ya salieron todas.
   */
  private async nextExercise(
    manager: EntityManager,
    user: User,
    usedWordIds: readonly string[],
  ): Promise<PlanItem | null> {
    const userId = user.id;
    const started = await this.review.startedWordBoxes(
      manager,
      userId,
      user.cefrLevel,
    );
    const picked = pickNextWord(started, usedWordIds, this.random);
    if (!picked) {
      return null;
    }
    // Los distractores de `choice` salen de las palabras que ve el usuario
    // (las del seed y las suyas, de cualquier nivel: son significados en
    // español), como en la sesión de estudio; `write` no los necesita.
    const pool =
      exerciseTypeForBox(picked.box) === 'choice'
        ? await manager.find(Word, {
            where: visibleWordsWhere(userId),
            order: { id: 'ASC' },
          })
        : [];
    const word =
      pool.find((candidate) => candidate.id === picked.wordId) ??
      (await manager.findOneByOrFail(Word, { id: picked.wordId }));
    return buildExercise({
      word,
      box: picked.box,
      isNew: false,
      pool,
      random: this.random,
      newId: randomUUID,
    });
  }

  /**
   * Cierra la partida y registra el récord. Devuelve `owed`
   * (`survivalOwedPoints`), que quien llama pasa a `award`.
   */
  private async finish(
    manager: EntityManager,
    run: SurvivalRun,
    reason: SurvivalFinishedReason,
  ): Promise<{ isNewRecord: boolean; owed: number }> {
    const owed = survivalOwedPoints(run.score, run.pointsAwarded);
    run.status = 'finished';
    run.finishedReason = reason;
    run.currentExercise = null;
    run.finishedAt = this.clock.now();
    run.pointsAwarded += owed;
    await manager.save(run);
    const { isNewRecord } = await this.gamification.recordSurvivalScore(
      manager,
      run.userId,
      run.score,
    );
    return { isNewRecord, owed };
  }

  private async toDto(
    run: SurvivalRun,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<SurvivalRunDto> {
    const bestScore = await this.gamification.bestSurvivalScore(
      manager,
      run.userId,
    );
    const item = run.status === 'open' ? run.currentExercise : null;
    return {
      id: run.id,
      status: run.status,
      finishedReason: run.finishedReason,
      lives: run.lives,
      maxLives: gameConfig.survival.lives,
      score: run.score,
      bestScore,
      exercise: item ? await this.exerciseDto(manager, run.userId, item) : null,
      pointsAwarded: run.pointsAwarded,
    };
  }

  /** El ejercicio para la API, con `needsHint` según `user_words`. */
  private async exerciseDto(
    manager: EntityManager,
    userId: string,
    item: PlanItem,
  ): Promise<ExerciseDto> {
    const words = await this.wordsById(manager, [item]);
    const wrongCounts = await this.review.wrongCounts(manager, userId, [
      item.wordId,
    ]);
    return toExerciseDto(item, words, undefined, wrongCounts);
  }

  /** Palabras del ejercicio (objetivo y opciones). */
  private async wordsById(
    manager: EntityManager,
    items: readonly PlanItem[],
  ): Promise<WordsById> {
    const ids = planWordIds(items);
    const words =
      ids.length > 0 ? await manager.findBy(Word, { id: In(ids) }) : [];
    return new Map(words.map((word) => [word.id, word]));
  }
}
