import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AchievementsService } from '../achievements/achievements.service.js';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { localDateIn } from '../common/clock/local-date.js';
import { gameConfig } from '../common/game.config.js';
import { scorePronunciation } from '../common/speech/score.js';
import { stripMarkers } from '../content/example-text.js';
import { Word } from '../content/word.entity.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import { Dialogue } from '../dialogues/dialogue.entity.js';
import { GamificationService } from '../gamification/gamification.service.js';
import type { Random } from '../study/exercise.rules.js';
import { RANDOM } from '../study/random.js';
import type { User } from '../users/user.entity.js';
import type {
  DashboardPronunciationDto,
  PronunciationAttemptResultDto,
  PronunciationCompleteResultDto,
  PronunciationItemDto,
  PronunciationSessionDto,
} from './dto/pronunciation.dto.js';
import type { CreatePronunciationAttemptDto } from './dto/pronunciation-requests.dto.js';
import { PronunciationSession } from './pronunciation-session.entity.js';
import { PronunciationErrors } from './pronunciation.errors.js';
import {
  applyAttempt,
  attemptsLeft,
  cappedPoints,
  pickItems,
  type PronunciationCandidate,
  tallySession,
} from './pronunciation.rules.js';
import type { PronunciationItemState } from './pronunciation.types.js';

const ACTIVE_SESSION_INDEX = 'pronunciation_sessions_user_id_active_key';

/**
 * Pronunciar (fase 4, corte 13): sesiones de 8 ítems puntuados por el back a
 * partir de lo que reconoció el navegador. Los puntos se suman con
 * `addPoints` al completar, con un tope diario; no toca la racha, el bono
 * diario ni `user_words`.
 */
