import type { WordLike } from './exercise.rules.js';
import {
  buildPlan,
  buildRetry,
  newWordsQuota,
  type PlanItem,
  selectNewWords,
} from './session-plan.js';

const identity = () => 0.999999;
const word = (
  id: string,
  cefrLevel = 'B1',
  partOfSpeech = 'noun',
): WordLike => ({ id, meaningEs: `m-${id}`, partOfSpeech, cefrLevel });
const ids = () => {
  let n = 0;
  return () => `ex-${++n}`;
};

describe('newWordsQuota', () => {
  const quota = (
    mode: 'daily' | 'extra',
    reviewCount: number,
    seenToday: number,
    newWordsPerDay = 10,
  ) => newWordsQuota({ mode, reviewCount, newWordsPerDay, seenToday });

  it('daily: lo que queda del cupo diario', () => {
    expect(quota('daily', 0, 0)).toBe(10);
    expect(quota('daily', 0, 4)).toBe(6);
    expect(quota('daily', 0, 10)).toBe(0);
    expect(quota('daily', 0, 12)).toBe(0);
  });

  it('extra: 10 nuevas aunque el cupo diario esté agotado', () => {
    expect(quota('extra', 0, 10)).toBe(10);
    expect(quota('extra', 0, 30)).toBe(10);
    expect(quota('extra', 0, 0, 0)).toBe(10);
  });

  it('en ambos modos el total no pasa de maxExercises (15)', () => {
    expect(quota('daily', 8, 0)).toBe(7);
    expect(quota('extra', 8, 10)).toBe(7);
    expect(quota('extra', 15, 10)).toBe(0);
    expect(quota('daily', 15, 0)).toBe(0);
  });
});

describe('selectNewWords', () => {
  const candidates = [
    word('c2', 'C2'),
    word('a2', 'A2'),
    word('b1', 'B1'),
    word('b2', 'B2'),
  ];

  it('prefiere el nivel del usuario, luego el inferior y luego el superior', () => {
    expect(
      selectNewWords(candidates, 'B1', 3, identity).map((w) => w.id),
    ).toEqual(['b1', 'a2', 'b2']);
  });

  it('con cupo 0 o negativo no elige ninguna', () => {
    expect(selectNewWords(candidates, 'B1', 0, identity)).toEqual([]);
    expect(selectNewWords(candidates, 'B1', -2, identity)).toEqual([]);
  });

  it('devuelve todas si hay menos que el cupo', () => {
    expect(selectNewWords(candidates, 'B1', 10, identity)).toHaveLength(4);
  });

  it('un usuario A1 empieza por A1 y, agotadas, sigue con A2 y luego B1', () => {
    const mixed = [
      word('b1', 'B1'),
      word('a2-1', 'A2'),
      word('a1-1', 'A1'),
      word('b2', 'B2'),
      word('a2-2', 'A2'),
      word('a1-2', 'A1'),
    ];
    const levels = (count: number) =>
      selectNewWords(mixed, 'A1', count, identity).map((w) => w.cefrLevel);

    expect(levels(2)).toEqual(['A1', 'A1']);
    expect(levels(4)).toEqual(['A1', 'A1', 'A2', 'A2']);
    expect(levels(5)).toEqual(['A1', 'A1', 'A2', 'A2', 'B1']);
  });

  it('las prioritarias (palabras propias) van primero, sin importar el nivel', () => {
    const own = new Set(['own-c2', 'own-a1']);
    const mixed = [
      word('b1', 'B1'),
      word('own-c2', 'C2'),
      word('a2', 'A2'),
      word('own-a1', 'A1'),
    ];
    const pick = (count: number) =>
      selectNewWords(mixed, 'B1', count, identity, (w) => own.has(w.id)).map(
        (w) => w.id,
      );

    expect(pick(2)).toEqual(['own-c2', 'own-a1']);
    expect(pick(4)).toEqual(['own-c2', 'own-a1', 'b1', 'a2']);
  });
});

describe('buildPlan', () => {
  const pool = ['a', 'b', 'c', 'd', 'e'].map((id) => word(id));

  it('un ejercicio por palabra, con el tipo según la caja', () => {
    const plan = buildPlan({
      reviews: [
        { word: pool[0], box: 3 },
        { word: pool[1], box: 2 },
      ],
      newWords: [pool[2]],
      pool,
      random: identity,
      newId: ids(),
    });

    expect(plan).toEqual([
      {
        exerciseId: 'ex-1',
        wordId: 'a',
        type: 'write',
        isNew: false,
        isRetry: false,
        answered: false,
      },
      expect.objectContaining({
        wordId: 'b',
        type: 'choice',
        isNew: false,
      }),
      expect.objectContaining({
        wordId: 'c',
        type: 'choice',
        isNew: true,
      }),
    ]);
    expect(plan[0]).not.toHaveProperty('options');
    const generated = plan.flatMap((item) => [
      item.exerciseId,
      ...(item.options ?? []).map((option) => option.optionId),
    ]);
    expect(new Set(generated).size).toBe(generated.length);
  });

  it('en choice da 4 opciones con id opaco: palabras distintas, incluida la objetivo', () => {
    const [item] = buildPlan({
      reviews: [],
      newWords: [pool[0]],
      pool,
      random: Math.random,
      newId: ids(),
    });

    const options = item.options!;
    expect(options).toHaveLength(4);
    expect(new Set(options.map((o) => o.wordId)).size).toBe(4);
    expect(options.map((o) => o.wordId)).toContain('a');
    // El id de la opción no es el de ninguna palabra y no se repite.
    expect(new Set(options.map((o) => o.optionId)).size).toBe(4);
    for (const option of options) {
      expect(pool.map((w) => w.id)).not.toContain(option.optionId);
      expect(option.optionId).toMatch(/^ex-/);
    }
  });

  it('mezcla las opciones: la correcta no queda siempre primera', () => {
    let state = 1;
    const seeded = () => {
      state = (state * 16807) % 2147483647;
      return state / 2147483647;
    };
    const positions = new Set<number>();
    for (let i = 0; i < 30; i++) {
      const [item] = buildPlan({
        reviews: [],
        newWords: [pool[0]],
        pool,
        random: seeded,
        newId: ids(),
      });
      positions.add(item.options!.findIndex((o) => o.wordId === 'a'));
    }
    expect(positions.size).toBeGreaterThan(1);
  });
});

describe('buildRetry', () => {
  const original: PlanItem = {
    exerciseId: 'ex-1',
    wordId: 'a',
    type: 'choice',
    isNew: true,
    isRetry: false,
    options: ['a', 'b', 'c', 'd'].map((wordId) => ({
      optionId: `op-${wordId}`,
      wordId,
    })),
    answered: true,
  };

  it('copia palabra, tipo y opciones, con id nuevo, sin responder y como reintento', () => {
    const retry = buildRetry(
      original,
      () => 0,
      () => 'ex-9',
    );

    expect(retry).toMatchObject({
      exerciseId: 'ex-9',
      wordId: 'a',
      type: 'choice',
      isNew: true,
      isRetry: true,
      answered: false,
    });
    expect(
      [...retry.options!].sort((x, y) => x.wordId.localeCompare(y.wordId)),
    ).toEqual(original.options);
  });

  it('en write no lleva opciones', () => {
    const { options: _o, ...write } = original;
    const retry = buildRetry(
      { ...write, type: 'write' },
      identity,
      () => 'ex-9',
    );
    expect(retry).not.toHaveProperty('options');
  });
});
