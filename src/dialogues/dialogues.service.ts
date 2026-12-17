import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { contentLevelLocked } from '../common/errors/content-level.errors.js';
import {
  type LevelState,
  levelWindow,
  unlockLevel,
} from '../common/level-window.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import { ProgressAwardService } from '../progress-award/progress-award.service.js';
import type { Random } from '../study/exercise.rules.js';
import { RANDOM } from '../study/random.js';
import type { User } from '../users/user.entity.js';
import { DialogueRun } from './dialogue-run.entity.js';
import { Dialogue } from './dialogue.entity.js';
import { DialogueErrors } from './dialogues.errors.js';
import {
  buildRunOptions,
  completionBonus,
  nextDialogue,
  pointsForQuality,
  qualityCounts,
  starsFor,
} from './dialogues.rules.js';
import type {
  DialogueNodeContent,
  DialogueRunOption,
  DialogueTurnNodeContent,
} from './dialogues.types.js';
import type {
  DashboardDialoguesDto,
  DialogueDetailDto,
  DialogueNodeDto,
  DialogueRunDto,
  DialogueRunSummaryDto,
  DialogueSummaryDto,
  DialogueTurnResultDto,
} from './dto/dialogues.dto.js';
import type { SubmitDialogueChoiceDto } from './dto/dialogue-requests.dto.js';
import { UserDialogue } from './user-dialogue.entity.js';

const ACTIVE_RUN_INDEX = 'dialogue_runs_user_id_dialogue_id_active_key';

/** Columnas de `dialogues` para las listas: sin el grafo. */
const LIST_COLUMNS = {
  id: true,
  slug: true,
  order: true,
  title: true,
  cefrLevel: true,
  category: true,
  summaryEs: true,
  goalEs: true,
  character: true,
} as const;

type DialogueHeader = Omit<Dialogue, 'nodes' | 'startNode'>;

/** Un diálogo con el progreso del usuario. */
interface DialogueView {
  dialogue: DialogueHeader;
  recommended: boolean;
  levelState: LevelState;
  completed: boolean;
  progress: UserDialogue | null;
  /** Partida activa del usuario en este diálogo, si hay. */
  activeRunId: string | null;
}

/**
 * Diálogos guionados (fase 3, corte 10): catálogo, partidas y progreso. Desde
 * el corte 5.1 cada turno acredita sus puntos al instante con
 * `ProgressAwardService.award` (cuenta como actividad: racha y bono diario,
 * aunque valga 0); al llegar a un final solo se suma el bono. La calidad y el
 * feedback de una opción solo salen después de elegirla.
 */
