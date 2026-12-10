import type { ReviewCounts } from '../review/review.service.js';
import { buildDashboardProgress } from './dashboard.rules.js';

const none: ReviewCounts = {
  started: 0,
  mastered: 0,
  due: 0,
  firstSeenToday: 0,
  nextReviewOn: null,
};

describe('buildDashboardProgress', () => {
  it('usuario nuevo: sin repasos, el cupo completo de nuevas y sin próximo repaso', () => {
    expect(
      buildDashboardProgress({
        counts: none,
        totalWords: 300,
        newWordsPerDay: 10,
        openSessionId: null,
      }),
    ).toEqual({
      today: {
        dueReviews: 0,
        newWordsAvailable: 10,
        unseenWords: 300,
        openSessionId: null,
        nextReviewOn: null,
      },
      vocabulary: { total: 300, started: 0, mastered: 0 },
    });
  });

  it('las nuevas disponibles son el menor entre el cupo restante y las nunca vistas', () => {
    const today = (counts: Partial<ReviewCounts>, totalWords = 300) =>
      buildDashboardProgress({
        counts: { ...none, ...counts },
        totalWords,
        newWordsPerDay: 10,
        openSessionId: null,
      }).today.newWordsAvailable;

    expect(today({ started: 4, firstSeenToday: 4 })).toBe(6);
    expect(today({ started: 12, firstSeenToday: 12 })).toBe(0);
    expect(today({ started: 296 }, 300)).toBe(4);
    expect(today({ started: 300 }, 300)).toBe(0);
  });

  it('las nunca vistas no dependen del cupo diario', () => {
    const { today } = buildDashboardProgress({
      counts: { ...none, started: 40, firstSeenToday: 25 },
      totalWords: 300,
      newWordsPerDay: 10,
      openSessionId: null,
    });
    expect(today).toMatchObject({ newWordsAvailable: 0, unseenWords: 260 });
  });

  it('con repasos pendientes no da la fecha del próximo', () => {
    const { today } = buildDashboardProgress({
      counts: { ...none, started: 5, due: 2, nextReviewOn: '2026-12-12' },
      totalWords: 300,
      newWordsPerDay: 10,
      openSessionId: 's-1',
    });
    expect(today).toEqual({
      dueReviews: 2,
      newWordsAvailable: 10,
      unseenWords: 295,
      openSessionId: 's-1',
      nextReviewOn: null,
    });
  });

  it('al día: la fecha del próximo repaso, con empezadas y dominadas', () => {
    const result = buildDashboardProgress({
      counts: {
        started: 7,
        mastered: 2,
        due: 0,
        firstSeenToday: 0,
        nextReviewOn: '2026-12-11',
      },
      totalWords: 7,
      newWordsPerDay: 10,
      openSessionId: null,
    });
    expect(result.today).toMatchObject({
      dueReviews: 0,
      newWordsAvailable: 0,
      unseenWords: 0,
      nextReviewOn: '2026-12-11',
    });
    expect(result.vocabulary).toEqual({ total: 7, started: 7, mastered: 2 });
  });
});
