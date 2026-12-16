import { Injectable } from '@nestjs/common';
import { type EntityManager, In, LessThanOrEqual } from 'typeorm';
import { gameConfig } from '../common/game.config.js';
import { nextBox, nextReviewOn } from './review.rules.js';
import { UserWord } from './user-word.entity.js';

/** Movimiento de caja de una respuesta (spec 4.3). */
export interface ReviewOutcome {
  /** Caja antes de responder; `null` si la palabra era nueva. */
  previousBox: number | null;
  newBox: number;
  nextReviewOn: string;
}

/** Conteos de `user_words` de un usuario para el panel. */
export interface ReviewCounts {
  /** Palabras empezadas (con fila). */
  started: number;
  /** Palabras en la caja 5. */
  mastered: number;
  /** Repasos pendientes: `next_review_on <= today`. */
  due: number;
  /** Palabras vistas por primera vez `today` (cupo diario de nuevas). */
  firstSeenToday: number;
  /** El próximo repaso futuro (`> today`), o `null` si no hay. */
  nextReviewOn: string | null;
}

export interface ApplyAnswerInput {
  userId: string;
  wordId: string;
  isCorrect: boolean;
  /** Fecha de hoy en la zona del usuario. */
  today: string;
  now: Date;
}

/**
 * Estado del usuario con cada palabra (`user_words`). Todas las operaciones
 * reciben el `EntityManager` de la transacción en curso.
 */
@Injectable()
export class ReviewService {
  /**
   * Repasos pendientes: palabras con `next_review_on <= today`, las más
   * atrasadas primero, hasta `limit`.
   */
  findDue(
    manager: EntityManager,
    userId: string,
    today: string,
    limit: number,
  ): Promise<UserWord[]> {
    return manager.getRepository(UserWord).find({
      where: { userId, nextReviewOn: LessThanOrEqual(today) },
      order: { nextReviewOn: 'ASC', createdAt: 'ASC', id: 'ASC' },
      take: limit,
    });
  }

  /** Palabras vistas por primera vez en `day` (cupo diario de nuevas). */
  countFirstSeenOn(
    manager: EntityManager,
    userId: string,
    day: string,
  ): Promise<number> {
    return manager
      .getRepository(UserWord)
      .countBy({ userId, firstSeenOn: day });
  }

  /** Conteos del usuario `today` en una sola consulta. */
  async counts(
    manager: EntityManager,
    userId: string,
    today: string,
  ): Promise<ReviewCounts> {
    const row = await manager
      .getRepository(UserWord)
      .createQueryBuilder('userWord')
      .select('COUNT(*)::int', 'started')
      .addSelect(
        'COUNT(*) FILTER (WHERE userWord.box = :mastered)::int',
        'mastered',
      )
      .addSelect(
        'COUNT(*) FILTER (WHERE userWord.nextReviewOn <= :today)::int',
        'due',
      )
      .addSelect(
        'COUNT(*) FILTER (WHERE userWord.firstSeenOn = :today)::int',
        'firstSeenToday',
      )
      .addSelect(
        'MIN(userWord.nextReviewOn) FILTER (WHERE userWord.nextReviewOn > :today)::text',
        'nextReviewOn',
      )
      .where('userWord.userId = :userId', { userId })
      .setParameters({ today, mastered: gameConfig.boxes.max })
      .getRawOne<ReviewCounts>();
    return (
      row ?? {
        started: 0,
        mastered: 0,
        due: 0,
        firstSeenToday: 0,
        nextReviewOn: null,
      }
    );
  }

  /** Ids de todas las palabras que el usuario ya empezó. */
  async startedWordIds(
    manager: EntityManager,
    userId: string,
  ): Promise<Set<string>> {
    const rows = await manager
      .getRepository(UserWord)
      .find({ select: { wordId: true }, where: { userId } });
    return new Set(rows.map((row) => row.wordId));
  }

  /**
   * `wrongCount` de las palabras empezadas de `wordIds`; las que no tienen
   * fila (nuevas) no aparecen. Solo lectura.
   */
  async wrongCounts(
    manager: EntityManager,
    userId: string,
    wordIds: readonly string[],
  ): Promise<Map<string, number>> {
    if (wordIds.length === 0) return new Map();
    const rows = await manager.getRepository(UserWord).find({
      select: { wordId: true, wrongCount: true },
      where: { userId, wordId: In([...wordIds]) },
    });
    return new Map(rows.map((row) => [row.wordId, row.wrongCount]));
  }

  /** Palabras empezadas (con fila en `user_words`). */
  countStarted(manager: EntityManager, userId: string): Promise<number> {
    return manager.getRepository(UserWord).countBy({ userId });
  }

  /**
   * Palabras empezadas con su caja, ordenadas por id de palabra (un orden
   * estable para que el azar inyectado sea reproducible). Solo lectura.
   */
  async startedWordBoxes(
    manager: EntityManager,
    userId: string,
  ): Promise<{ wordId: string; box: number }[]> {
    const rows = await manager.getRepository(UserWord).find({
      select: { wordId: true, box: true },
      where: { userId },
      order: { wordId: 'ASC' },
    });
    return rows.map(({ wordId, box }) => ({ wordId, box }));
  }

  /**
   * Aplica una respuesta (que no es reintento): mueve la caja con
   * `nextBox`/`nextReviewOn` y actualiza los contadores. Si la palabra es
   * nueva crea su fila con `first_seen_on = today`.
   */
  async applyAnswer(
    manager: EntityManager,
    { userId, wordId, isCorrect, today, now }: ApplyAnswerInput,
  ): Promise<ReviewOutcome> {
    const repository = manager.getRepository(UserWord);
    const current = await repository.findOne({
      where: { userId, wordId },
      lock: { mode: 'pessimistic_write' },
    });
    const previousBox = current?.box ?? null;
    const newBox = nextBox(previousBox, isCorrect);
    const reviewOn = nextReviewOn(newBox, isCorrect, today);

    const row =
      current ??
      repository.create({
        userId,
        wordId,
        correctCount: 0,
        wrongCount: 0,
        firstSeenOn: today,
      });
    row.box = newBox;
    row.nextReviewOn = reviewOn;
    row.lastReviewedAt = now;
    if (isCorrect) {
      row.correctCount += 1;
    } else {
      row.wrongCount += 1;
    }
    await repository.save(row);

    return { previousBox, newBox, nextReviewOn: reviewOn };
  }
}
