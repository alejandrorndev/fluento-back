import type { Word } from '../content/word.entity.js';
import type { Attempt } from './attempt.entity.js';
import type { PlanItem } from './session-plan.js';
import type { StudySession } from './study-session.entity.js';
import {
  buildSummary,
  completionOutcome,
  planWordIds,
  retriesExhausted,
  toExerciseDto,
  toStudySessionDto,
} from './study-session.view.js';

const makeWord = (id: string, term: string, meaningEs: string): Word =>
  ({
    id,
    term,
    meaningEs,
    exampleEn: `I {{${term}}} it.`,
    exampleEs: `Lo ${meaningEs}.`,
    partOfSpeech: 'verb',
    cefrLevel: 'B1',
  }) as Word;

const words = new Map(
  [
    makeWord('w1', 'postpone', 'posponer'),
    makeWord('w2', 'book', 'reservar'),
    makeWord('w3', 'cancel', 'cancelar'),
    makeWord('w4', 'delay', 'retrasar'),
  ].map((w) => [w.id, w]),
);

const choice: PlanItem = {
  exerciseId: 'e1',
  wordId: 'w1',
  type: 'choice',
  isNew: true,
  isRetry: false,
  options: ['w3', 'w1', 'w4', 'w2'].map((wordId) => ({
    optionId: `op-${wordId}`,
    wordId,
  })),
  answered: false,
};
const write: PlanItem = {
  exerciseId: 'e2',
  wordId: 'w2',
  type: 'write',
  isNew: false,
  isRetry: false,
  answered: false,
};

const attempt = (patch: Partial<Attempt>): Attempt =>
  ({
    exerciseId: 'e1',
    answerGiven: 'op-w1',
    isCorrect: true,
    isRetry: false,
    points: 30,
    streakBonus: 20,
    previousBox: null,
    newBox: 2,
    nextReviewOn: '2026-12-12',
    ...patch,
  }) as Attempt;

describe('toExerciseDto', () => {
  it('choice: término, frase sin llaves, opciones en orden con su id opaco y presentación si es nueva', () => {
    expect(toExerciseDto(choice, words)).toEqual({
      exerciseId: 'e1',
      type: 'choice',
      isNew: true,
      isRetry: false,
      answered: false,
      word: {
        id: 'w1',
        term: 'postpone',
        partOfSpeech: 'verb',
        cefrLevel: 'B1',
      },
      prompt: { exampleEn: 'I postpone it.' },
      options: [
        { id: 'op-w3', text: 'cancelar' },
        { id: 'op-w1', text: 'posponer' },
        { id: 'op-w4', text: 'retrasar' },
        { id: 'op-w2', text: 'reservar' },
      ],
      presentation: {
        meaningEs: 'posponer',
        exampleEn: 'I postpone it.',
        exampleEs: 'Lo posponer.',
      },
      result: null,
    });
  });

  it('write: sin término, con hueco y pista, sin opciones', () => {
    expect(toExerciseDto(write, words)).toEqual({
      exerciseId: 'e2',
      type: 'write',
      isNew: false,
      isRetry: false,
      answered: false,
      word: { id: 'w2', partOfSpeech: 'verb', cefrLevel: 'B1' },
      prompt: {
        exampleEnWithBlank: 'I ____ it.',
        meaningEs: 'reservar',
        instruction: null,
      },
      options: null,
      presentation: null,
      result: null,
    });
  });

  it('un reintento de palabra nueva no lleva presentación', () => {
    expect(
      toExerciseDto({ ...choice, isRetry: true }, words).presentation,
    ).toBeNull();
  });

  it('con intento incluye el resultado con el desglose de puntos', () => {
    const dto = toExerciseDto(
      { ...choice, answered: true },
      words,
      attempt({}),
    );
    expect(dto.result).toEqual({
      exerciseId: 'e1',
      isCorrect: true,
      answerGiven: 'op-w1',
      correctAnswer: 'posponer',
      word: {
        id: 'w1',
        term: 'postpone',
        meaningEs: 'posponer',
        exampleEn: 'I postpone it.',
        exampleEs: 'Lo posponer.',
      },
      points: { base: 10, streakBonus: 20, total: 30 },
      review: { previousBox: null, newBox: 2, nextReviewOn: '2026-12-12' },
    });
  });

  it('en write la respuesta correcta es el texto del marcador; en reintento review es null', () => {
    const dto = toExerciseDto(
      { ...write, isRetry: true, answered: true },
      words,
      attempt({
        exerciseId: 'e2',
        points: 0,
        streakBonus: 0,
        newBox: null,
        nextReviewOn: null,
      }),
    );
    expect(dto.result).toMatchObject({
      correctAnswer: 'book',
      points: { base: 0, streakBonus: 0, total: 0 },
      review: null,
    });
  });

  it('una palabra borrada se muestra como "(palabra borrada)", sin ejemplo', () => {
    const dto = toExerciseDto(
      { ...write, wordId: 'zz', answered: true },
      words,
      attempt({ exerciseId: 'e2', isCorrect: false, answerGiven: 'x' }),
    );
    expect(dto.prompt).toEqual({
      exampleEnWithBlank: null,
      meaningEs: '(palabra borrada)',
      instruction: 'Escribe en inglés: (palabra borrada)',
    });
    expect(dto.result?.word).toEqual({
      id: 'zz',
      term: '(palabra borrada)',
      meaningEs: '(palabra borrada)',
      exampleEn: null,
      exampleEs: null,
    });
  });

  describe('palabra propia sin ejemplo', () => {
    const own = new Map([
      ...words,
      [
        'w9',
        {
          ...makeWord('w9', 'kettle', 'tetera'),
          exampleEn: null,
          exampleEs: null,
        },
      ],
    ]);

    it('write: sin frase, con la consigna "Escribe en inglés"', () => {
      expect(toExerciseDto({ ...write, wordId: 'w9' }, own).prompt).toEqual({
        exampleEnWithBlank: null,
        meaningEs: 'tetera',
        instruction: 'Escribe en inglés: tetera',
      });
    });

    it('choice: prompt.exampleEn y la presentación sin ejemplo', () => {
      const dto = toExerciseDto({ ...choice, wordId: 'w9' }, own);
      expect(dto.prompt).toEqual({ exampleEn: null });
      expect(dto.presentation).toEqual({
        meaningEs: 'tetera',
        exampleEn: null,
        exampleEs: null,
      });
    });

    it('el resultado de un write espera term', () => {
      const dto = toExerciseDto(
        { ...write, wordId: 'w9', answered: true },
        own,
        attempt({ exerciseId: 'e2', isCorrect: true, answerGiven: 'kettle' }),
      );
      expect(dto.result).toMatchObject({
        correctAnswer: 'kettle',
        word: { term: 'kettle', exampleEn: null, exampleEs: null },
      });
    });
  });
});

