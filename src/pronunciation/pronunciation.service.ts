import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, In } from 'typeorm';
import type { CefrLevel } from '../common/cefr-level.js';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { localDateIn } from '../common/clock/local-date.js';
import { gameConfig } from '../common/game.config.js';
import { availableLevels } from '../common/level-window.js';
import { scorePronunciation } from '../common/speech/score.js';
import { stripMarkers } from '../content/example-text.js';
import { Word } from '../content/word.entity.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import { Dialogue } from '../dialogues/dialogue.entity.js';
import { ProgressAwardService } from '../progress-award/progress-award.service.js';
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
  attemptAward,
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
 * partir de lo que reconoció el navegador. Desde el corte 5.1 cada intento
 * acredita al instante, con `ProgressAwardService.award`, lo que gana el ítem
 * (la primera vez que se puntúa, o la diferencia si sube su mejor calidad),
 * con un tope diario; cualquier intento cuenta como actividad (racha y bono
 * diario). Completar no tiene bono. No toca `user_words`.
 */
@Injectable()
export class PronunciationService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly progress: ProgressAwardService,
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

  /**
   * Puntúa un intento, se queda con el mejor del ítem y acredita lo que
   * ganó (ver `attemptAward`), con el tope diario del día local del usuario.
   */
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
      const scored = applyAttempt(item, result);
      // La sesión activa es una por usuario y está bloqueada: los intentos
      // del usuario van en serie y el tope no se pasa.
      const today = localDateIn(user.timezone, this.clock.now());
      const { awarded } = attemptAward(
        item.bestQuality,
        scored.bestQuality,
        await this.awardedOn(manager, user.id, today),
      );
      const updated =
        awarded > 0
          ? {
              ...scored,
              awards: [
                ...(scored.awards ?? []),
                { on: today, points: awarded },
              ],
            }
          : scored;
      session.items = session.items.map((current, i) =>
        i === index ? updated : current,
      );
      session.pointsEarned = tallySession(session.items).pointsEarned;
      session.pointsAwarded += awarded;
      await manager.save(session);
      const progress = await this.progress.award(manager, user, awarded);
      return {
        itemId,
        score: result.score,
        quality: result.quality,
        words: result.words,
        transcript: result.transcript,
        attemptsLeft: attemptsLeft(updated),
        bestScore: updated.bestScore!,
        bestQuality: updated.bestQuality!,
        pointsAwarded: awarded,
        progress,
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
   * Completa la sesión. Los puntos ya se acreditaron en cada intento y
   * Pronunciar no tiene bono: solo cierra la sesión y evalúa los logros.
   */
  complete(user: User, id: string): Promise<PronunciationCompleteResultDto> {
    return this.dataSource.transaction(async (manager) => {
      const session = await this.lockActive(manager, user.id, id);
      const now = this.clock.now();
      const today = localDateIn(user.timezone, now);
      const awardedToday = await this.awardedOn(manager, user.id, today);

      const tally = tallySession(session.items);
      const { capReached } = cappedPoints(0, awardedToday);
      session.status = 'completed';
      session.excellentCount = tally.excellent;
      session.pointsEarned = tally.pointsEarned;
      session.capReached = capReached;
      session.completedOn = today;
      session.finishedAt = now;
      await manager.save(session);

      // Sin bono: 0 puntos. Completar sin ningún intento no es actividad.
      const progress = await this.progress.award(manager, user, 0, {
        activity: session.items.some((item) => item.attempts.length > 0),
      });
      return {
        summary: {
          excellent: tally.excellent,
          good: tally.good,
          retry: tally.retry,
          skipped: tally.skipped,
          pointsEarned: tally.pointsEarned,
          pointsAwarded: session.pointsAwarded,
          capReached,
          dailyPointsCap: gameConfig.pronunciation.dailyPointsCap,
        },
        stats: {
          totalPoints: progress.totalPoints,
          gameLevel: progress.gameLevel,
        },
        newAchievements: progress.newAchievements,
        progress,
      };
    });
  }

  /** Bloque `pronunciation` del panel. */
  async summary(userId: string): Promise<DashboardPronunciationDto> {
    const [row] = await this.dataSource.query<
      {
        sessionsCompleted: number;
        excellentTotal: number;
        activeSessionId: string | null;
      }[]
    >(
      `SELECT COUNT(*) FILTER (WHERE status = 'completed')::int
           AS "sessionsCompleted",
         COALESCE(SUM(excellent_count) FILTER (WHERE status = 'completed'), 0)::int
           AS "excellentTotal",
         (ARRAY_AGG(id) FILTER (WHERE status = 'active'))[1]
           AS "activeSessionId"
       FROM pronunciation_sessions
       WHERE user_id = $1`,
      [userId],
    );
    return {
      sessionsCompleted: row?.sessionsCompleted ?? 0,
      excellentTotal: row?.excellentTotal ?? 0,
      activeSessionId: row?.activeSessionId ?? null,
    };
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
    const { words, phrases } = await this.candidates(manager, user.cefrLevel);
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
   * líneas `best` de los diálogos. Solo de los niveles disponibles para el
   * usuario (el suyo y los inferiores, fase 7): nunca de los superiores.
   */
  private async candidates(
    manager: EntityManager,
    level: CefrLevel,
  ): Promise<{
    words: PronunciationCandidate[];
    phrases: PronunciationCandidate[];
  }> {
    const levels = In(availableLevels(level));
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
        where: { source: 'seed', cefrLevel: levels },
        order: { id: 'ASC' },
      }),
      manager.find(Dialogue, {
        select: { id: true, cefrLevel: true, nodes: true },
        where: { cefrLevel: levels },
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

  /**
   * Puntos de Pronunciar ya acreditados al usuario en el día local `day`: los
   * `awards` de los ítems (corte 5.1) y, de las sesiones de antes del corte
   * (sin `awards`), lo otorgado al completarlas ese día.
   */
  private async awardedOn(
    manager: EntityManager,
    userId: string,
    day: string,
  ): Promise<number> {
    const [row] = await manager.query<{ awarded: number }[]>(
      `SELECT (
         SELECT COALESCE(SUM((award->>'points')::int), 0)
         FROM pronunciation_sessions s
         CROSS JOIN LATERAL jsonb_array_elements(s.items) AS item
         CROSS JOIN LATERAL jsonb_array_elements(
           COALESCE(item->'awards', '[]'::jsonb)) AS award
         WHERE s.user_id = $1 AND award->>'on' = $2::text
       ) + (
         SELECT COALESCE(SUM(points_awarded), 0)
         FROM pronunciation_sessions
         WHERE user_id = $1 AND status = 'completed'
           AND completed_on = $2::text::date
           AND NOT items @> '[{"awards": []}]'::jsonb
       ) AS awarded`,
      [userId, day],
    );
    return Number(row.awarded);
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
