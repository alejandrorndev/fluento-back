import { jest } from '@jest/globals';
import type { DataSource, EntityManager } from 'typeorm';
import type { CefrLevel } from '../common/cefr-level.js';
import { FakeClock } from '../common/clock/testing/fake-clock.js';
import type { ProgressUpdateDto } from '../progress-award/dto/progress-update.dto.js';
import type { ProgressAwardService } from '../progress-award/progress-award.service.js';
import type { User } from '../users/user.entity.js';
import { DialogueRun } from './dialogue-run.entity.js';
import { Dialogue } from './dialogue.entity.js';
import { DialoguesService } from './dialogues.service.js';
import { UserDialogue } from './user-dialogue.entity.js';

const USER = {
  id: 'user-1',
  timezone: 'America/Bogota',
  cefrLevel: 'A1',
} as User;

/** n1 → (best|wrong) → n2 → best → end. */
function dialogue(
  id = 'd-1',
  slug = 'coffee',
  cefrLevel: CefrLevel = 'A1',
): Dialogue {
  return {
    id,
    slug,
    order: 1,
    title: 'Café',
    cefrLevel,
    category: 'daily',
    summaryEs: 'Pide un café',
    goalEs: 'Pide',
    character: { name: 'Sam', roleEs: 'Barista', avatar: '☕' },
    startNode: 'n1',
    nodes: {
      n1: {
        textEn: 'Hi',
        textEs: 'Hola',
        end: false,
        choices: [
          { textEn: 'A', quality: 'best', feedbackEs: 'ok', next: 'n2' },
          { textEn: 'B', quality: 'wrong', feedbackEs: 'no', next: 'n2' },
        ],
      },
      n2: {
        textEn: 'More?',
        textEs: '¿Más?',
        end: false,
        choices: [
          { textEn: 'C', quality: 'best', feedbackEs: 'ok', next: 'end' },
        ],
      },
      end: { textEn: 'Bye', textEs: 'Adiós', end: true },
    },
  } as unknown as Dialogue;
}

function run(over: Partial<DialogueRun> = {}): DialogueRun {
  return {
    id: 'run-1',
    userId: USER.id,
    dialogueId: 'd-1',
    status: 'active',
    currentNode: 'n1',
    turns: [],
    options: [
      { id: 'opt-best', choiceIndex: 0 },
      { id: 'opt-wrong', choiceIndex: 1 },
    ],
    points: 0,
    stars: null,
    startedAt: new Date(),
    finishedAt: null,
    ...over,
  } as DialogueRun;
}

function progressDto(points: number): ProgressUpdateDto {
  return {
    pointsAwarded: points,
    dailyBonus: 0,
    totalPoints: 100 + points,
    gameLevel: 2,
    currentStreak: 3,
    streakExtended: false,
    newAchievements: [],
  };
}

function setup(
  current: DialogueRun,
  catalog: Dialogue[] = [dialogue(), dialogue('d-2', 'other')],
) {
  const progressRow = {
    userId: USER.id,
    dialogueId: 'd-1',
    completions: 0,
    bestStars: 0,
    firstCompletedAt: null,
  } as unknown as UserDialogue;
  const chain = {
    insert: () => chain,
    into: () => chain,
    values: () => chain,
    orIgnore: () => chain,
    execute: () => Promise.resolve({}),
  };
  const manager = {
    findOne: jest.fn(() => Promise.resolve(current)),
    findOneByOrFail: jest.fn(() =>
      Promise.resolve(catalog.find((d) => d.id === current.dialogueId)!),
    ),
    findOneBy: jest.fn((_entity: unknown, { slug }: { slug: string }) =>
      Promise.resolve(catalog.find((d) => d.slug === slug) ?? null),
    ),
    findOneOrFail: jest.fn(() => Promise.resolve(progressRow)),
    save: jest.fn(<T>(entity: T) => Promise.resolve(entity)),
    createQueryBuilder: () => chain,
    find: jest.fn((entity: unknown) =>
      Promise.resolve(
        entity === Dialogue
          ? catalog
          : entity === DialogueRun
            ? [{ id: 'run-9', dialogueId: 'd-2' }]
            : [],
      ),
    ),
    findBy: jest.fn(() => Promise.resolve([])),
  } as unknown as EntityManager;
  const transaction = jest.fn((fn: (m: EntityManager) => unknown) =>
    fn(manager),
  );
  const dataSource = { manager, transaction } as unknown as DataSource;
  const award = jest.fn((_m: EntityManager, _u: User, points: number) =>
    Promise.resolve(progressDto(points)),
  );
  const progressAward = { award } as unknown as ProgressAwardService;
  const service = new DialoguesService(
    dataSource,
    progressAward,
    new FakeClock(),
    () => 0.5,
  );
  return { service, award, manager, transaction };
}

