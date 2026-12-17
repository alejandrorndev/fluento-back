import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, In, IsNull } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import type { Random } from '../study/exercise.rules.js';
import { RANDOM } from '../study/random.js';
import type { User } from '../users/user.entity.js';
import { type MeDto, toMeDto } from '../users/dto/me.dto.js';
import { UsersService } from '../users/users.service.js';
import type {
  PlacementAnswerResultDto,
  PlacementAttemptDto,
  PlacementItemDto,
  PlacementResultDto,
  PlacementStatusDto,
} from './dto/placement.dto.js';
import type {
  PlacementAnswerDto,
  StartPlacementAttemptDto,
} from './dto/placement-requests.dto.js';
import {
  OPEN_PLACEMENT_ATTEMPT_INDEX,
  PlacementAttempt,
} from './placement-attempt.entity.js';
import {
  OPEN_PLACEMENT_STATUSES,
  type PlacementAttemptResult,
} from './placement-attempt.types.js';
import { PlacementItem } from './placement-item.entity.js';
import { PlacementResponse } from './placement-response.entity.js';
import { placementConfig } from './placement.config.js';
import type {
  PlacementBlock,
  PlacementForm,
  PlacementStage,
} from './placement.enums.js';
import { PlacementErrors } from './placement.errors.js';
import {
  type PlacementClientItem,
  type PlacementItemKey,
  type BuildStageOptions,
  type BuiltStage,
  type PlacementBankItem,
  type PlacementScoredResponse,
  PlacementBankIncompleteError,
  buildStage,
  canStartAt,
  isExpired,
  pickForm,
  routeFor,
  scorePlacement,
  suggestion,
} from './placement.rules.js';

/** Resultado de `start`: el intento y si se creó ahora. */
export interface StartPlacementAttemptResult {
  attempt: PlacementAttemptDto;
  created: boolean;
}

/** Lo que necesita el DTO de cada respuesta guardada. */
type StoredResponse = Pick<
  PlacementResponse,
  'itemId' | 'optionGiven' | 'correct' | 'createdAt'
>;

/** El intento estaba abierto pero venció: se marcó abandonado. */
const ABANDONED = Symbol('abandoned');

/**
 * Examen de nivel (fase 7, corte 7.3) para invitados y cuentas. Las reglas
 * (forma, etapas, ruta, puntuación, cooldown y vencimiento) son puras y
 * viven en `placement.rules.ts`; aquí van la persistencia y los bloqueos.
 * No da puntos ni logros, para no premiar repetirlo.
 */