describe('resumen y sesión', () => {
  const retry: PlanItem = {
    ...write,
    exerciseId: 'e3',
    isRetry: true,
    answered: true,
  };
  const session = {
    id: 's1',
    status: 'completed',
    topicId: null,
    plan: [{ ...choice, answered: true }, { ...write, answered: true }, retry],
    startedAt: new Date('2026-12-10T15:00:00Z'),
    completedAt: new Date('2026-12-10T15:10:00Z'),
    pointsEarned: 10,
    correctCount: 1,
    wrongCount: 1,
    consecutiveCorrect: 0,
  } as unknown as StudySession;
  const attempts = [
    attempt({ points: 10, streakBonus: 0 }),
    attempt({ exerciseId: 'e2', isCorrect: false, points: 0, streakBonus: 0 }),
    attempt({
      exerciseId: 'e3',
      isCorrect: true,
      isRetry: true,
      points: 0,
      streakBonus: 0,
    }),
  ];

  const outcome = {
    dailyBonus: 30,
    levelBefore: 1,
    levelAfter: 2,
    streakBefore: 0,
    streakAfter: 1,
    isNewStreakRecord: true,
    totalPoints: 110,
  };

  it('cuenta nuevas sin reintentos, lista las falladas en su primer intento y agrega el cambio de estadísticas', () => {
    expect(buildSummary(session, attempts, words, outcome)).toEqual({
      pointsEarned: 10,
      dailyBonus: 30,
      correctCount: 1,
      wrongCount: 1,
      newWords: 1,
      levelBefore: 1,
      levelAfter: 2,
      streakBefore: 0,
      streakAfter: 1,
      isNewStreakRecord: true,
      totalPoints: 110,
      missedWords: [{ term: 'book', meaningEs: 'reservar' }],
    });
  });

  it('la sesión completada incluye progreso, fechas y resumen', () => {
    const summary = buildSummary(session, attempts, words, outcome);
    const dto = toStudySessionDto(session, attempts, words, summary);
    expect(dto).toMatchObject({
      id: 's1',
      status: 'completed',
      startedAt: '2026-12-10T15:00:00.000Z',
      completedAt: '2026-12-10T15:10:00.000Z',
      progress: {
        answered: 3,
        total: 3,
        consecutiveCorrect: 0,
        pointsEarned: 10,
      },
      summary,
    });
    expect(dto.exercises.map((e) => e.exerciseId)).toEqual(['e1', 'e2', 'e3']);
  });

  it('una sesión abierta no trae resumen', () => {
    const open = {
      ...session,
      status: 'open',
      completedAt: null,
    } as StudySession;
    expect(toStudySessionDto(open, attempts, words, null)).toMatchObject({
      completedAt: null,
      summary: null,
    });
  });

  it('planWordIds junta objetivos y opciones sin repetir', () => {
    expect(planWordIds(session.plan).sort()).toEqual(['w1', 'w2', 'w3', 'w4']);
  });

  it('retriesExhausted: un reintento por palabra', () => {
    expect(retriesExhausted(session.plan, 'w2')).toBe(true);
    expect(retriesExhausted(session.plan, 'w1')).toBe(false);
  });
});

describe('completionOutcome (corte 5.1)', () => {
  it('sin bono ni movimiento de racha; nivel antes sin los puntos de la sesión', () => {
    expect(
      completionOutcome(
        { totalPoints: 420, gameLevel: 3, currentStreak: 4 },
        50,
      ),
    ).toEqual({
      dailyBonus: 0,
      levelBefore: 2,
      levelAfter: 3,
      streakBefore: 4,
      streakAfter: 4,
      isNewStreakRecord: false,
      totalPoints: 420,
    });
  });

  it('nunca baja del nivel 1', () => {
    expect(
      completionOutcome({ totalPoints: 10, gameLevel: 1, currentStreak: 1 }, 40)
        .levelBefore,
    ).toBe(1);
  });
});
