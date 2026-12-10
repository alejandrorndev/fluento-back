import {
  blankExample,
  exerciseTypeForBox,
  expectedWrittenAnswer,
  isWriteAnswerCorrect,
  normalizeAnswer,
  orderNewWordsByLevel,
  pickDistractors,
  shuffle,
  type WordLike,
  writeInstruction,
} from './exercise.rules.js';

/** Generador determinista (mulberry32) para las pruebas de azar. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function word(
  id: string,
  meaningEs: string,
  partOfSpeech = 'verb',
  cefrLevel = 'B1',
): WordLike {
  return { id, meaningEs, partOfSpeech, cefrLevel };
}

const ids = (words: WordLike[]) => words.map((w) => w.id);

describe('exerciseTypeForBox', () => {
  it('una palabra nueva es choice', () => {
    expect(exerciseTypeForBox(null)).toBe('choice');
  });

  it.each([
    [1, 'choice'],
    [2, 'choice'],
    [3, 'write'],
    [4, 'write'],
    [5, 'write'],
  ])('la caja %i es %s', (box, type) => {
    expect(exerciseTypeForBox(box)).toBe(type);
  });

  it.each([0, 6, 1.5])('lanza un error con la caja %p', (box) => {
    expect(() => exerciseTypeForBox(box)).toThrow(RangeError);
  });
});

describe('shuffle', () => {
  const items = [1, 2, 3, 4, 5, 6, 7, 8];

  it('no muta el arreglo original', () => {
    const copy = [...items];
    shuffle(items, seeded(1));
    expect(items).toEqual(copy);
  });

  it('devuelve una permutación', () => {
    const result = shuffle(items, seeded(2));
    expect(result).not.toBe(items);
    expect([...result].sort((a, b) => a - b)).toEqual(items);
  });

  it('es determinista con la misma semilla', () => {
    expect(shuffle(items, seeded(3))).toEqual(shuffle(items, seeded(3)));
  });

  it('con random siempre 0 aplica Fisher–Yates', () => {
    // i=3 ↔ 0, i=2 ↔ 0, i=1 ↔ 0
    expect(shuffle(['a', 'b', 'c', 'd'], () => 0)).toEqual([
      'b',
      'c',
      'd',
      'a',
    ]);
  });

  it('acepta arreglos vacíos y de un elemento', () => {
    expect(shuffle([], seeded(4))).toEqual([]);
    expect(shuffle(['x'], seeded(4))).toEqual(['x']);
  });
});

describe('pickDistractors', () => {
  const target = word('t', 'posponer', 'verb', 'B1');

  it('prefiere el mismo tipo y nivel', () => {
    const candidates = [
      word('n1', 'mesa', 'noun', 'B1'),
      word('v-a2', 'correr', 'verb', 'A2'),
      word('v1', 'cancelar', 'verb', 'B1'),
      word('v2', 'aplazar', 'verb', 'B1'),
      word('v3', 'retrasar', 'verb', 'B1'),
    ];
    const result = pickDistractors(target, candidates, 3, seeded(1));
    expect(ids(result).sort()).toEqual(['v1', 'v2', 'v3']);
  });

  it('completa con el mismo tipo de otro nivel y luego con cualquiera', () => {
    const candidates = [
      word('n1', 'mesa', 'noun', 'B1'),
      word('v-c1', 'socavar', 'verb', 'C1'),
      word('v1', 'cancelar', 'verb', 'B1'),
      word('n2', 'silla', 'noun', 'A1'),
    ];
    const result = pickDistractors(target, candidates, 3, seeded(5));
    expect(ids(result).slice(0, 2)).toEqual(['v1', 'v-c1']);
    expect(['n1', 'n2']).toContain(result[2].id);
  });

  it('no incluye al objetivo', () => {
    const candidates = [target, word('v1', 'cancelar'), word('v2', 'aplazar')];
    const result = pickDistractors(target, candidates, 3, seeded(1));
    expect(ids(result)).not.toContain('t');
    expect(result).toHaveLength(2);
  });

  it('no repite el significado del objetivo ni entre distractores', () => {
    const candidates = [
      word('same-as-target', 'posponer'),
      word('v1', 'cancelar'),
      word('v1-dup', 'cancelar'),
      word('n-dup', 'cancelar', 'noun'),
      word('n1', 'mesa', 'noun'),
    ];
    const result = pickDistractors(target, candidates, 3, seeded(9));
    const meanings = result.map((w) => w.meaningEs);
    expect(meanings).not.toContain('posponer');
    expect(new Set(meanings).size).toBe(meanings.length);
    expect([...meanings].sort()).toEqual(['cancelar', 'mesa']);
  });

  it('devuelve menos si no hay suficientes candidatos', () => {
    expect(
      pickDistractors(target, [word('v1', 'cancelar')], 3, seeded(1)),
    ).toHaveLength(1);
    expect(pickDistractors(target, [], 3, seeded(1))).toEqual([]);
  });

  it('respeta count', () => {
    const candidates = Array.from({ length: 10 }, (_, i) =>
      word(`v${i}`, `significado ${i}`),
    );
    expect(pickDistractors(target, candidates, 3, seeded(1))).toHaveLength(3);
  });

  it('es determinista con la misma semilla y varía con otra', () => {
    const candidates = Array.from({ length: 12 }, (_, i) =>
      word(`v${i}`, `significado ${i}`),
    );
    const a = ids(pickDistractors(target, candidates, 3, seeded(42)));
    const b = ids(pickDistractors(target, candidates, 3, seeded(42)));
    expect(a).toEqual(b);
    const others = [1, 2, 3, 4, 5].map((s) =>
      ids(pickDistractors(target, candidates, 3, seeded(s))).join(','),
    );
    expect(new Set([a.join(','), ...others]).size).toBeGreaterThan(1);
  });

  it('no muta los candidatos', () => {
    const candidates = [word('v1', 'cancelar'), word('v2', 'aplazar')];
    const copy = [...candidates];
    pickDistractors(target, candidates, 3, seeded(1));
    expect(candidates).toEqual(copy);
  });
});

describe('normalizeAnswer', () => {
  it('pasa a minúsculas', () => {
    expect(normalizeAnswer('PostPone')).toBe('postpone');
  });

  it('recorta los espacios del inicio y del final', () => {
    expect(normalizeAnswer('  postpone \t')).toBe('postpone');
  });

  it('colapsa los espacios repetidos', () => {
    expect(normalizeAnswer('Follow    UP')).toBe('follow up');
    expect(normalizeAnswer(' follow \t up ')).toBe('follow up');
  });
});

describe('expectedWrittenAnswer', () => {
  it('devuelve el texto del marcador', () => {
    expect(
      expectedWrittenAnswer({
        term: 'postpone',
        exampleEn: 'We {{postponed}} the meeting.',
      }),
    ).toBe('postponed');
    expect(
      expectedWrittenAnswer({
        term: 'follow up',
        exampleEn: 'Let me {{follow up}} on that.',
      }),
    ).toBe('follow up');
  });

  it('sin ejemplo o sin marcador devuelve term', () => {
    expect(expectedWrittenAnswer({ term: 'kettle', exampleEn: null })).toBe(
      'kettle',
    );
    expect(
      expectedWrittenAnswer({ term: 'kettle', exampleEn: 'No marker.' }),
    ).toBe('kettle');
  });
});

describe('writeInstruction', () => {
  it('pide escribir en inglés el significado', () => {
    expect(writeInstruction('tetera')).toBe('Escribe en inglés: tetera');
  });
});

describe('blankExample', () => {
  it('reemplaza el marcador por ____', () => {
    expect(blankExample('The {{deadline}} is on Friday.')).toBe(
      'The ____ is on Friday.',
    );
  });

  it('reemplaza también expresiones de varias palabras', () => {
    expect(blankExample('Let me {{follow up}} on that.')).toBe(
      'Let me ____ on that.',
    );
  });
});

describe('isWriteAnswerCorrect', () => {
  const word = {
    term: 'follow up',
    exampleEn: 'Let me {{follow up}} on that.',
  };

  it('acepta la respuesta exacta', () => {
    expect(isWriteAnswerCorrect('follow up', word)).toBe(true);
  });

  it('ignora mayúsculas y espacios', () => {
    expect(isWriteAnswerCorrect('  Follow   UP ', word)).toBe(true);
  });

  it('rechaza otra palabra o espacios dentro que separan distinto', () => {
    expect(isWriteAnswerCorrect('follow', word)).toBe(false);
    expect(isWriteAnswerCorrect('followup', word)).toBe(false);
  });

  it('sin ejemplo compara con term', () => {
    const own = { term: 'Kettle', exampleEn: null };
    expect(isWriteAnswerCorrect(' kettle ', own)).toBe(true);
    expect(isWriteAnswerCorrect('tetera', own)).toBe(false);
  });

  it('rechaza una respuesta vacía', () => {
    expect(isWriteAnswerCorrect('', word)).toBe(false);
  });
});

describe('orderNewWordsByLevel', () => {
  const words = [
    { id: 'c2', cefrLevel: 'C2' },
    { id: 'a1', cefrLevel: 'A1' },
    { id: 'b2', cefrLevel: 'B2' },
    { id: 'c1', cefrLevel: 'C1' },
    { id: 'a2', cefrLevel: 'A2' },
    { id: 'b1', cefrLevel: 'B1' },
  ];
  const order = (level: Parameters<typeof orderNewWordsByLevel>[1]) =>
    orderNewWordsByLevel(words, level).map((w) => w.id);

  it('B1: B1, A2, B2 y el resto en su orden', () => {
    expect(order('B1')).toEqual(['b1', 'a2', 'b2', 'c2', 'a1', 'c1']);
  });

  it('A1 (sin inferior): A1, A2 y el resto', () => {
    expect(order('A1')).toEqual(['a1', 'a2', 'c2', 'b2', 'c1', 'b1']);
  });

  it('A2: A2, A1, B1 y el resto', () => {
    expect(order('A2')).toEqual(['a2', 'a1', 'b1', 'c2', 'b2', 'c1']);
  });

  it('B2: B2, B1, C1 y el resto', () => {
    expect(order('B2')).toEqual(['b2', 'b1', 'c1', 'c2', 'a1', 'a2']);
  });

  it('C1: C1, B2, C2 y el resto', () => {
    expect(order('C1')).toEqual(['c1', 'b2', 'c2', 'a1', 'a2', 'b1']);
  });

  it('C2 (sin superior): C2, C1 y el resto', () => {
    expect(order('C2')).toEqual(['c2', 'c1', 'a1', 'b2', 'a2', 'b1']);
  });

  it('es estable dentro de cada grupo y no muta la entrada', () => {
    const input = [
      { id: 'x1', cefrLevel: 'A1' },
      { id: 'b1-1', cefrLevel: 'B1' },
      { id: 'b2-1', cefrLevel: 'B2' },
      { id: 'b1-2', cefrLevel: 'B1' },
      { id: 'x2', cefrLevel: 'C2' },
      { id: 'b2-2', cefrLevel: 'B2' },
      { id: 'b1-3', cefrLevel: 'B1' },
    ];
    const copy = [...input];
    expect(orderNewWordsByLevel(input, 'B1').map((w) => w.id)).toEqual([
      'b1-1',
      'b1-2',
      'b1-3',
      'b2-1',
      'b2-2',
      'x1',
      'x2',
    ]);
    expect(input).toEqual(copy);
  });

  it('devuelve vacío con una lista vacía', () => {
    expect(orderNewWordsByLevel([], 'B1')).toEqual([]);
  });
});