@Injectable()
export class PlacementService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly users: UsersService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(RANDOM) private readonly random: Random,
  ) {}

  /** `GET /placement/status`: intento abierto, último resultado y cooldown. */
  async status(user: User): Promise<PlacementStatusDto> {
    const manager = this.dataSource.manager;
    const now = this.clock.now();
    let open = await this.findOpen(manager, user.id);
    if (open && isExpired(open.startedAt, now)) {
      await this.abandon(manager, open);
      open = null;
    }
    const last = await this.findLastFinished(manager, user.id);
    return {
      openAttemptId: open?.id ?? null,
      lastResult: last
        ? {
            attemptId: last.id,
            finishedAt: last.finishedAt!,
            applied: last.applied,
            result: toResultDto(last.result!),
          }
        : null,
      canStartAt: canStartAt(last?.finishedAt ?? null, now),
    };
  }

  /**
   * Empieza un intento con la etapa 1, o devuelve el abierto. La forma es la
   * contraria a la del último iniciado. 409 `PLACEMENT_COOLDOWN` si aún no
   * pasaron los días desde el último terminado. Si otra petición crea el
   * intento a la vez (índice único), devuelve ese.
   */
  async start(
    user: User,
    body: StartPlacementAttemptDto,
  ): Promise<StartPlacementAttemptResult> {
    try {
      return await this.dataSource.transaction((manager) =>
        this.startIn(manager, user, body),
      );
    } catch (error) {
      if (!isUniqueViolation(error, OPEN_PLACEMENT_ATTEMPT_INDEX)) throw error;
      const manager = this.dataSource.manager;
      const open = await this.findOpen(manager, user.id);
      if (!open) throw error;
      return {
        attempt: await this.attemptDto(manager, open),
        created: false,
      };
    }
  }

  /** `GET /placement/attempts/:id`: estado para retomar. */
  async getAttempt(user: User, id: string): Promise<PlacementAttemptDto> {
    const manager = this.dataSource.manager;
    const attempt = await manager.findOneBy(PlacementAttempt, {
      id,
      userId: user.id,
    });
    if (!attempt) throw PlacementErrors.attemptNotFound();
    if (isOpen(attempt) && isExpired(attempt.startedAt, this.clock.now())) {
      await this.abandon(manager, attempt);
      attempt.status = 'abandoned';
    }
    return this.attemptDto(manager, attempt);
  }

  /**
   * Guarda una respuesta de la etapa en curso (`optionId: null` es "No lo
   * sé"). Con el intento bloqueado: cada pregunta se responde una vez. Al
   * responder la última de la etapa 1 calcula la ruta y sirve la etapa 2.
   */
  async answer(
    user: User,
    id: string,
    body: PlacementAnswerDto,
  ): Promise<PlacementAnswerResultDto> {
    const outcome = await this.dataSource.transaction(async (manager) => {
      const attempt = await this.lock(manager, user.id, id);
      if (!isOpen(attempt)) throw PlacementErrors.attemptClosed();
      const now = this.clock.now();
      if (isExpired(attempt.startedAt, now)) {
        await this.abandon(manager, attempt);
        return ABANDONED;
      }

      const responses = await this.responses(manager, attempt.id);
      if (responses.some((r) => r.itemId === body.itemId)) {
        throw PlacementErrors.alreadyAnswered();
      }
      const stage: PlacementStage = attempt.status === 'stage1' ? 1 : 2;
      const stageKey = stageKeyOf(attempt, stage);
      const key = Object.hasOwn(stageKey, body.itemId)
        ? stageKey[body.itemId]
        : undefined;
      if (!key) throw PlacementErrors.itemNotInStage();

      let optionGiven: string | null = null;
      let correct = false;
      if (body.optionId !== null) {
        const option = Object.hasOwn(key.options, body.optionId)
          ? key.options[body.optionId]
          : undefined;
        if (!option) throw PlacementErrors.invalidOption();
        optionGiven = option.text;
        correct = option.correct;
      }

      await manager.insert(PlacementResponse, {
        attemptId: attempt.id,
        itemId: body.itemId,
        optionGiven,
        correct,
        msToAnswer: msToAnswer(attempt, responses, now),
        createdAt: now,
      });

      const inStage = responses.filter((r) =>
        Object.hasOwn(stageKey, r.itemId),
      );
      const answeredInStage = inStage.length + 1;
      const stageComplete = answeredInStage === Object.keys(stageKey).length;
      let items: PlacementAnswerResultDto['items'] = null;
      if (stage === 1 && stageComplete) {
        const stage1Correct =
          inStage.filter((r) => r.correct).length + (correct ? 1 : 0);
        items = await this.serveStage2(
          manager,
          attempt,
          routeFor(stage1Correct),
          now,
        );
      }

      return {
        stage: attempt.status === 'stage2' ? 2 : 1,
        items,
        answeredCount: responses.length + 1,
        totalItems: totalItems(
          attempt,
          await this.stage2Size(manager, attempt),
        ),
        readyToFinish: stage === 2 && stageComplete,
      } satisfies PlacementAnswerResultDto;
    });
    if (outcome === ABANDONED) throw PlacementErrors.attemptClosed();
    return outcome;
  }

  /**
   * Termina el intento: exige todas las respuestas, calcula el nivel y lo
   * compara con el actual. Repetirlo sobre un intento terminado devuelve el
   * mismo resultado. Sobre uno abandonado (o que vence ahora), 404
   * `PLACEMENT_ATTEMPT_NOT_FOUND` "ya no está abierto", igual que `answer`.
   *
   * Abandonar (`abandon`) solo cambia `status`: `finishedAt` queda `null` y
   * `findLastFinished` mira solo `status = 'finished'`, así que un abandonado
   * no activa el cooldown (`canStartAt`), aunque sí cuenta para la forma.
   */
  async finish(user: User, id: string): Promise<PlacementResultDto> {
    const outcome = await this.dataSource.transaction(async (manager) => {
      const attempt = await this.lock(manager, user.id, id);
      if (attempt.status === 'finished') return toResultDto(attempt.result!);
      if (attempt.status === 'abandoned') throw PlacementErrors.attemptClosed();
      const now = this.clock.now();
      if (isExpired(attempt.startedAt, now)) {
        await this.abandon(manager, attempt);
        return ABANDONED;
      }

      const responses = await this.responses(manager, attempt.id);
      const total = totalItems(
        attempt,
        await this.stage2Size(manager, attempt),
      );
      if (attempt.status !== 'stage2' || responses.length < total) {
        throw PlacementErrors.incomplete(responses.length, total);
      }

      const scored: PlacementScoredResponse[] = responses.map((r) => {
        const key = keyOf(attempt, r.itemId);
        return {
          level: key.level,
          skill: key.skill,
          correct: r.optionGiven === null ? null : r.correct,
        };
      });
      const score = scorePlacement(scored, attempt.route!);
      const result: PlacementAttemptResult = {
        level: score.level,
        label: score.capped ? `${score.level} o superior` : score.level,
        capped: score.capped,
        perLevel: score.perLevel,
        perSkill: score.perSkill,
        listeningIncluded: attempt.listeningIncluded,
        currentLevel: user.cefrLevel,
        suggestion: suggestion(score, user.cefrLevel),
      };
      attempt.status = 'finished';
      attempt.finishedAt = now;
      attempt.result = result;
      await manager.save(attempt);
      return toResultDto(result);
    });
    if (outcome === ABANDONED) throw PlacementErrors.attemptClosed();
    return outcome;
  }

  /**
   * Acepta (cambia el nivel con origen `placement`, también si es igual al
   * actual) o rechaza el resultado. Una sola vez por intento. El cambio de
   * nivel y la marca del intento van en la misma transacción.
   */
  apply(user: User, id: string, accept: boolean): Promise<MeDto> {
    return this.dataSource.transaction(async (manager) => {
      const attempt = await this.lock(manager, user.id, id);
      if (attempt.status !== 'finished') throw PlacementErrors.notFinished();
      if (attempt.applied !== null) throw PlacementErrors.alreadyApplied();

      let updated: User = user;
      if (accept) {
        // En esta misma transacción: el nivel y la marca del intento se
        // guardan juntos o no se guarda ninguno.
        updated = await this.users.setLevel(
          user,
          attempt.result!.level,
          'placement',
          manager,
        );
      }
      attempt.applied = accept ? 'accepted' : 'declined';
      await manager.save(attempt);
      return toMeDto(updated);
    });
  }

  // -------------------------------------------------------------------------

  private async startIn(
    manager: EntityManager,
    user: User,
    body: StartPlacementAttemptDto,
  ): Promise<StartPlacementAttemptResult> {
    const now = this.clock.now();
    const open = await this.findOpen(manager, user.id);
    if (open) {
      if (!isExpired(open.startedAt, now)) {
        return {
          attempt: await this.attemptDto(manager, open),
          created: false,
        };
      }
      await this.abandon(manager, open);
    }

    const last = await this.findLastFinished(manager, user.id);
    const allowedAt = canStartAt(last?.finishedAt ?? null, now);
    if (allowedAt) throw PlacementErrors.cooldown(allowedAt);

    const lastStarted = await manager.findOne(PlacementAttempt, {
      where: { userId: user.id },
      order: { startedAt: 'DESC' },
    });
    const form = pickForm(lastStarted?.form ?? null);
    const built = this.build(await this.bank(manager, 1, form, null), {
      stage: 1,
      form,
      block: null,
      listeningIncluded: body.listening,
    });
    const attempt = await manager.save(
      manager.create(PlacementAttempt, {
        userId: user.id,
        status: 'stage1',
        form,
        route: null,
        listeningIncluded: body.listening,
        selfAssessment: body.selfAssessment ?? null,
        items: { stage1: built.items, stage2: null },
        key: { stage1: built.key, stage2: null },
        result: null,
        applied: null,
        startedAt: now,
        stage2ServedAt: null,
        finishedAt: null,
      }),
    );
    return {
      attempt: toAttemptDto(
        attempt,
        [],
        await this.stage2Size(manager, attempt),
      ),
      created: true,
    };
  }

  /** Arma la etapa 2 del bloque `route` y la guarda en el intento. */
  private async serveStage2(
    manager: EntityManager,
    attempt: PlacementAttempt,
    route: PlacementBlock,
    now: Date,
  ) {
    const built = this.build(await this.bank(manager, 2, attempt.form, route), {
      stage: 2,
      form: attempt.form,
      block: route,
      listeningIncluded: attempt.listeningIncluded,
    });
    attempt.status = 'stage2';
    attempt.route = route;
    attempt.items = { ...attempt.items, stage2: built.items };
    attempt.key = { ...attempt.key, stage2: built.key };
    attempt.stage2ServedAt = now;
    await manager.save(attempt);
    return built.items.map(toItemDto);
  }

  /**
   * Arma una etapa. Si al banco activo le falta un ítem o un sustituto, 503
   * `PLACEMENT_UNAVAILABLE` (no un 500 genérico).
   */
  private build(
    bank: readonly PlacementBankItem[],
    options: BuildStageOptions,
  ): BuiltStage {
    try {
      return buildStage(bank, options, this.random, randomUUID);
    } catch (error) {
      if (error instanceof PlacementBankIncompleteError) {
        throw PlacementErrors.bankUnavailable();
      }
      throw error;
    }
  }

  /**
   * Preguntas de la etapa 2: las servidas si ya se armó; si no, las que
   * tendría según el banco activo de la forma (el bloque más grande, porque
   * la ruta aún no se conoce; con el banco completo todos miden lo mismo).
   */
  private async stage2Size(
    manager: EntityManager,
    attempt: PlacementAttempt,
  ): Promise<number> {
    if (attempt.items.stage2) return attempt.items.stage2.length;
    const rows = await manager.query<{ size: number }[]>(
      `SELECT count(*)::int AS size FROM placement_items
       WHERE active AND stage = 2 AND form = $1 AND substitute_for IS NULL
       GROUP BY block`,
      [attempt.form],
    );
    return Math.max(0, ...rows.map((row) => row.size));
  }

  /** Estado de un intento con sus respuestas y el tamaño real de la etapa 2. */
  private async attemptDto(
    manager: EntityManager,
    attempt: PlacementAttempt,
  ): Promise<PlacementAttemptDto> {
    return toAttemptDto(
      attempt,
      await this.responses(manager, attempt.id),
      await this.stage2Size(manager, attempt),
    );
  }

  /** Ítems activos de una etapa, forma y bloque (con sus sustitutos). */
  private bank(
    manager: EntityManager,
    stage: PlacementStage,
    form: PlacementForm,
    block: PlacementBlock | null,
  ): Promise<PlacementItem[]> {
    return manager.findBy(PlacementItem, {
      active: true,
      stage,
      form,
      block: block ?? IsNull(),
    });
  }

  private findOpen(
    manager: EntityManager,
    userId: string,
  ): Promise<PlacementAttempt | null> {
    return manager.findOneBy(PlacementAttempt, {
      userId,
      status: In([...OPEN_PLACEMENT_STATUSES]),
    });
  }

  private findLastFinished(
    manager: EntityManager,
    userId: string,
  ): Promise<PlacementAttempt | null> {
    return manager.findOne(PlacementAttempt, {
      where: { userId, status: 'finished' },
      order: { finishedAt: 'DESC' },
    });
  }

  /** Marca abandonado un intento abierto (solo si sigue abierto). */
  private async abandon(
    manager: EntityManager,
    attempt: PlacementAttempt,
  ): Promise<void> {
    await manager.update(
      PlacementAttempt,
      { id: attempt.id, status: In([...OPEN_PLACEMENT_STATUSES]) },
      { status: 'abandoned' },
    );
  }

  private async lock(
    manager: EntityManager,
    userId: string,
    id: string,
  ): Promise<PlacementAttempt> {
    const attempt = await manager.findOne(PlacementAttempt, {
      where: { id, userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!attempt) throw PlacementErrors.attemptNotFound();
    return attempt;
  }

  private responses(
    manager: EntityManager,
    attemptId: string,
  ): Promise<StoredResponse[]> {
    return manager.find(PlacementResponse, {
      select: {
        itemId: true,
        optionGiven: true,
        correct: true,
        createdAt: true,
      },
      where: { attemptId },
      order: { createdAt: 'ASC' },
    });
  }
}

// ---------------------------------------------------------------------------

function isOpen(attempt: PlacementAttempt): boolean {
  return (OPEN_PLACEMENT_STATUSES as readonly string[]).includes(
    attempt.status,
  );
}

function stageKeyOf(
  attempt: PlacementAttempt,
  stage: PlacementStage,
): Record<string, PlacementItemKey> {
  return (stage === 1 ? attempt.key.stage1 : attempt.key.stage2) ?? {};
}

function keyOf(attempt: PlacementAttempt, itemId: string): PlacementItemKey {
  const key = attempt.key.stage1[itemId] ?? attempt.key.stage2?.[itemId];
  if (!key) {
    throw new Error(`la respuesta ${itemId} no es del intento ${attempt.id}`);
  }
  return key;
}

/** Preguntas del intento: las de la etapa 1 más las de la etapa 2. */
function totalItems(attempt: PlacementAttempt, stage2Size: number): number {
  return attempt.items.stage1.length + stage2Size;
}

/**
 * Tiempo desde la respuesta anterior o desde que se sirvió la etapa (lo más
 * reciente), con tope: lo mide el servidor, no el cliente.
 */
function msToAnswer(
  attempt: PlacementAttempt,
  responses: readonly StoredResponse[],
  now: Date,
): number {
  const marks = [
    attempt.startedAt.getTime(),
    attempt.stage2ServedAt?.getTime() ?? 0,
    ...responses.map((r) => r.createdAt.getTime()),
  ];
  const elapsed = now.getTime() - Math.max(...marks);
  return Math.min(Math.max(elapsed, 0), placementConfig.maxMsToAnswer);
}

function toResultDto(result: PlacementAttemptResult): PlacementResultDto {
  return {
    level: result.level,
    label: result.label,
    capped: result.capped,
    perLevel: result.perLevel.map(({ level, correct, asked }) => ({
      level,
      correct,
      asked,
    })),
    perSkill: result.perSkill.map(({ skill, correct, asked }) => ({
      skill,
      correct,
      asked,
    })),
    listeningIncluded: result.listeningIncluded,
    currentLevel: result.currentLevel,
    suggestion: result.suggestion,
  };
}

/** DTO explícito: solo los campos del cliente de cada pregunta y opción. */
function toItemDto(item: PlacementClientItem): PlacementItemDto {
  return {
    id: item.id,
    skill: item.skill,
    prompt: item.prompt,
    passage: item.passage,
    audioText: item.audioText,
    options: item.options.map(({ optionId, text }) => ({ optionId, text })),
  };
}

/** Estado de un intento para empezarlo o retomarlo (sin respuestas). */
function toAttemptDto(
  attempt: PlacementAttempt,
  responses: readonly StoredResponse[],
  stage2Size: number,
): PlacementAttemptDto {
  const stage: PlacementStage | null =
    attempt.status === 'stage1' ? 1 : attempt.status === 'stage2' ? 2 : null;
  const stageItems =
    stage === 1
      ? attempt.items.stage1
      : stage === 2
        ? (attempt.items.stage2 ?? [])
        : [];
  const answered = new Set(responses.map((r) => r.itemId));
  const answeredItemIds = stageItems
    .filter((i) => answered.has(i.id))
    .map((i) => i.id);
  return {
    id: attempt.id,
    status: attempt.status,
    stage,
    listeningIncluded: attempt.listeningIncluded,
    items: stageItems.map(toItemDto),
    answeredItemIds,
    answeredCount: responses.length,
    totalItems: totalItems(attempt, stage2Size),
    readyToFinish: stage === 2 && answeredItemIds.length === stageItems.length,
    startedAt: attempt.startedAt,
    finishedAt: attempt.finishedAt,
    result: attempt.result ? toResultDto(attempt.result) : null,
    applied: attempt.applied,
  };
}