describe('DialoguesService', () => {
  it('acredita los puntos de un turno intermedio al instante', async () => {
    const { service, award, manager } = setup(run());

    const result = await service.choose(USER, 'run-1', {
      choiceId: 'opt-best',
    });

    expect(award).toHaveBeenCalledTimes(1);
    expect(award).toHaveBeenCalledWith(manager, USER, 5);
    expect(result.pointsAwarded).toBe(5);
    expect(result.finished).toBe(false);
    expect(result.progress).toEqual(progressDto(5));
    expect(result.stats).toEqual({ totalPoints: 105, gameLevel: 2 });
  });

  it('un turno de 0 puntos igual cuenta como actividad', async () => {
    const { service, award, manager } = setup(run());

    const result = await service.choose(USER, 'run-1', {
      choiceId: 'opt-wrong',
    });

    expect(award).toHaveBeenCalledWith(manager, USER, 0);
    expect(result.pointsAwarded).toBe(0);
    expect(result.progress.pointsAwarded).toBe(0);
  });

  it('al llegar al final acredita solo el último turno y el bono, no la partida', async () => {
    const { service, award, manager } = setup(
      run({
        currentNode: 'n2',
        options: [{ id: 'opt-last', choiceIndex: 0 }],
        turns: [
          {
            nodeId: 'n1',
            choiceIndex: 0,
            textEn: 'A',
            quality: 'best',
            points: 5,
          },
        ],
        points: 5,
      }),
    );

    const result = await service.choose(USER, 'run-1', {
      choiceId: 'opt-last',
    });

    expect(result.finished).toBe(true);
    expect(result.summary).toMatchObject({
      points: 10,
      bonus: 10,
      stars: 3,
      firstCompletion: true,
    });
    // 5 del último turno + 10 de bono; los 5 del primer turno ya se dieron.
    expect(award).toHaveBeenCalledTimes(1);
    expect(award).toHaveBeenCalledWith(manager, USER, 15);
  });

  it('la lista trae la partida activa de cada diálogo', async () => {
    const { service } = setup(run());

    const list = await service.list(USER);

    expect(list.map((d) => [d.slug, d.activeRunId])).toEqual([
      ['coffee', null],
      ['other', 'run-9'],
    ]);
  });

  describe('nivel (fase 7)', () => {
    /** Para un A1: A1 available, A2 challenge, B1 locked. */
    const catalog = () => [
      dialogue('d-1', 'coffee', 'A1'),
      dialogue('d-2', 'standup', 'A2'),
      dialogue('d-3', 'doctor', 'B1'),
    ];

    it('la lista y el detalle traen levelState; el detalle de uno locked responde', async () => {
      const { service } = setup(run(), catalog());

      const list = await service.list(USER);
      expect(list.map((d) => [d.slug, d.levelState])).toEqual([
        ['coffee', 'available'],
        ['standup', 'challenge'],
        ['doctor', 'locked'],
      ]);
      await expect(service.detail(USER, 'doctor')).resolves.toMatchObject({
        slug: 'doctor',
        levelState: 'locked',
        goalEs: 'Pide',
      });
    });

    it('empezar uno locked: 403 CONTENT_LEVEL_LOCKED con requiredLevel = nivel anterior (A2 para B1), sin tocar nada', async () => {
      const { service, transaction } = setup(run(), catalog());

      await expect(service.startRun(USER, 'doctor')).rejects.toMatchObject({
        statusCode: 403,
        code: 'CONTENT_LEVEL_LOCKED',
        details: { requiredLevel: 'A2' },
      });
      expect(transaction).not.toHaveBeenCalled();
    });

    it('uno challenge sí se puede empezar', async () => {
      const { service, transaction } = setup(run(), catalog());
      transaction.mockImplementationOnce(() =>
        Promise.resolve(run({ dialogueId: 'd-2' })),
      );

      await expect(service.startRun(USER, 'standup')).resolves.toMatchObject({
        dialogueSlug: 'standup',
        status: 'active',
      });
    });

    it('una partida activa de un diálogo que quedó locked se puede jugar y terminar', async () => {
      const locked = [dialogue('d-1', 'coffee', 'B1')];
      const { service } = setup(run(), locked);
      await expect(
        service.choose(USER, 'run-1', { choiceId: 'opt-best' }),
      ).resolves.toMatchObject({ finished: false });

      const last = setup(
        run({
          currentNode: 'n2',
          options: [{ id: 'opt-c', choiceIndex: 0 }],
        }),
        locked,
      );
      await expect(
        last.service.choose(USER, 'run-1', { choiceId: 'opt-c' }),
      ).resolves.toMatchObject({ finished: true });
    });

    it('el panel sugiere el challenge con isChallenge cuando no quedan available', async () => {
      const { service } = setup(run(), [
        dialogue('d-2', 'standup', 'A2'),
        dialogue('d-3', 'doctor', 'B1'),
      ]);

      await expect(service.summary(USER)).resolves.toMatchObject({
        next: { slug: 'standup', cefrLevel: 'A2', isChallenge: true },
      });
    });
  });
});
