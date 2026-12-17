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
import type {
  DashboardStoriesDto,
  StoryAnswerResultDto,
  StoryDecisionResultDto,
  StoryDetailDto,
  StoryNodeDto,
  StoryRunAnswerDto,
  StoryRunDto,
  StoryRunSummaryDto,
  StorySummaryDto,
} from './dto/stories.dto.js';
import type { SubmitStoryOptionDto } from './dto/story-requests.dto.js';
import { StoryErrors } from './stories.errors.js';
import {
  buildRunOptions,
  newEndingBonus,
  nextStory,
  pointsForAnswer,
} from './stories.rules.js';
import {
  endingsOf,
  isEndingNode,
  type StoryEndingContent,
  type StoryNodeContent,
  type StoryPassageNodeContent,
  type StoryRunOptions,
} from './stories.types.js';
import { StoryRun } from './story-run.entity.js';
import { Story } from './story.entity.js';
import { UserStoryEnding } from './user-story-ending.entity.js';

const ACTIVE_RUN_INDEX = 'story_runs_user_id_story_id_active_key';
const NO_OPTIONS: StoryRunOptions = { question: [], decision: [] };

/** Una historia con el progreso del usuario. */
interface StoryView {
  story: Story;
  recommended: boolean;
  levelState: LevelState;
  /** Finales de la historia, en el orden del contenido. */
  endings: StoryEndingContent[];
  /** Finales que el usuario descubrió (solo los que siguen en el contenido), por fecha. */
  found: StoryEndingContent[];
  endingsFound: number;
  endingsTotal: number;
  /** Lectura activa del usuario en esta historia, si hay. */
  activeRunId: string | null;
}

/**
 * Historias con decisiones (fase 3, corte 11): catálogo, lecturas y finales
 * descubiertos. Desde el corte 5.1 cada respuesta acredita sus puntos al
 * instante con `ProgressAwardService.award` (cuenta como actividad aunque
 * valga 0); al llegar a un final solo se suma el bono de final nuevo. Las
 * decisiones intermedias no se puntúan. La respuesta de una pregunta y el
 * destino de una decisión solo salen después de elegir.
 */
