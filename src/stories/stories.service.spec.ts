import { jest } from '@jest/globals';
import type { DataSource, EntityManager } from 'typeorm';
import type { CefrLevel } from '../common/cefr-level.js';
import { FakeClock } from '../common/clock/testing/fake-clock.js';
import type { ProgressUpdateDto } from '../progress-award/dto/progress-update.dto.js';
import type { ProgressAwardService } from '../progress-award/progress-award.service.js';
import type { User } from '../users/user.entity.js';
import { StoriesService } from './stories.service.js';
import { StoryRun } from './story-run.entity.js';
import { Story } from './story.entity.js';

const USER = {
  id: 'user-1',
  timezone: 'America/Bogota',
  cefrLevel: 'A1',
} as User;

/** s1 (pregunta) → decisión → s2 | fin; s2 → fin. */
function story(
  id = 'st-1',
  slug = 'lost-keys',
  cefrLevel: CefrLevel = 'A1',
): Story {
  return {
    id,
    slug,
    order: 1,
    title: 'Llaves',
    cefrLevel,
    summaryEs: 'Pierdes las llaves',
    cover: '🔑',
    startNode: 's1',
    nodes: {
      s1: {
        paragraphsEn: ['Keys.'],
        question: {
          promptEn: 'Where?',
          options: ['Home', 'Work'],
          answer: 'Home',
          explanationEs: 'En casa.',
        },
        decision: {
          promptEn: 'What now?',
          options: [
            { textEn: 'Go on', next: 's2' },
            { textEn: 'Stop', next: 'end' },
          ],
        },
      },
      s2: {
        paragraphsEn: ['More.'],
        question: null,
        decision: {
          promptEn: 'Again?',
          options: [{ textEn: 'End', next: 'end' }],
        },
      },
      end: {
        paragraphsEn: ['Done.'],
        ending: { id: 'found', titleEs: 'Final feliz', type: 'good' },
      },
    },
  } as unknown as Story;
}

function run(over: Partial<StoryRun> = {}): StoryRun {
  return {
    id: 'run-1',
    userId: USER.id,
    storyId: 'st-1',
    status: 'active',
    currentNode: 's1',
    answerOptionId: null,
    options: {
      question: [
        { id: 'q-home', optionIndex: 0 },
        { id: 'q-work', optionIndex: 1 },
      ],
      decision: [
        { id: 'd-on', optionIndex: 0 },
        { id: 'd-stop', optionIndex: 1 },
      ],
    },
    correctAnswers: 0,
    questions: 0,
    points: 0,
    endingId: null,
    startedAt: new Date(),
    finishedAt: null,
    ...over,
  } as StoryRun;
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
  current: StoryRun,
  newEnding = true,
  catalog: Story[] = [story(), story('st-2', 'other')],
) {
  const chain = {
    insert: () => chain,
    into: () => chain,
    values: () => chain,
    orIgnore: () => chain,
    returning: () => chain,
    execute: () => Promise.resolve({ raw: newEnding ? [{ id: 'x' }] : [] }),
  };
  const manager = {
    findOne: jest.fn(() => Promise.resolve(current)),
    findOneByOrFail: jest.fn(() =>
      Promise.resolve(catalog.find((s) => s.id === current.storyId)!),
    ),
    findOneBy: jest.fn((_entity: unknown, { slug }: { slug: string }) =>
      Promise.resolve(catalog.find((s) => s.slug === slug) ?? null),
    ),
    create: jest.fn((_entity: unknown, values: unknown) => values),
    save: jest.fn(<T>(entity: T) => Promise.resolve(entity)),
    createQueryBuilder: () => chain,
    find: jest.fn((entity: unknown) =>
      Promise.resolve(
        entity === Story
          ? catalog
          : entity === StoryRun
            ? [{ id: 'run-9', storyId: 'st-1' }]
            : [{ endingId: 'found' }],
      ),
    ),
  } as unknown as EntityManager;
  const transaction = jest.fn((fn: (m: EntityManager) => unknown) =>
    fn(manager),
  );
  const dataSource = { manager, transaction } as unknown as DataSource;
  const award = jest.fn((_m: EntityManager, _u: User, points: number) =>
    Promise.resolve(progressDto(points)),
  );
  const current_ = jest.fn(() => Promise.resolve(progressDto(0)));
  const progressAward = {
    award,
    current: current_,
  } as unknown as ProgressAwardService;
  const service = new StoriesService(
    dataSource,
    progressAward,
    new FakeClock(),
    () => 0.5,
  );
  return { service, award, current: current_, manager, transaction };
}

