import { jest } from '@jest/globals';
import type { DataSource, EntityManager } from 'typeorm';
import type { Clock } from '../common/clock/clock.js';
import type { ProgressUpdateDto } from '../progress-award/dto/progress-update.dto.js';
import type { ProgressAwardService } from '../progress-award/progress-award.service.js';
import type { User } from '../users/user.entity.js';
import type { ListeningSession } from './listening-session.entity.js';
import { ListeningService } from './listening.service.js';
import type { ListeningItemState } from './listening.types.js';

/**
 * Corte 5.1: cada respuesta acredita sus puntos al instante y completar solo
 * acredita el bono de sesión perfecta. La base se simula con un `manager`
 * que devuelve la sesión en memoria.
 */

const USER = { id: 'u1', timezone: 'America/Bogota' } as User;

const progressFor = (points: number): ProgressUpdateDto => ({
  pointsAwarded: points,
  dailyBonus: 0,
  totalPoints: 100 + points,
  gameLevel: 2,
  currentStreak: 1,
  streakExtended: false,
  newAchievements: [],
});

function chooseItem(id: string): ListeningItemState {
  return {
    id,
    type: 'choose',
    wordId: `w-${id}`,
    term: `term-${id}`,
    meaningEs: `sig-${id}`,
    audioText: `term-${id}`,
    options: [
      { id: `${id}-ok`, text: `term-${id}`, correct: true },
      { id: `${id}-ko`, text: 'otro', correct: false },
    ],
    answer: null,
  };
}

function dictationItem(id: string): ListeningItemState {
  return {
    ...chooseItem(id),
    type: 'dictation',
    audioText: 'we had to wait',
    options: [],
  };
}

function setup(items: ListeningItemState[]) {
  const session = {
    id: 's1',
    userId: USER.id,
    status: 'active',
    items,
    itemCount: items.length,
    correctCount: 0,
    dictationCorrect: 0,
    perfect: false,
    points: 0,
    finishedAt: null,
  } as unknown as ListeningSession;
  const manager = {
    findOne: jest.fn(() => Promise.resolve(session)),
    save: jest.fn((entity: unknown) => Promise.resolve(entity)),
  } as unknown as EntityManager;
  const dataSource = {
    transaction: (work: (m: EntityManager) => Promise<unknown>) =>
      work(manager),
  } as unknown as DataSource;
  const award = jest.fn(
    (_m: EntityManager, _u: User, points: number): Promise<ProgressUpdateDto> =>
      Promise.resolve(progressFor(points)),
  );
  const progress = { award } as unknown as ProgressAwardService;
  const clock: Clock = { now: () => new Date('2026-12-15T15:00:00Z') };
  const service = new ListeningService(dataSource, progress, clock, () => 0.5);
  return { service, session, award, manager };
}

describe('ListeningService (corte 5.1)', () => {
  it('un acierto acredita sus puntos al instante y devuelve progress', async () => {
    const { service, session, award, manager } = setup([chooseItem('a')]);
    const result = await service.answer(USER, 's1', {
      itemId: 'a',
      optionId: 'a-ok',
    });
    expect(award).toHaveBeenCalledTimes(1);
    expect(award).toHaveBeenCalledWith(manager, USER, 5);
    expect(result.pointsAwarded).toBe(5);
    expect(result.progress).toEqual(progressFor(5));
    expect(session.points).toBe(5);
  });

  it('un fallo llama a award con 0: cuenta como actividad', async () => {
    const { service, award, manager } = setup([chooseItem('a')]);
    const result = await service.answer(USER, 's1', {
      itemId: 'a',
      optionId: 'a-ko',
    });
    expect(award).toHaveBeenCalledWith(manager, USER, 0);
    expect(result.correct).toBe(false);
    expect(result.progress.pointsAwarded).toBe(0);
  });

  it('un dictado correcto acredita 8', async () => {
    const { service, award, manager } = setup([dictationItem('d')]);
    await service.answer(USER, 's1', { itemId: 'd', text: 'We had to wait.' });
    expect(award).toHaveBeenCalledWith(manager, USER, 8);
  });

  it('"No lo entendí" (texto vacío) queda como skipped: 0 puntos, sin contar como fallo', async () => {
    const { service, session, award, manager } = setup([
      dictationItem('d'),
      chooseItem('a'),
    ]);
    const result = await service.answer(USER, 's1', { itemId: 'd', text: '' });
    expect(award).toHaveBeenCalledWith(manager, USER, 0);
    expect(result).toMatchObject({
      correct: false,
      almost: false,
      skipped: true,
      pointsAwarded: 0,
      expected: 'we had to wait',
      text: '',
    });
    expect(result).not.toHaveProperty('feedbackEs');
    expect(session.items[0].answer).toMatchObject({ skipped: true });

    await service.answer(USER, 's1', { itemId: 'a', optionId: 'a-ok' });
    const done = await service.complete(USER, 's1');
    expect(done.summary).toMatchObject({
      correct: 1,
      total: 2,
      skipped: 1,
      wrong: 0,
      perfect: false,
    });
  });

  it('un choose nunca es skipped', async () => {
    const { service } = setup([chooseItem('a')]);
    const result = await service.answer(USER, 's1', {
      itemId: 'a',
      optionId: 'a-ko',
    });
    expect(result.skipped).toBe(false);
  });

  it('completar no vuelve a sumar los ítems: solo el bono de sesión perfecta', async () => {
    const { service, session, award, manager } = setup([chooseItem('a')]);
    await service.answer(USER, 's1', { itemId: 'a', optionId: 'a-ok' });
    award.mockClear();

    const result = await service.complete(USER, 's1');
    expect(award).toHaveBeenCalledTimes(1);
    expect(award).toHaveBeenCalledWith(manager, USER, 10, { activity: true });
    expect(result.progress.pointsAwarded).toBe(10);
    expect(result.summary).toMatchObject({
      points: 5,
      perfectBonus: 10,
      pointsAwarded: 15,
      perfect: true,
    });
    expect(result.stats).toEqual({ totalPoints: 110, gameLevel: 2 });
    expect(session.status).toBe('completed');
    expect(session.points).toBe(15);
  });

  it('completar sin sesión perfecta acredita 0', async () => {
    const { service, award, manager } = setup([
      chooseItem('a'),
      chooseItem('b'),
    ]);
    await service.answer(USER, 's1', { itemId: 'a', optionId: 'a-ok' });
    award.mockClear();

    const result = await service.complete(USER, 's1');
    expect(award).toHaveBeenCalledWith(manager, USER, 0, { activity: true });
    expect(result.summary.pointsAwarded).toBe(5);
  });

  it('completar sin haber respondido nada no cuenta como actividad', async () => {
    const { service, award, manager } = setup([chooseItem('a')]);
    await service.complete(USER, 's1');
    expect(award).toHaveBeenCalledWith(manager, USER, 0, { activity: false });
  });
});