@Injectable()
export class StoriesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly progressAward: ProgressAwardService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(RANDOM) private readonly random: Random,
  ) {}

  /** Catálogo con el progreso del usuario (`GET /stories`). */
  async list(user: User): Promise<StorySummaryDto[]> {
    return (await this.views(user)).map(toSummaryDto);
  }

  /** Una historia con sus finales descubiertos (`GET /stories/:slug`). */
  async detail(user: User, slug: string): Promise<StoryDetailDto> {
    const view = (await this.views(user)).find(
      (candidate) => candidate.story.slug === slug,
    );
    if (!view) {
      throw StoryErrors.storyNotFound();
    }
    return {
      ...toSummaryDto(view),
      endings: view.found.map((ending) => ({ ...ending })),
    };
  }

  /**
   * Empieza una lectura nueva en el nodo `start`. Si había una activa de esa
   * historia, la abandona (sin puntos ni progreso). Una historia `locked`
   * para el nivel del usuario no se puede empezar (403
   * `CONTENT_LEVEL_LOCKED`); una lectura ya empezada sí se puede seguir y
   * terminar (D7).
   */
  async startRun(user: User, slug: string): Promise<StoryRunDto> {
    const story = await this.dataSource.manager.findOneBy(Story, { slug });
    if (!story) {
      throw StoryErrors.storyNotFound();
    }
    if (levelWindow(user.cefrLevel, story.cefrLevel) === 'locked') {
      throw contentLevelLocked(unlockLevel(story.cefrLevel));
    }
    const create = () =>
      this.dataSource.transaction((manager) =>
        this.createRun(manager, user.id, story),
      );
    let run: StoryRun;
    try {
      run = await create();
    } catch (error) {
      // Otra petición empezó una lectura de la misma historia a la vez: se
      // reintenta una vez, y esta abandona aquella.
      if (!isUniqueViolation(error, ACTIVE_RUN_INDEX)) throw error;
      run = await create();
    }
    return toRunDto(run, story);
  }

  /** La lectura, si es del usuario: para retomarla al recargar. */
  async getRun(user: User, runId: string): Promise<StoryRunDto> {
    const manager = this.dataSource.manager;
    const run = await manager.findOneBy(StoryRun, {
      id: runId,
      userId: user.id,
    });
    if (!run) {
      throw StoryErrors.runNotFound();
    }
    const story = await manager.findOneByOrFail(Story, { id: run.storyId });
    return toRunDto(run, story);
  }

  /**
   * Responde la pregunta del nodo actual. En una transacción, con la lectura
   * bloqueada: guarda la respuesta y acredita sus puntos con `award` (también
   * con 0: practicar cuenta para la racha). `run.points` queda como registro
   * de lo que ganó la lectura.
   */
  answer(
    user: User,
    runId: string,
    { optionId }: SubmitStoryOptionDto,
  ): Promise<StoryAnswerResultDto> {
    return this.dataSource.transaction(async (manager) => {
      const run = await this.lockActiveRun(manager, user.id, runId);
      if (run.answerOptionId !== null) {
        throw StoryErrors.questionAlreadyAnswered();
      }
      const option = run.options.question.find((o) => o.id === optionId);
      if (!option) {
        throw StoryErrors.invalidOption('pregunta');
      }
      const story = await manager.findOneByOrFail(Story, { id: run.storyId });
      const node = passageNode(story, run.currentNode);
      const result = answerOf(node, run.options, optionId)!;
      const points = pointsForAnswer(result.correct);

      run.answerOptionId = optionId;
      run.questions += 1;
      run.correctAnswers += result.correct ? 1 : 0;
      run.points += points;
      await manager.save(run);

      const progress = await this.progressAward.award(manager, user, points);
      return {
        correct: result.correct,
        correctOptionId: result.correctOptionId,
        correctAnswer: result.correctAnswer,
        explanationEs: result.explanationEs,
        pointsAwarded: points,
        stats: {
          totalPoints: progress.totalPoints,
          gameLevel: progress.gameLevel,
        },
        progress,
      };
    });
  }

  /**
   * Toma una decisión del nodo actual (exige haber respondido su pregunta).
   * En una transacción, con la lectura bloqueada: avanza al siguiente nodo y,
   * si es un final, registra el final y acredita solo el bono de final nuevo
   * con `award` (0 si ya lo conocía; cuenta como actividad y evalúa los
   * logros). Las respuestas ya se acreditaron. Una decisión intermedia no se
   * puntúa: `progress` es el estado actual (`current`), sin otorgar nada.
   */
  decide(
    user: User,
    runId: string,
    { optionId }: SubmitStoryOptionDto,
  ): Promise<StoryDecisionResultDto> {
    return this.dataSource.transaction(async (manager) => {
      const run = await this.lockActiveRun(manager, user.id, runId);
      const story = await manager.findOneByOrFail(Story, { id: run.storyId });
      const node = passageNode(story, run.currentNode);
      if (node.question && run.answerOptionId === null) {
        throw StoryErrors.questionPending();
      }
      const option = run.options.decision.find((o) => o.id === optionId);
      if (!option) {
        throw StoryErrors.invalidOption('decisión');
      }
      const choice = node.decision.options[option.optionIndex];
      const next = nodeOf(story, choice.next);

      run.currentNode = choice.next;
      run.answerOptionId = null;
      let summary: StoryRunSummaryDto | null = null;
      if (isEndingNode(next)) {
        summary = await this.complete(manager, run, story, next.ending);
      } else {
        run.options = this.optionsFor(next);
      }
      await manager.save(run);

      const progress = summary
        ? await this.progressAward.award(manager, user, summary.bonus)
        : await this.progressAward.current(manager, user);

      return {
        node: toNodeDto(story, run),
        finished: summary !== null,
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
   * Abandona la lectura activa. Los puntos de sus respuestas ya se
   * acreditaron; solo se pierde el final (y su bono).
   */
  abandon(user: User, runId: string): Promise<StoryRunDto> {
    return this.dataSource.transaction(async (manager) => {
      const run = await this.lockActiveRun(manager, user.id, runId);
      run.status = 'abandoned';
      run.options = { question: run.options.question, decision: [] };
      run.finishedAt = this.clock.now();
      await manager.save(run);
      const story = await manager.findOneByOrFail(Story, { id: run.storyId });
      return toRunDto(run, story);
    });
  }

  /** Bloque `stories` del panel: finales descubiertos y la siguiente. */
  async summary(user: User): Promise<DashboardStoriesDto> {
    const views = await this.views(user);
    const next = nextStory(views);
    return {
      endingsFound: views.reduce((sum, view) => sum + view.endingsFound, 0),
      endingsTotal: views.reduce((sum, view) => sum + view.endingsTotal, 0),
      next: next
        ? {
            slug: next.story.slug,
            title: next.story.title,
            isChallenge: next.isChallenge,
          }
        : null,
    };
  }

  /** Todas las historias por `order`, con los finales del usuario. */
  private async views(user: User): Promise<StoryView[]> {
    const manager = this.dataSource.manager;
    const [stories, found, active] = await Promise.all([
      manager.find(Story, { order: { order: 'ASC' } }),
      manager.find(UserStoryEnding, {
        where: { userId: user.id },
        order: { foundAt: 'ASC', endingId: 'ASC' },
      }),
      manager.find(StoryRun, {
        select: { id: true, storyId: true },
        where: { userId: user.id, status: 'active' },
      }),
    ]);
    const activeByStory = new Map(active.map((run) => [run.storyId, run.id]));
    return stories.map((story) => {
      const endings = endingsOf(story.nodes);
      const byId = new Map(endings.map((ending) => [ending.id, ending]));
      const discovered = found
        .filter((row) => row.storyId === story.id && byId.has(row.endingId))
        .map((row) => byId.get(row.endingId)!);
      return {
        story,
        recommended: story.cefrLevel === user.cefrLevel,
        levelState: levelWindow(user.cefrLevel, story.cefrLevel),
        endings,
        found: discovered,
        endingsFound: discovered.length,
        endingsTotal: endings.length,
        activeRunId: activeByStory.get(story.id) ?? null,
      };
    });
  }

  /** Abandona la activa de la historia, si hay, y crea la nueva. */
  private async createRun(
    manager: EntityManager,
    userId: string,
    story: Story,
  ): Promise<StoryRun> {
    const now = this.clock.now();
    const active = await manager.find(StoryRun, {
      where: { userId, storyId: story.id, status: 'active' },
      lock: { mode: 'pessimistic_write' },
    });
    for (const old of active) {
      old.status = 'abandoned';
      old.options = { question: old.options.question, decision: [] };
      old.finishedAt = now;
      await manager.save(old);
    }
    return manager.save(
      manager.create(StoryRun, {
        userId,
        storyId: story.id,
        status: 'active',
        currentNode: story.startNode,
        answerOptionId: null,
        options: this.optionsFor(passageNode(story, story.startNode)),
        correctAnswers: 0,
        questions: 0,
        points: 0,
        endingId: null,
        startedAt: now,
        finishedAt: null,
      }),
    );
  }

  /** Ids opacos nuevos, barajados, para la pregunta y la decisión del nodo. */
  private optionsFor(node: StoryPassageNodeContent): StoryRunOptions {
    return {
      question: node.question
        ? buildRunOptions(node.question.options.length, this.random, randomUUID)
        : [],
      decision: buildRunOptions(
        node.decision.options.length,
        this.random,
        randomUUID,
      ),
    };
  }

  /**
   * Cierra la lectura que llegó a un final: registra el final (si es nuevo
   * lleva el bono) y arma el resumen. No guarda la lectura.
   */
  private async complete(
    manager: EntityManager,
    run: StoryRun,
    story: Story,
    ending: StoryEndingContent,
  ): Promise<StoryRunSummaryDto> {
    const now = this.clock.now();
    const inserted = await manager
      .createQueryBuilder()
      .insert()
      .into(UserStoryEnding)
      .values({
        userId: run.userId,
        storyId: story.id,
        endingId: ending.id,
        foundAt: now,
      })
      .orIgnore()
      .returning(['id'])
      .execute();
    const newEnding = (inserted.raw as unknown[]).length > 0;

    const endingIds = new Set(endingsOf(story.nodes).map((e) => e.id));
    const rows = await manager.find(UserStoryEnding, {
      select: { endingId: true },
      where: { userId: run.userId, storyId: story.id },
    });
    const endingsFound = rows.filter((row) =>
      endingIds.has(row.endingId),
    ).length;

    run.status = 'completed';
    run.endingId = ending.id;
    run.options = NO_OPTIONS;
    run.finishedAt = now;

    return {
      endingId: ending.id,
      endingTitleEs: ending.titleEs,
      endingType: ending.type,
      newEnding,
      points: run.points,
      bonus: newEndingBonus(newEnding),
      correctAnswers: run.correctAnswers,
      questions: run.questions,
      endingsFound,
      endingsTotal: endingIds.size,
    };
  }

  /** La lectura activa del usuario, bloqueada; 404 si no existe, 409 si terminó. */
  private async lockActiveRun(
    manager: EntityManager,
    userId: string,
    runId: string,
  ): Promise<StoryRun> {
    const run = await manager.findOne(StoryRun, {
      where: { id: runId, userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!run) {
      throw StoryErrors.runNotFound();
    }
    if (run.status !== 'active') {
      throw StoryErrors.runFinished();
    }
    return run;
  }
}

/** El nodo `nodeId` de la historia; falla si el contenido ya no lo tiene. */
function nodeOf(story: Story, nodeId: string): StoryNodeContent {
  const node = story.nodes[nodeId];
  if (!node) {
    throw new Error(
      `La historia ${story.slug} no tiene el nodo ${nodeId} (¿cambió el contenido?)`,
    );
  }
  return node;
}

/** El nodo `nodeId`, que no debe ser un final. */
function passageNode(story: Story, nodeId: string): StoryPassageNodeContent {
  const node = nodeOf(story, nodeId);
  if (isEndingNode(node)) {
    throw new Error(`El nodo ${nodeId} de ${story.slug} es un final`);
  }
  return node;
}

/**
 * Resultado de elegir `optionId` en la pregunta del nodo; `null` si el nodo
 * no tiene pregunta o el id no es de sus opciones.
 */
function answerOf(
  node: StoryPassageNodeContent,
  options: StoryRunOptions,
  optionId: string,
): StoryRunAnswerDto | null {
  const question = node.question;
  const chosen = options.question.find((o) => o.id === optionId);
  if (!question || !chosen) return null;
  const correctIndex = question.options.indexOf(question.answer);
  const correctOption = options.question.find(
    (o) => o.optionIndex === correctIndex,
  )!;
  return {
    optionId,
    correct: chosen.optionIndex === correctIndex,
    correctOptionId: correctOption.id,
    correctAnswer: question.answer,
    explanationEs: question.explanationEs,
  };
}

function toSummaryDto({
  story,
  recommended,
  levelState,
  endingsFound,
  endingsTotal,
  activeRunId,
}: StoryView): StorySummaryDto {
  return {
    slug: story.slug,
    order: story.order,
    title: story.title,
    cefrLevel: story.cefrLevel,
    summaryEs: story.summaryEs,
    cover: story.cover,
    recommended,
    levelState,
    endingsFound,
    endingsTotal,
    activeRunId,
  };
}

/**
 * Nodo para el cliente: las opciones salen solo de `options` (ids opacos en
 * el orden barajado) y solo con su texto; nunca la respuesta, la explicación
 * ni el destino de una decisión.
 */
function toNodeDto(story: Story, run: StoryRun): StoryNodeDto {
  const node = nodeOf(story, run.currentNode);
  if (isEndingNode(node)) {
    return {
      nodeId: run.currentNode,
      paragraphsEn: [...node.paragraphsEn],
      question: null,
      decision: null,
      ending: { ...node.ending },
    };
  }
  const { question, decision } = node;
  return {
    nodeId: run.currentNode,
    paragraphsEn: [...node.paragraphsEn],
    question: question
      ? {
          promptEn: question.promptEn,
          options: run.options.question.map(({ id, optionIndex }) => ({
            id,
            text: question.options[optionIndex],
          })),
        }
      : null,
    decision:
      run.status === 'active' && run.options.decision.length > 0
        ? {
            promptEn: decision.promptEn,
            options: run.options.decision.map(({ id, optionIndex }) => ({
              id,
              textEn: decision.options[optionIndex].textEn,
            })),
          }
        : null,
    ending: null,
  };
}

function toRunDto(run: StoryRun, story: Story): StoryRunDto {
  const node = nodeOf(story, run.currentNode);
  return {
    id: run.id,
    storySlug: story.slug,
    status: run.status,
    node: toNodeDto(story, run),
    answer:
      run.answerOptionId !== null && !isEndingNode(node)
        ? answerOf(node, run.options, run.answerOptionId)
        : null,
    correctAnswers: run.correctAnswers,
    questions: run.questions,
  };
}