describe('StoriesService', () => {
  it('acredita los puntos de una respuesta correcta al instante', async () => {
    const { service, award, manager } = setup(run());

    const result = await service.answer(USER, 'run-1', { optionId: 'q-home' });

    expect(result.correct).toBe(true);
    expect(award).toHaveBeenCalledWith(manager, USER, 5);
    expect(result.progress).toEqual(progressDto(5));
    expect(result.stats).toEqual({ totalPoints: 105, gameLevel: 2 });
  });

  it('una respuesta incorrecta (0 puntos) igual cuenta como actividad', async () => {
    const { service, award, manager } = setup(run());

    const result = await service.answer(USER, 'run-1', { optionId: 'q-work' });

    expect(result.correct).toBe(false);
    expect(award).toHaveBeenCalledWith(manager, USER, 0);
    expect(result.progress.pointsAwarded).toBe(0);
  });

  it('una decisión intermedia no otorga nada: devuelve el progreso actual', async () => {
    const { service, award, current } = setup(
      run({ answerOptionId: 'q-home', points: 5 }),
    );

    const result = await service.decide(USER, 'run-1', { optionId: 'd-on' });

    expect(result.finished).toBe(false);
    expect(award).not.toHaveBeenCalled();
    expect(current).toHaveBeenCalledTimes(1);
    expect(result.progress.pointsAwarded).toBe(0);
  });

  it('al llegar a un final nuevo acredita solo el bono, no los puntos de la lectura', async () => {
    const { service, award, manager } = setup(
      run({ answerOptionId: 'q-home', points: 5, correctAnswers: 1 }),
    );

    const result = await service.decide(USER, 'run-1', {
      optionId: 'd-stop',
    });

    expect(result.finished).toBe(true);
    expect(result.summary).toMatchObject({ points: 5, bonus: 10 });
    expect(award).toHaveBeenCalledTimes(1);
    expect(award).toHaveBeenCalledWith(manager, USER, 10);
  });

  it('un final ya descubierto llama a award con 0 (cuenta como actividad)', async () => {
    const { service, award, manager } = setup(
      run({ answerOptionId: 'q-home', points: 5 }),
      false,
    );

    const result = await service.decide(USER, 'run-1', {
      optionId: 'd-stop',
    });

    expect(result.summary).toMatchObject({ newEnding: false, bonus: 0 });
    expect(award).toHaveBeenCalledWith(manager, USER, 0);
  });

  it('la lista trae la lectura activa de cada historia', async () => {
    const { service } = setup(run());

    const list = await service.list(USER);

    expect(list.map((s) => [s.slug, s.activeRunId])).toEqual([
      ['lost-keys', 'run-9'],
      ['other', null],
    ]);
  });

  describe('nivel (fase 7)', () => {
    /** Para un A1: A1 available, A2 challenge, B1 locked. */
    const catalog = () => [
      story('st-1', 'lost-keys', 'A1'),
      story('st-2', 'team', 'A2'),
      story('st-3', 'rainy', 'B1'),
    ];

    it('la lista y el detalle traen levelState; el detalle de una locked responde', async () => {
      const { service } = setup(run(), true, catalog());

      const list = await service.list(USER);
      expect(list.map((s) => [s.slug, s.levelState])).toEqual([
        ['lost-keys', 'available'],
        ['team', 'challenge'],
        ['rainy', 'locked'],
      ]);
      await expect(service.detail(USER, 'rainy')).resolves.toMatchObject({
        slug: 'rainy',
        levelState: 'locked',
      });
    });

    it('empezar una locked: 403 CONTENT_LEVEL_LOCKED con requiredLevel = nivel anterior (A2 para B1), sin tocar nada', async () => {
      const { service, transaction } = setup(run(), true, catalog());

      await expect(service.startRun(USER, 'rainy')).rejects.toMatchObject({
        statusCode: 403,
        code: 'CONTENT_LEVEL_LOCKED',
        details: { requiredLevel: 'A2' },
      });
      expect(transaction).not.toHaveBeenCalled();
    });

    it('una challenge sí se puede empezar', async () => {
      const { service, transaction } = setup(run(), true, catalog());
      transaction.mockImplementationOnce(() => Promise.resolve(run()));

      await expect(service.startRun(USER, 'team')).resolves.toMatchObject({
        storySlug: 'team',
        status: 'active',
      });

      expect(transaction).toHaveBeenCalledTimes(1);
    });

    it('una lectura activa de una historia que quedó locked se puede responder y terminar', async () => {
      const locked = [story('st-1', 'lost-keys', 'B1')];
      const { service, award, manager } = setup(run(), true, locked);
      await expect(
        service.answer(USER, 'run-1', { optionId: 'q-home' }),
      ).resolves.toMatchObject({ correct: true });
      expect(award).toHaveBeenCalledWith(manager, USER, 5);

      const finishing = setup(
        run({ answerOptionId: 'q-home', points: 5 }),
        true,
        locked,
      );
      await expect(
        finishing.service.decide(USER, 'run-1', { optionId: 'd-stop' }),
      ).resolves.toMatchObject({ finished: true });
    });

    it('el panel sugiere la challenge con isChallenge cuando no quedan available', async () => {
      const { service } = setup(run(), true, [
        story('st-2', 'team', 'A2'),
        story('st-3', 'rainy', 'B1'),
      ]);

      await expect(service.summary(USER)).resolves.toMatchObject({
        next: { slug: 'team', isChallenge: true },
      });
    });
  });
});
