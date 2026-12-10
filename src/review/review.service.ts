import { Injectable } from '@nestjs/common';
import { type EntityManager, LessThanOrEqual } from 'typeorm';
import { nextBox, nextReviewOn } from './review.rules.js';
import { UserWord } from './user-word.entity.js';

/** Movimiento de caja de una respuesta (spec 4.3). */
export interface ReviewOutcome {
  /** Caja antes de responder; `null` si la palabra era nueva. */
  previousBox: number | null;
  newBox: number;
  nextReviewOn: string;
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
