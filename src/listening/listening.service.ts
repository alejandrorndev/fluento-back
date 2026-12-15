import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AchievementsService } from '../achievements/achievements.service.js';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { localDateIn } from '../common/clock/local-date.js';
import { Word } from '../content/word.entity.js';
import { visibleWordsWhere } from '../content/word-visibility.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import { GamificationService } from '../gamification/gamification.service.js';
import { UserWord } from '../review/user-word.entity.js';
import type { Random } from '../study/exercise.rules.js';
import { RANDOM } from '../study/random.js';
import type { User } from '../users/user.entity.js';
import type {
  DashboardListeningDto,
  ListeningAnswerResultDto,
  ListeningCompleteResultDto,
  ListeningItemDto,
  ListeningSessionDto,
  ListeningSummaryDto,
} from './dto/listening.dto.js';
import type { SubmitListeningAnswerDto } from './dto/listening-requests.dto.js';
import { ListeningSession } from './listening-session.entity.js';
import { ListeningErrors } from './listening.errors.js';
import {
  buildListeningItems,
  gradeDictation,
  isPerfect,
  perfectBonus,
  pointsForItem,
  tallyItems,
} from './listening.rules.js';
import type {
  ListeningAnswerState,
  ListeningItemState,
} from './listening.types.js';

const ALMOST_FEEDBACK = 'Casi: revisa la ortografía.';
const ACTIVE_SESSION_INDEX = 'listening_sessions_user_id_active_key';

/**
 * Escuchar (fase 4, corte 12): sesiones de ítems `choose` y `dictation` con
 * las palabras del usuario. Los puntos se acumulan en la sesión y se suman con
 * `addPoints` al completarla; no toca la racha, el bono diario ni el repaso
 * espaciado (`user_words` solo se lee).
 */