@Injectable()
export class DialoguesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly progressAward: ProgressAwardService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(RANDOM) private readonly random: Random,
  ) {}

  /** Catálogo con el progreso del usuario (`GET /dialogues`). */
  async list(user: User): Promise<DialogueSummaryDto[]> {
    return (await this.views(user)).map(toSummaryDto);
  }

  /** Un diálogo con su objetivo (`GET /dialogues/:slug`). */
  async detail(user: User, slug: string): Promise<DialogueDetailDto> {
    const view = (await this.views(user)).find(
      (candidate) => candidate.dialogue.slug === slug,
    );
    if (!view) {
      throw DialogueErrors.dialogueNotFound();
    }
    return { ...toSummaryDto(view), goalEs: view.dialogue.goalEs };
  }

  /**
   * Empieza una partida nueva en el nodo `start`. Si había una activa de ese
   * diálogo, la abandona (sin puntos ni progreso). Un diálogo `locked` para
   * el nivel del usuario no se puede empezar (403 `CONTENT_LEVEL_LOCKED`);
   * una partida ya empezada sí se puede seguir y terminar (D7).
   */
  async startRun(user: User, slug: string): Promise<DialogueRunDto> {
    const dialogue = await this.dataSource.manager.findOneBy(Dialogue, {
      slug,
    });
    if (!dialogue) {
      throw DialogueErrors.dialogueNotFound();
    }
    if (levelWindow(user.cefrLevel, dialogue.cefrLevel) === 'locked') {
      throw contentLevelLocked(unlockLevel(dialogue.cefrLevel));
    }
    const create = () =>
      this.dataSource.transaction((manager) =>
        this.createRun(manager, user.id, dialogue),
      );
    let run: DialogueRun;
    try {
      run = await create();
    } catch (error) {
      // Otra petición empezó una partida del mismo diálogo a la vez: se
      // reintenta una vez, y esta abandona aquella.
      if (!isUniqueViolation(error, ACTIVE_RUN_INDEX)) throw error;
      run = await create();
    }
    return toRunDto(run, dialogue);
  }

  /** La partida, si es del usuario: para retomarla al recargar. */
  async getRun(user: User, runId: string): Promise<DialogueRunDto> {
    const manager = this.dataSource.manager;
    const run = await manager.findOneBy(DialogueRun, {
      id: runId,
      userId: user.id,
    });
    if (!run) {
      throw DialogueErrors.runNotFound();
    }
    const dialogue = await manager.findOneByOrFail(Dialogue, {
      id: run.dialogueId,
    });
    return toRunDto(run, dialogue);
  }

  /**
   * Juega un turno. En una transacción, con la partida bloqueada: guarda el
   * turno, avanza al siguiente nodo y, si es un final, calcula las estrellas
   * y actualiza el progreso. Acredita los puntos del turno (y el bono si
   * terminó) con `award`, que también evalúa los logros. Los puntos de los
   * turnos anteriores ya se acreditaron: nunca se vuelven a sumar.
   */
  choose(
    user: User,
    runId: string,
    { choiceId }: SubmitDialogueChoiceDto,
  ): Promise<DialogueTurnResultDto> {
    return this.dataSource.transaction(async (manager) => {
      const run = await this.lockRun(manager, user.id, runId);
      if (run.status !== 'active') {
        throw DialogueErrors.runFinished();
      }
      const option = run.options.find((candidate) => candidate.id === choiceId);
      if (!option) {
        throw DialogueErrors.invalidChoice();
      }

      const dialogue = await manager.findOneByOrFail(Dialogue, {
        id: run.dialogueId,
      });
      const node = turnNode(dialogue, run.currentNode);
      const choice = node.choices[option.choiceIndex];
      const best = node.choices.find((c) => c.quality === 'best') ?? choice;
      const points = pointsForQuality(choice.quality);
      const next = nodeOf(dialogue, choice.next);

      run.turns = [
        ...run.turns,
        {
          nodeId: run.currentNode,
          choiceIndex: option.choiceIndex,
          textEn: choice.textEn,
          quality: choice.quality,
          points,
        },
      ];
      run.points += points;
      run.currentNode = choice.next;

      let summary: DialogueRunSummaryDto | null = null;
      if (next.end) {
        summary = await this.complete(manager, run);
      } else {
        run.options = buildRunOptions(
          next.choices.length,
          this.random,
          randomUUID,
        );
      }
      await manager.save(run);

      const progress = await this.progressAward.award(
        manager,
        user,
        points + (summary?.bonus ?? 0),
      );

      return {
        quality: choice.quality,
        feedbackEs: choice.feedbackEs,
        chosenTextEn: choice.textEn,
        bestTextEn: best.textEn,
        pointsAwarded: points,
        node: toNodeDto(dialogue, run.currentNode, run.options),
        finished: next.end,
        summary,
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
   * Abandona la partida activa. Los puntos de sus turnos ya se acreditaron;
   * solo se pierden el bono y el progreso (estrellas, completado).
   */
  abandon(user: User, runId: string): Promise<DialogueRunDto> {
    return this.dataSource.transaction(async (manager) => {
      const run = await this.lockRun(manager, user.id, runId);
      if (run.status !== 'active') {
        throw DialogueErrors.runFinished();
      }
      run.status = 'abandoned';
      run.options = [];
      run.finishedAt = this.clock.now();
      await manager.save(run);
      const dialogue = await manager.findOneByOrFail(Dialogue, {
        id: run.dialogueId,
      });
      return toRunDto(run, dialogue);
    });
  }

  /** Bloque `dialogues` del panel: el siguiente para jugar y el avance. */
  async summary(user: User): Promise<DashboardDialoguesDto> {
    const views = await this.views(user);
    const next = nextDialogue(views);
    return {
      next: next
        ? {
            slug: next.dialogue.slug,
            title: next.dialogue.title,
            cefrLevel: next.dialogue.cefrLevel,
            isChallenge: next.isChallenge,
          }
        : null,
      completed: views.filter((view) => view.completed).length,
      total: views.length,
    };
  }

  /** Todos los diálogos por `order`, con el progreso del usuario. */
  private async views(user: User): Promise<DialogueView[]> {
    const manager = this.dataSource.manager;
    const [dialogues, progress, active] = await Promise.all([
      manager.find(Dialogue, {
        select: LIST_COLUMNS,
        order: { order: 'ASC' },
      }),
      manager.findBy(UserDialogue, { userId: user.id }),
      manager.find(DialogueRun, {
        select: { id: true, dialogueId: true },
        where: { userId: user.id, status: 'active' },
      }),
    ]);
    const byDialogue = new Map(progress.map((row) => [row.dialogueId, row]));
    const activeByDialogue = new Map(
      active.map((run) => [run.dialogueId, run.id]),
    );
    return dialogues.map((dialogue) => {
      const row = byDialogue.get(dialogue.id) ?? null;
      return {
        dialogue,
        recommended: dialogue.cefrLevel === user.cefrLevel,
        levelState: levelWindow(user.cefrLevel, dialogue.cefrLevel),
        completed: row !== null && row.firstCompletedAt !== null,
        progress: row,
        activeRunId: activeByDialogue.get(dialogue.id) ?? null,
      };
    });
  }

  /** Abandona la activa del diálogo, si hay, y crea la nueva. */
  private async createRun(
    manager: EntityManager,
    userId: string,
    dialogue: Dialogue,
  ): Promise<DialogueRun> {
    const now = this.clock.now();
    await manager.update(
      DialogueRun,
      { userId, dialogueId: dialogue.id, status: 'active' },
      { status: 'abandoned', options: [], finishedAt: now },
    );
    const start = turnNode(dialogue, dialogue.startNode);
    return manager.save(
      manager.create(DialogueRun, {
        userId,
        dialogueId: dialogue.id,
        status: 'active',
        currentNode: dialogue.startNode,
        turns: [],
        options: buildRunOptions(start.choices.length, this.random, randomUUID),
        points: 0,
        stars: null,
        startedAt: now,
        finishedAt: null,
      }),
    );
  }

  /**
   * Cierra la partida que llegó a un final: estrellas, progreso del usuario
   * (bloqueado) y bono de primera vez. No guarda la partida.
   */
  private async complete(
    manager: EntityManager,
    run: DialogueRun,
  ): Promise<DialogueRunSummaryDto> {
    const now = this.clock.now();
    const turns = run.turns.length;
    const stars = starsFor(run.points, turns);
    const progress = await this.lockProgress(
      manager,
      run.userId,
      run.dialogueId,
    );
    const firstCompletion = progress.firstCompletedAt === null;
    progress.completions += 1;
    progress.bestStars = Math.max(progress.bestStars, stars);
    if (firstCompletion) {
      progress.firstCompletedAt = now;
    }
    await manager.save(progress);

    run.status = 'completed';
    run.stars = stars;
    run.options = [];
    run.finishedAt = now;

    return {
      points: run.points,
      bonus: completionBonus(firstCompletion),
      stars,
      bestStars: progress.bestStars,
      turns,
      ...qualityCounts(run.turns),
      firstCompletion,
    };
  }

  /** La partida del usuario, bloqueada; 404 si no existe o no es suya. */
  private async lockRun(
    manager: EntityManager,
    userId: string,
    runId: string,
  ): Promise<DialogueRun> {
    const run = await manager.findOne(DialogueRun, {
      where: { id: runId, userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!run) {
      throw DialogueErrors.runNotFound();
    }
    return run;
  }

  /** Progreso del usuario en el diálogo, creado si falta y bloqueado. */
  private async lockProgress(
    manager: EntityManager,
    userId: string,
    dialogueId: string,
  ): Promise<UserDialogue> {
    await manager
      .createQueryBuilder()
      .insert()
      .into(UserDialogue)
      .values({ userId, dialogueId })
      .orIgnore()
      .execute();
    return manager.findOneOrFail(UserDialogue, {
      where: { userId, dialogueId },
      lock: { mode: 'pessimistic_write' },
    });
  }
}

/** El nodo `nodeId` del diálogo; falla si el contenido ya no lo tiene. */
function nodeOf(dialogue: Dialogue, nodeId: string): DialogueNodeContent {
  const node = dialogue.nodes[nodeId];
  if (!node) {
    throw new Error(
      `El diálogo ${dialogue.slug} no tiene el nodo ${nodeId} (¿cambió el contenido?)`,
    );
  }
  return node;
}

/** El nodo `nodeId`, que debe tener opciones. */
function turnNode(dialogue: Dialogue, nodeId: string): DialogueTurnNodeContent {
  const node = nodeOf(dialogue, nodeId);
  if (node.end) {
    throw new Error(`El nodo ${nodeId} de ${dialogue.slug} es un final`);
  }
  return node;
}

function toSummaryDto({
  dialogue,
  recommended,
  levelState,
  completed,
  progress,
  activeRunId,
}: DialogueView): DialogueSummaryDto {
  return {
    slug: dialogue.slug,
    order: dialogue.order,
    title: dialogue.title,
    cefrLevel: dialogue.cefrLevel,
    category: dialogue.category,
    summaryEs: dialogue.summaryEs,
    character: { ...dialogue.character },
    recommended,
    levelState,
    bestStars: completed ? progress!.bestStars : null,
    completions: progress?.completions ?? 0,
    activeRunId,
  };
}

/**
 * Nodo para el cliente: las opciones salen solo de `options` (ids opacos en
 * el orden barajado) y solo con su texto; nunca la calidad ni el feedback.
 */
function toNodeDto(
  dialogue: Dialogue,
  nodeId: string,
  options: readonly DialogueRunOption[],
): DialogueNodeDto {
  const node = nodeOf(dialogue, nodeId);
  return {
    nodeId,
    textEn: node.textEn,
    textEs: node.textEs,
    end: node.end,
    choices: node.end
      ? []
      : options.map(({ id, choiceIndex }) => ({
          id,
          textEn: node.choices[choiceIndex].textEn,
        })),
  };
}

function toRunDto(run: DialogueRun, dialogue: Dialogue): DialogueRunDto {
  return {
    id: run.id,
    dialogueSlug: dialogue.slug,
    status: run.status,
    character: { ...dialogue.character },
    turnCount: run.turns.length,
    node: toNodeDto(dialogue, run.currentNode, run.options),
  };
}
