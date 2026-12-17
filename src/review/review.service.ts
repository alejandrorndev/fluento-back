import { Injectable } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';
import type { CefrLevel } from '../common/cefr-level.js';
import { gameConfig } from '../common/game.config.js';
import { challengeLevel } from '../common/level-window.js';
import { Word } from '../content/word.entity.js';
import {
  availableWordsCondition,
  availableWordsParams,
} from '../content/word-visibility.js';
import { nextBox, nextReviewOn } from './review.rules.js';
import { UserWord } from './user-word.entity.js';

/**
 * Condición SQL de las palabras empezadas que entran en el repaso (decisión
 * D2 de la fase 7): las disponibles para el nivel y, además, las del seed del
 * nivel reto (`challengeLevel`), para que lo aprendido en una sesión reto no
 * se olvide. Solo se aplica a filas de `user_words`: las palabras nuevas del
 * nivel reto siguen sin entrar salvo por la sesión reto. Usa los parámetros
 * de `reviewableWordsParams`.
 */
export function reviewableWordsCondition(
  alias: string,
  level: CefrLevel,
): string {
  const available = availableWordsCondition(alias);
  if (!challengeLevel(level)) return available;
  return `(${available} OR (${alias}.source = 'seed' AND ${alias}.cefrLevel = :reviewChallengeLevel))`;
}

/** Parámetros que necesita `reviewableWordsCondition`. */
export function reviewableWordsParams(
  userId: string,
  level: CefrLevel,
): Record<string, unknown> {
  const challenge = challengeLevel(level);
  return {
    ...availableWordsParams(userId, level),
    ...(challenge ? { reviewChallengeLevel: challenge } : {}),
  };
}

/** Movimiento de caja de una respuesta (spec 4.3). */
export interface ReviewOutcome {
  /** Caja antes de responder; `null` si la palabra era nueva. */
  previousBox: number | null;
  newBox: number;
  nextReviewOn: string;
}

/**
 * Conteos de `user_words` de un usuario para el panel. Con el nivel del
 * usuario (fase 7), `due` y `nextReviewOn` cuentan las palabras que entran en
 * el repaso (las disponibles y las empezadas del nivel reto, D2);
 * `firstSeenToday` solo las disponibles (el reto no gasta cupo); `started` y
 * `mastered` cuentan todo (son historial).
 */
export interface ReviewCounts {
  /** Palabras empezadas (con fila), de cualquier nivel. */
  started: number;
  /** Palabras en la caja 5, de cualquier nivel. */
  mastered: number;
  /** Repasos pendientes: `next_review_on <= today`. */
  due: number;
  /** Palabras vistas por primera vez `today` (cupo diario de nuevas). */
  firstSeenToday: number;
  /** El próximo repaso futuro (`> today`), o `null` si no hay. */
  nextReviewOn: string | null;
}

/** `ReviewCounts` con las palabras en pausa (fase 7). */
export interface ReviewCountsWithPaused extends ReviewCounts {
  /**
   * Palabras empezadas en pausa: del seed dos o más niveles por encima del
   * usuario. Las empezadas del nivel reto no están en pausa: siguen en el
   * repaso (D2). `0` si no se pasa el nivel.
   */
  paused: number;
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
   * Repasos pendientes: palabras empezadas que entran en el repaso para
   * `level` (las disponibles y las del nivel reto, D2) con
   * `next_review_on <= today`, las más atrasadas primero, hasta `limit`. Las
   * palabras en pausa (dos o más niveles por encima) no salen.
   */
  findDue(
    manager: EntityManager,
    userId: string,
    today: string,
    limit: number,
    level: CefrLevel,
  ): Promise<UserWord[]> {
    return manager
      .getRepository(UserWord)
      .createQueryBuilder('userWord')
      .innerJoin('userWord.word', 'word')
      .where('userWord.userId = :userId', { userId })
      .andWhere('userWord.nextReviewOn <= :today', { today })
      .andWhere(
        reviewableWordsCondition('word', level),
        reviewableWordsParams(userId, level),
      )
      .orderBy('userWord.nextReviewOn', 'ASC')
      .addOrderBy('userWord.createdAt', 'ASC')
      .addOrderBy('userWord.id', 'ASC')
      .limit(limit)
      .getMany();
  }

  /**
   * Palabras vistas por primera vez en `day` (cupo diario de nuevas). Con
   * `level`, solo las disponibles: las palabras de una sesión reto (nivel
   * siguiente) quedan fuera del cupo.
   *
   * Comportamiento aceptado (fase 7): el cupo usado del día se mide con el
   * nivel ACTUAL del usuario, no con el que tenía al ver cada palabra. Si
   * cambia de nivel el mismo día, el conteo se recalcula: al subir, las
   * palabras reto vistas hoy pasan a ser disponibles y empiezan a contar en el
   * cupo; al bajar, las vistas hoy de un nivel que deja de estar disponible
   * dejan de contar. No se guarda el nivel por palabra para evitarlo.
   */
  countFirstSeenOn(
    manager: EntityManager,
    userId: string,
    day: string,
    level?: CefrLevel,
  ): Promise<number> {
    if (!level) {
      return manager
        .getRepository(UserWord)
        .countBy({ userId, firstSeenOn: day });
    }
    return manager
      .getRepository(UserWord)
      .createQueryBuilder('userWord')
      .innerJoin('userWord.word', 'word')
      .where('userWord.userId = :userId', { userId })
      .andWhere('userWord.firstSeenOn = :day', { day })
      .andWhere(
        availableWordsCondition('word'),
        availableWordsParams(userId, level),
      )
      .getCount();
  }