@Injectable()
export class ListeningService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly gamification: GamificationService,
    private readonly achievements: AchievementsService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(RANDOM) private readonly random: Random,
  ) {}

  /**
   * Crea una sesión nueva. Si había una activa, la abandona (sin puntos).
   * 409 `LISTENING_NOT_ENOUGH_WORDS` si no hay contenido suficiente.
   */
  async start(user: User): Promise<ListeningSessionDto> {
    const create = () =>
      this.dataSource.transaction((manager) =>
        this.createSession(manager, user),
      );
    let session: ListeningSession;
    try {
      session = await create();
    } catch (error) {
      // Otra petición creó una sesión a la vez: se reintenta una vez, y esta
      // abandona aquella.
      if (!isUniqueViolation(error, ACTIVE_SESSION_INDEX)) throw error;
      session = await create();
    }
    return toSessionDto(session);
  }

  /** La sesión, si es del usuario: para retomarla al recargar. */
  async get(user: User, id: string): Promise<ListeningSessionDto> {
    const session = await this.dataSource.manager.findOneBy(ListeningSession, {
      id,
      userId: user.id,
    });
    if (!session) {
      throw ListeningErrors.sessionNotFound();
    }
    return toSessionDto(session);
  }

  /** Responde un ítem. En una transacción, con la sesión bloqueada. */
  answer(
    user: User,
    id: string,
    { itemId, optionId, text }: SubmitListeningAnswerDto,
  ): Promise<ListeningAnswerResultDto> {
    return this.dataSource.transaction(async (manager) => {
      const session = await this.lockActive(manager, user.id, id);
      const index = session.items.findIndex((item) => item.id === itemId);
      if (index < 0) {
        throw ListeningErrors.invalidItem();
      }
      const item = session.items[index];
      if (item.answer) {
        throw ListeningErrors.itemAlreadyAnswered();
      }
      const answer = gradeItem(item, optionId, text);
      // Se reemplaza el arreglo para que TypeORM detecte el cambio del jsonb.
      session.items = session.items.map((other, i) =>
        i === index ? { ...other, answer } : other,
      );
      await manager.save(session);
      return toAnswerDto(item, answer);
    });
  }

  /**
   * Completa la sesión (los ítems sin responder cuentan como incorrectos):
   * suma los puntos de los ítems más el bono de sesión perfecta con
   * `addPoints` y evalúa los logros, todo en una transacción.
   */
  complete(user: User, id: string): Promise<ListeningCompleteResultDto> {
    return this.dataSource.transaction(async (manager) => {
      const session = await this.lockActive(manager, user.id, id);
      const tally = tallyItems(session.items);
      const perfect = isPerfect(tally.correct, tally.total);
      session.status = 'completed';
      session.correctCount = tally.correct;
      session.dictationCorrect = tally.dictationCorrect;
      session.perfect = perfect;
      session.points = tally.points + perfectBonus(perfect);
      session.finishedAt = this.clock.now();
      await manager.save(session);

      const stats = await this.gamification.addPoints(
        manager,
        user.id,
        session.points,
      );
      const newAchievements = await this.achievements.evaluate(
        manager,
        user.id,
      );
      return {
        summary: toSummaryDto(session),
        stats: { totalPoints: stats.totalPoints, gameLevel: stats.gameLevel },
        newAchievements,
      };
    });
  }

  /** Bloque `listening` del panel. */
  async summary(user: User): Promise<DashboardListeningDto> {
    const [row] = await this.dataSource.manager.query<
      { sessionsCompleted: number; bestScore: number | null }[]
    >(
      `SELECT COUNT(*)::int AS "sessionsCompleted",
         MAX(correct_count)::int AS "bestScore"
       FROM listening_sessions
       WHERE user_id = $1 AND status = 'completed'`,
      [user.id],
    );
    return {
      sessionsCompleted: row?.sessionsCompleted ?? 0,
      bestScore: row?.bestScore ?? null,
    };
  }

  /** Abandona la activa, si hay, y crea la nueva. */
  private async createSession(
    manager: EntityManager,
    user: User,
  ): Promise<ListeningSession> {
    const now = this.clock.now();
    const today = localDateIn(user.timezone, now);
    const [words, started] = await Promise.all([
      manager.find(Word, {
        select: {
          id: true,
          term: true,
          meaningEs: true,
          exampleEn: true,
          cefrLevel: true,
          topicId: true,
          source: true,
        },
        where: visibleWordsWhere(user.id),
        order: { id: 'ASC' },
      }),
      manager.find(UserWord, {
        select: { wordId: true, nextReviewOn: true },
        where: { userId: user.id },
        order: { wordId: 'ASC' },
      }),
    ]);
    const items = buildListeningItems({
      started: started.map((row) => ({
        wordId: row.wordId,
        due: row.nextReviewOn <= today,
      })),
      words,
      userLevel: user.cefrLevel,
      random: this.random,
      newId: randomUUID,
    });
    if (!items) {
      throw ListeningErrors.notEnoughWords();
    }

    const active = await manager.find(ListeningSession, {
      where: { userId: user.id, status: 'active' },
      lock: { mode: 'pessimistic_write' },
    });
    for (const old of active) {
      old.status = 'abandoned';
      old.finishedAt = now;
      await manager.save(old);
    }
    return manager.save(
      manager.create(ListeningSession, {
        userId: user.id,
        status: 'active',
        items,
        itemCount: items.length,
        correctCount: 0,
        dictationCorrect: 0,
        perfect: false,
        points: 0,
        startedAt: now,
        finishedAt: null,
      }),
    );
  }

  /** La sesión activa del usuario, bloqueada; 404 si no existe, 409 si terminó. */
  private async lockActive(
    manager: EntityManager,
    userId: string,
    id: string,
  ): Promise<ListeningSession> {
    const session = await manager.findOne(ListeningSession, {
      where: { id, userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!session) {
      throw ListeningErrors.sessionNotFound();
    }
    if (session.status !== 'active') {
      throw ListeningErrors.sessionFinished();
    }
    return session;
  }
}

/** Califica la respuesta a un ítem; 400 si no trae lo que el tipo exige. */
function gradeItem(
  item: ListeningItemState,
  optionId: string | undefined,
  text: string | undefined,
): ListeningAnswerState {
  if (item.type === 'choose') {
    if (text !== undefined) {
      throw ListeningErrors.fieldNotAllowed('text', 'choose');
    }
    const chosen = item.options.find((option) => option.id === optionId);
    if (!chosen) {
      throw ListeningErrors.invalidOption();
    }
    return {
      optionId: chosen.id,
      text: null,
      correct: chosen.correct,
      almost: false,
      points: pointsForItem('choose', chosen.correct),
    };
  }
  if (optionId !== undefined) {
    throw ListeningErrors.fieldNotAllowed('optionId', 'dictation');
  }
  if (text === undefined) {
    throw ListeningErrors.missingText();
  }
  const { correct, almost } = gradeDictation(text, item.audioText);
  return {
    optionId: null,
    text,
    correct,
    almost,
    points: pointsForItem('dictation', correct),
  };
}

function toAnswerDto(
  item: ListeningItemState,
  answer: ListeningAnswerState,
): ListeningAnswerResultDto {
  return {
    itemId: item.id,
    correct: answer.correct,
    almost: answer.almost,
    expected: item.audioText,
    correctOptionId:
      item.type === 'choose'
        ? (item.options.find((option) => option.correct)?.id ?? null)
        : null,
    term: item.term,
    meaningEs: item.meaningEs,
    optionId: answer.optionId,
    text: answer.text,
    pointsAwarded: answer.points,
    ...(answer.almost ? { feedbackEs: ALMOST_FEEDBACK } : {}),
  };
}

/** Un ítem para el cliente: las opciones sin decir cuál es la correcta. */
function toItemDto(item: ListeningItemState): ListeningItemDto {
  return {
    itemId: item.id,
    type: item.type,
    audioText: item.audioText,
    options: item.options.map(({ id, text }) => ({ id, text })),
    answer: item.answer ? toAnswerDto(item, item.answer) : null,
  };
}

function toSummaryDto(session: ListeningSession): ListeningSummaryDto {
  const tally = tallyItems(session.items);
  const perfect = isPerfect(tally.correct, tally.total);
  const bonus = perfectBonus(perfect);
  return {
    correct: tally.correct,
    total: tally.total,
    chooseCorrect: tally.chooseCorrect,
    chooseTotal: tally.chooseTotal,
    dictationCorrect: tally.dictationCorrect,
    dictationTotal: tally.dictationTotal,
    almostCount: tally.almostCount,
    points: tally.points,
    perfectBonus: bonus,
    pointsAwarded: tally.points + bonus,
    perfect,
  };
}

function toSessionDto(session: ListeningSession): ListeningSessionDto {
  const tally = tallyItems(session.items);
  return {
    id: session.id,
    status: session.status,
    items: session.items.map(toItemDto),
    answeredCount: tally.answered,
    correctCount: tally.correct,
    total: tally.total,
    summary: session.status === 'completed' ? toSummaryDto(session) : null,
  };
}