@Injectable()
export class PronunciationService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly gamification: GamificationService,
    private readonly achievements: AchievementsService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(RANDOM) private readonly random: Random,
  ) {}

  /** Empieza una sesión nueva; la activa anterior queda abandonada. */
  async create(user: User): Promise<PronunciationSessionDto> {
    const create = () =>
      this.dataSource.transaction((manager) =>
        this.createSession(manager, user),
      );
    let session: PronunciationSession;
    try {
      session = await create();
    } catch (error) {
      // Otra petición creó una sesión al mismo tiempo: se reintenta una vez,
      // y esta abandona aquella.
      if (!isUniqueViolation(error, ACTIVE_SESSION_INDEX)) throw error;
      session = await create();
    }
    return toSessionDto(session);
  }

  /** La sesión, si es del usuario: para retomarla. */
  async get(user: User, id: string): Promise<PronunciationSessionDto> {
    const session = await this.dataSource.manager.findOneBy(
      PronunciationSession,
      { id, userId: user.id },
    );
    if (!session) {
      throw PronunciationErrors.sessionNotFound();
    }
    return toSessionDto(session);
  }

  /** Puntúa un intento y se queda con el mejor del ítem. */
  attempt(
    user: User,
    id: string,
    { itemId, alternatives }: CreatePronunciationAttemptDto,
  ): Promise<PronunciationAttemptResultDto> {
    return this.dataSource.transaction(async (manager) => {
      const session = await this.lockActive(manager, user.id, id);
      const index = indexOfItem(session, itemId);
      const item = session.items[index];
      if (attemptsLeft(item) === 0) {
        throw PronunciationErrors.noAttemptsLeft();
      }
      const result = scorePronunciation(item.textEn, alternatives);
      const updated = applyAttempt(item, result);
      session.items = session.items.map((current, i) =>
        i === index ? updated : current,
      );
      await manager.save(session);
      return {
        itemId,
        score: result.score,
        quality: result.quality,
        words: result.words,
        transcript: result.transcript,
        attemptsLeft: attemptsLeft(updated),
        bestScore: updated.bestScore!,
        bestQuality: updated.bestQuality!,
      };
    });
  }

  /** "No puedo hablar ahora": termina el ítem y conserva su mejor intento. */
  skip(user: User, id: string, itemId: string): Promise<PronunciationItemDto> {
    return this.dataSource.transaction(async (manager) => {
      const session = await this.lockActive(manager, user.id, id);
      const index = indexOfItem(session, itemId);
      const updated = { ...session.items[index], skipped: true };
      session.items = session.items.map((current, i) =>
        i === index ? updated : current,
      );
      await manager.save(session);
      return toItemDto(updated);
    });
  }

  /**
   * Completa la sesión: puntos por la mejor calidad de cada ítem, con el
   * tope diario (día local del usuario según `CLOCK`), `addPoints` y logros.
   */
  complete(user: User, id: string): Promise<PronunciationCompleteResultDto> {
    return this.dataSource.transaction(async (manager) => {
      const session = await this.lockActive(manager, user.id, id);
      // Serializa los cierres del mismo usuario para que el tope no se pase.
      await manager.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [
        user.id,
      ]);
      const now = this.clock.now();
      const today = localDateIn(user.timezone, now);
      const awardedToday = await this.awardedOn(manager, user.id, today);

      const tally = tallySession(session.items);
      const { awarded, capReached } = cappedPoints(
        tally.pointsEarned,
        awardedToday,
      );
      session.status = 'completed';
      session.excellentCount = tally.excellent;
      session.pointsEarned = tally.pointsEarned;
      session.pointsAwarded = awarded;
      session.capReached = capReached;
      session.completedOn = today;
      session.finishedAt = now;
      await manager.save(session);

      const stats = await this.gamification.addPoints(
        manager,
        user.id,
        awarded,
      );
      const newAchievements = await this.achievements.evaluate(
        manager,
        user.id,
      );
      return {
        summary: {
          excellent: tally.excellent,
          good: tally.good,
          retry: tally.retry,
          skipped: tally.skipped,
          pointsEarned: tally.pointsEarned,
          pointsAwarded: awarded,
          capReached,
          dailyPointsCap: gameConfig.pronunciation.dailyPointsCap,
        },
        stats: { totalPoints: stats.totalPoints, gameLevel: stats.gameLevel },
        newAchievements,
      };
    });
  }

  /** Bloque `pronunciation` del panel. */
  async summary(userId: string): Promise<DashboardPronunciationDto> {
    const [row] = await this.dataSource.query<
      { sessionsCompleted: number; excellentTotal: number }[]
    >(
      `SELECT COUNT(*)::int AS "sessionsCompleted",
         COALESCE(SUM(excellent_count), 0)::int AS "excellentTotal"
       FROM pronunciation_sessions
       WHERE user_id = $1 AND status = 'completed'`,
      [userId],
    );
    return row;
  }

  private async createSession(
    manager: EntityManager,
    user: User,
  ): Promise<PronunciationSession> {
    const now = this.clock.now();
    await manager.update(
      PronunciationSession,
      { userId: user.id, status: 'active' },
      { status: 'abandoned', finishedAt: now },
    );
    const { words, phrases } = await this.candidates(manager);
    const items = pickItems({
      words,
      phrases,
      level: user.cefrLevel,
      random: this.random,
      newId: randomUUID,
    });
    if (items.length === 0) {
      throw PronunciationErrors.noContent();
    }
    return manager.save(
      manager.create(PronunciationSession, {
        userId: user.id,
        status: 'active',
        items,
        excellentCount: 0,
        pointsEarned: 0,
        pointsAwarded: 0,
        capReached: false,
        completedOn: null,
        startedAt: now,
        finishedAt: null,
      }),
    );
  }

  /**
   * Lo que se puede practicar, en un orden estable (para que el azar
   * inyectado sea reproducible): palabras del seed (término y su ejemplo) y
   * líneas `best` de los diálogos.
   */
  private async candidates(manager: EntityManager): Promise<{
    words: PronunciationCandidate[];
    phrases: PronunciationCandidate[];
  }> {
    const [words, dialogues] = await Promise.all([
      manager.find(Word, {
        select: {
          id: true,
          term: true,
          meaningEs: true,
          exampleEn: true,
          exampleEs: true,
          cefrLevel: true,
        },
        where: { source: 'seed' },
        order: { id: 'ASC' },
      }),
      manager.find(Dialogue, {
        select: { id: true, cefrLevel: true, nodes: true },
        order: { order: 'ASC' },
      }),
    ]);
    const wordCandidates = words.map((word) => ({
      textEn: word.term,
      textEs: word.meaningEs,
      cefrLevel: word.cefrLevel,
      source: { type: 'word', wordId: word.id } as const,
    }));
    const examples = words
      .filter((word) => word.exampleEn)
      .map((word) => ({
        textEn: stripMarkers(word.exampleEn!),
        textEs: word.exampleEs,
        cefrLevel: word.cefrLevel,
        source: { type: 'word', wordId: word.id } as const,
      }));
    const lines = dialogues.flatMap((dialogue) =>
      Object.keys(dialogue.nodes)
        .sort()
        .flatMap((nodeId) => {
          const node = dialogue.nodes[nodeId];
          return node.end ? [] : node.choices;
        })
        .filter((choice) => choice.quality === 'best')
        .map((choice) => ({
          textEn: choice.textEn,
          textEs: null,
          cefrLevel: dialogue.cefrLevel,
          source: { type: 'dialogue', dialogueId: dialogue.id } as const,
        })),
    );
    return { words: wordCandidates, phrases: [...examples, ...lines] };
  }

  /** Puntos de Pronunciar ya otorgados al usuario en el día local `day`. */
  private async awardedOn(
    manager: EntityManager,
    userId: string,
    day: string,
  ): Promise<number> {
    const [row] = await manager.query<{ awarded: number }[]>(
      `SELECT COALESCE(SUM(points_awarded), 0)::int AS awarded
       FROM pronunciation_sessions
       WHERE user_id = $1 AND status = 'completed' AND completed_on = $2`,
      [userId, day],
    );
    return row.awarded;
  }

  /** La sesión bloqueada, si es del usuario y está activa. */
  private async lockActive(
    manager: EntityManager,
    userId: string,
    id: string,
  ): Promise<PronunciationSession> {
    const session = await manager.findOne(PronunciationSession, {
      where: { id, userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!session) {
      throw PronunciationErrors.sessionNotFound();
    }
    if (session.status !== 'active') {
      throw PronunciationErrors.sessionFinished();
    }
    return session;
  }
}

function indexOfItem(session: PronunciationSession, itemId: string): number {
  const index = session.items.findIndex((item) => item.itemId === itemId);
  if (index < 0) {
    throw PronunciationErrors.invalidItem();
  }
  return index;
}

export function toItemDto(item: PronunciationItemState): PronunciationItemDto {
  return {
    itemId: item.itemId,
    kind: item.kind,
    textEn: item.textEn,
    textEs: item.textEs,
    attemptsLeft: attemptsLeft(item),
    bestScore: item.bestScore,
    bestQuality: item.bestQuality,
    bestWords: item.bestWords,
    skipped: item.skipped,
  };
}

function toSessionDto(session: PronunciationSession): PronunciationSessionDto {
  return {
    id: session.id,
    status: session.status,
    items: session.items.map(toItemDto),
  };
}