  /**
   * Palabras del seed del nivel reto (`challengeLevel(level)`) vistas por
   * primera vez en `day`: el tope diario de la sesión reto (D2). `0` si no hay
   * nivel reto (C2). Como `countFirstSeenOn`, usa el nivel actual.
   */
  async countChallengeFirstSeenOn(
    manager: EntityManager,
    userId: string,
    day: string,
    level: CefrLevel,
  ): Promise<number> {
    const target = challengeLevel(level);
    if (!target) return 0;
    return manager
      .getRepository(UserWord)
      .createQueryBuilder('userWord')
      .innerJoin('userWord.word', 'word')
      .where('userWord.userId = :userId', { userId })
      .andWhere('userWord.firstSeenOn = :day', { day })
      .andWhere("word.source = 'seed'")
      .andWhere('word.cefrLevel = :target', { target })
      .getCount();
  }

  /**
   * Conteos del usuario `today` en una sola consulta. Con `level` (fase 7),
   * `due` y `nextReviewOn` miran las palabras que entran en el repaso (las
   * disponibles y las empezadas del nivel reto, D2), `firstSeenToday` solo
   * las disponibles y `paused` cuenta las empezadas que no entran en el
   * repaso. Sin `level` se comporta como antes (`paused = 0`).
   */
  async counts(
    manager: EntityManager,
    userId: string,
    today: string,
    level?: CefrLevel,
  ): Promise<ReviewCountsWithPaused> {
    const available = level ? availableWordsCondition('word') : 'TRUE';
    const reviewable = level ? reviewableWordsCondition('word', level) : 'TRUE';
    const builder = manager
      .getRepository(UserWord)
      .createQueryBuilder('userWord')
      .select('COUNT(*)::int', 'started')
      .addSelect(
        'COUNT(*) FILTER (WHERE userWord.box = :mastered)::int',
        'mastered',
      )
      .addSelect(
        `COUNT(*) FILTER (WHERE userWord.nextReviewOn <= :today AND ${reviewable})::int`,
        'due',
      )
      .addSelect(
        `COUNT(*) FILTER (WHERE userWord.firstSeenOn = :today AND ${available})::int`,
        'firstSeenToday',
      )
      .addSelect(
        `MIN(userWord.nextReviewOn) FILTER (WHERE userWord.nextReviewOn > :today AND ${reviewable})::text`,
        'nextReviewOn',
      )
      .addSelect(`COUNT(*) FILTER (WHERE NOT ${reviewable})::int`, 'paused')
      .where('userWord.userId = :userId', { userId })
      .setParameters({ today, mastered: gameConfig.boxes.max });
    if (level) {
      builder
        .innerJoin('userWord.word', 'word')
        .setParameters(reviewableWordsParams(userId, level));
    }
    const row = await builder.getRawOne<ReviewCountsWithPaused>();
    return (
      row ?? {
        started: 0,
        mastered: 0,
        due: 0,
        firstSeenToday: 0,
        nextReviewOn: null,
        paused: 0,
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

  /** Palabras empezadas (con fila en `user_words`), de cualquier nivel. */
  countStarted(manager: EntityManager, userId: string): Promise<number> {
    return manager.getRepository(UserWord).countBy({ userId });
  }

  /**
   * Palabras empezadas que entran en el repaso para `level`: las disponibles
   * y las del nivel reto (D2), sin las pausadas.
   */
  countStartedAvailable(
    manager: EntityManager,
    userId: string,
    level: CefrLevel,
  ): Promise<number> {
    return manager
      .getRepository(UserWord)
      .createQueryBuilder('userWord')
      .innerJoin('userWord.word', 'word')
      .where('userWord.userId = :userId', { userId })
      .andWhere(
        reviewableWordsCondition('word', level),
        reviewableWordsParams(userId, level),
      )
      .getCount();
  }

  /**
   * Palabras disponibles para `level` que el usuario aún no empezó (sin fila
   * en `user_words`).
   */
  countUnseenAvailable(
    manager: EntityManager,
    userId: string,
    level: CefrLevel,
  ): Promise<number> {
    return manager
      .getRepository(Word)
      .createQueryBuilder('word')
      .where(
        availableWordsCondition('word'),
        availableWordsParams(userId, level),
      )
      .andWhere(
        'NOT EXISTS (SELECT 1 FROM user_words uw WHERE uw.word_id = word.id AND uw.user_id = :unseenUserId)',
        { unseenUserId: userId },
      )
      .getCount();
  }

  /**
   * Palabras empezadas que entran en el repaso para `level` (las disponibles
   * y las del nivel reto, D2) con su caja, ordenadas por
   * id de palabra (un orden estable para que el azar inyectado sea
   * reproducible). Las pausadas no salen. Solo lectura.
   */
  async startedWordBoxes(
    manager: EntityManager,
    userId: string,
    level: CefrLevel,
  ): Promise<{ wordId: string; box: number }[]> {
    const rows = await manager
      .getRepository(UserWord)
      .createQueryBuilder('userWord')
      .innerJoin('userWord.word', 'word')
      .select(['userWord.id', 'userWord.wordId', 'userWord.box'])
      .where('userWord.userId = :userId', { userId })
      .andWhere(
        reviewableWordsCondition('word', level),
        reviewableWordsParams(userId, level),
      )
      .orderBy('userWord.wordId', 'ASC')
      .getMany();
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
