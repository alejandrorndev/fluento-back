import type { ReviewCountsWithPaused } from '../review/review.service.js';
import {
  buildDashboardProgress,
  type DashboardInput,
} from './dashboard.rules.js';

const none: ReviewCountsWithPaused = {
  started: 0,
  mastered: 0,
  due: 0,
  firstSeenToday: 0,
  nextReviewOn: null,
  paused: 0,
};

const build = (
  counts: Partial<ReviewCountsWithPaused>,
  input: Partial<Omit<DashboardInput, 'counts'>> = {},
) =>
  buildDashboardProgress({
    counts: { ...none, ...counts },
    totalWords: 300,
    unseenAvailable: 300,
    newWordsPerDay: 10,
    openSessionId: null,
    ...input,
  });

describe('buildDashboardProgress', () => {
  it('usuario nuevo: sin repasos, el cupo completo de nuevas y sin próximo repaso', () => {
    expect(build({})).toEqual({
      today: {
        dueReviews: 0,
        newWordsAvailable: 10,
        unseenWords: 300,
        pausedWords: 0,
        levelExhausted: false,
        openSessionId: null,
        nextReviewOn: null,
      },
      vocabulary: { total: 300, started: 0, mastered: 0 },
    });
  });

  it('las nuevas disponibles son el menor entre el cupo restante y las disponibles sin ver', () => {
    const available = (
      counts: Partial<ReviewCountsWithPaused>,
      unseenAvailable = 300,
    ) => build(counts, { unseenAvailable }).today.newWordsAvailable;

    expect(available({ started: 4, firstSeenToday: 4 })).toBe(6);
    expect(available({ started: 12, firstSeenToday: 12 })).toBe(0);
    expect(available({ started: 296 }, 4)).toBe(4);
    expect(available({ started: 300 }, 0)).toBe(0);
  });

  it('unseenWords sale de las disponibles sin ver, no del total visible', () => {
    // 300 visibles, 40 empezadas, pero solo 120 disponibles para su nivel sin ver.
    const { today, vocabulary } = build(
      { started: 40, firstSeenToday: 25 },
      { unseenAvailable: 120 },
    );
    expect(today).toMatchObject({ newWordsAvailable: 0, unseenWords: 120 });
    expect(vocabulary.total).toBe(300);
  });

  it('las palabras en pausa se cuentan aparte', () => {
    const { today } = build({ started: 9, paused: 3 });
    expect(today.pausedWords).toBe(3);
  });

  it('nivel agotado: sin palabras disponibles por ver, aunque haya en pausa o repasos', () => {
    expect(
      build({ started: 50, due: 4 }, { unseenAvailable: 0 }).today,
    ).toMatchObject({
      unseenWords: 0,
      newWordsAvailable: 0,
      levelExhausted: true,
    });
    expect(build({}, { unseenAvailable: 1 }).today.levelExhausted).toBe(false);
  });

  it('con repasos pendientes no da la fecha del próximo', () => {
    const { today } = build(
      { started: 5, due: 2, nextReviewOn: '2026-12-12' },
      { unseenAvailable: 295, openSessionId: 's-1' },
    );
    expect(today).toEqual({
      dueReviews: 2,
      newWordsAvailable: 10,
      unseenWords: 295,
      pausedWords: 0,
      levelExhausted: false,
      openSessionId: 's-1',
      nextReviewOn: null,
    });
  });

  it('al día: la fecha del próximo repaso, con empezadas y dominadas', () => {
    const result = build(
      { started: 7, mastered: 2, nextReviewOn: '2026-12-11' },
      { totalWords: 7, unseenAvailable: 0 },
    );
    expect(result.today).toMatchObject({
      dueReviews: 0,
      newWordsAvailable: 0,
      unseenWords: 0,
      nextReviewOn: '2026-12-11',
    });
    expect(result.vocabulary).toEqual({ total: 7, started: 7, mastered: 2 });
  });
});
