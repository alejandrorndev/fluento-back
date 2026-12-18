import { gameConfig } from '../common/game.config.js';
import type { Random } from '../study/exercise.rules.js';
import {
  buildListeningItems,
  dictationAudioText,
  gradeDictation,
  isPerfect,
  itemTypes,
  normalizeListeningText,
  perfectBonus,
  pickTermDistractors,
  pointsForItem,
  selectListeningWords,
  tallyItems,
} from './listening.rules.js';
import type { ListeningItemState, ListeningWord } from './listening.types.js';

/** Con este azar, `shuffle` no cambia el orden. */
const IDENTITY: Random = () => 0.999999;

function ids(): () => string {
  let next = 0;
  return () => `id-${++next}`;
}

function word(
  id: string,
  overrides: Partial<ListeningWord> = {},
): ListeningWord {
  return {
    id,
    term: `term-${id}`,
    meaningEs: `significado-${id}`,
    exampleEn: null,
    cefrLevel: 'B1',
    topicId: 'topic-1',
    source: 'seed',
    ...overrides,
  };
}

/** `n` palabras B1 del seed: w1, w2, … */
const words = (n: number, overrides: Partial<ListeningWord> = {}) =>
  Array.from({ length: n }, (_, i) => word(`w${i + 1}`, overrides));

describe('gameConfig.listening', () => {
  it('tiene los valores de la spec', () => {
    expect(gameConfig.listening).toEqual({
      items: 10,
      chooseItems: 6,
      dictationItems: 4,
      pointsChoose: 5,
      pointsDictation: 8,
      perfectBonus: 10,
      dictationMaxWords: 8,
      typoCharsPerEdit: 6,
    });
  });
});

describe('normalizeListeningText', () => {
  it.each([
    ["I'm a QA engineer.", 'i am a qa engineer'],
    ['I’m late', 'i am late'],
    ["We can't go, it won't work", 'we can not go it will not work'],
    ['I cannot', 'i can not'],
    [
      "You're right, they've left, we'll see, I'd go",
      'you are right they have left we will see i would go',
    ],
    ["It's John's car", 'it is johns car'],
    ["Let's go! Don't stop.", 'let us go do not stop'],
    [
      'I have 3 meetings at 12, not 21',
      'i have three meetings at twelve not 21',
    ],
    ['  follow-up   call  ', 'follow up call'],
    ['Zero 0 and 20', 'zero zero and twenty'],
    ['¿Qué? ...', 'qué'],
    ['', ''],
  ])('%j → %j', (text, expected) => {
    expect(normalizeListeningText(text)).toBe(expected);
  });
});

describe('gradeDictation', () => {
  it('igual tras normalizar es correcto, sin almost', () => {
    expect(
      gradeDictation(
        'we had to postpone the meeting until friday',
        'We had to postpone the meeting until Friday.',
      ),
    ).toEqual({ correct: true, almost: false, skipped: false });
  });

  it('keyboard (8) acepta 1 error: keybord es almost', () => {
    expect(gradeDictation('keybord', 'keyboard')).toEqual({
      correct: true,
      almost: true,
      skipped: false,
    });
    expect(gradeDictation('kyebord', 'keyboard')).toEqual({
      correct: false,
      almost: false,
      skipped: false,
    });
  });

  it('cat (3) no acepta errores', () => {
    expect(gradeDictation('cut', 'cat')).toEqual({
      correct: false,
      almost: false,
      skipped: false,
    });
  });

  it('"I need a new laptop" (19) acepta 3 errores, no 4', () => {
    expect(gradeDictation('i ned a nw laptp', 'I need a new laptop')).toEqual({
      correct: true,
      almost: true,
      skipped: false,
    });
    expect(gradeDictation('i ned a nw lptp', 'I need a new laptop')).toEqual({
      correct: false,
      almost: false,
      skipped: false,
    });
  });

  it('el límite es floor(largo / 6): 11 caracteres aceptan 1, 12 aceptan 2', () => {
    // "abcdefghijk" (11) → 1 error.
    expect(gradeDictation('abcdefghijx', 'abcdefghijk').almost).toBe(true);
    expect(gradeDictation('abcdefghixx', 'abcdefghijk').correct).toBe(false);
    // "abcdefghijkl" (12) → 2 errores.
    expect(gradeDictation('abcdefghijxx', 'abcdefghijkl').almost).toBe(true);
  });

  it('vacío (o solo espacios) es skipped: "No lo entendí", ni acierto ni fallo', () => {
    for (const given of ['', '   ', '\t\n']) {
      expect(gradeDictation(given, 'cat')).toEqual({
        correct: false,
        almost: false,
        skipped: true,
      });
    }
  });

  it('solo puntuación es incorrecto (no saltado)', () => {
    expect(gradeDictation(' ?! ', 'a')).toEqual({
      correct: false,
      almost: false,
      skipped: false,
    });
  });

  it('lee la tolerancia de la configuración', () => {
    expect(
      gradeDictation('cut', 'cat', {
        ...gameConfig.listening,
        typoCharsPerEdit: 3,
      }).almost,
    ).toBe(true);
  });
});

describe('puntos', () => {
  it('5 por choose y 8 por dictation correctos; 0 si no', () => {
    expect(pointsForItem('choose', true)).toBe(5);
    expect(pointsForItem('dictation', true)).toBe(8);
    expect(pointsForItem('choose', false)).toBe(0);
    expect(pointsForItem('dictation', false)).toBe(0);
  });

  it('bono de 10 solo si es perfecta', () => {
    expect(isPerfect(10, 10)).toBe(true);
    expect(isPerfect(9, 10)).toBe(false);
    expect(isPerfect(0, 0)).toBe(false);
    expect(perfectBonus(true)).toBe(10);
    expect(perfectBonus(false)).toBe(0);
  });
});

describe('tallyItems', () => {
  const item = (
    type: 'choose' | 'dictation',
    answer: ListeningItemState['answer'],
  ) => ({ type, answer });

  it('cuenta por tipo; los no respondidos cuentan como incorrectos', () => {
    expect(
      tallyItems([
        item('choose', {
          optionId: 'o',
          text: null,
          correct: true,
          almost: false,
          points: 5,
        }),
        item('choose', {
          optionId: 'o',
          text: null,
          correct: false,
          almost: false,
          points: 0,
        }),
        item('dictation', {
          optionId: null,
          text: 'x',
          correct: true,
          almost: true,
          points: 8,
        }),
        item('dictation', null),
      ]),
    ).toEqual({
      correct: 2,
      total: 4,
      answered: 3,
      chooseCorrect: 1,
      chooseTotal: 2,
      dictationCorrect: 1,
      dictationTotal: 2,
      almostCount: 1,
      skipped: 0,
      wrong: 2,
      points: 13,
    });
  });

  it('un dictado saltado no es acierto ni fallo, ni deja la sesión perfecta', () => {
    const tally = tallyItems([
      item('choose', {
        optionId: 'o',
        text: null,
        correct: true,
        almost: false,
        points: 5,
      }),
      item('dictation', {
        optionId: null,
        text: '',
        correct: false,
        almost: false,
        skipped: true,
        points: 0,
      }),
      item('dictation', {
        optionId: null,
        text: 'nope',
        correct: false,
        almost: false,
        skipped: false,
        points: 0,
      }),
    ]);
    expect(tally).toMatchObject({
      correct: 1,
      total: 3,
      answered: 3,
      dictationCorrect: 0,
      skipped: 1,
      wrong: 1,
      points: 5,
    });
    expect(isPerfect(tally.correct, tally.total)).toBe(false);
  });

  it('el máximo de una sesión es 6 × 5 + 4 × 8 + 10 = 72', () => {
    const answer = (points: number) => ({
      optionId: null,
      text: null,
      correct: true,
      almost: false,
      points,
    });
    const tally = tallyItems([
      ...Array.from({ length: 6 }, () => item('choose', answer(5))),
      ...Array.from({ length: 4 }, () => item('dictation', answer(8))),
    ]);
    const perfect = isPerfect(tally.correct, tally.total);
    expect(tally.points + perfectBonus(perfect)).toBe(72);
  });
});

describe('dictationAudioText', () => {
  it('el ejemplo sin marcadores si tiene 8 palabras o menos', () => {
    expect(
      dictationAudioText({
        term: 'postpone',
        exampleEn: 'We had to {{postpone}} the meeting until Friday.',
      }),
    ).toBe('We had to postpone the meeting until Friday.');
  });

  it('el término si el ejemplo tiene más de 8 palabras o no hay ejemplo', () => {
    expect(
      dictationAudioText({
        term: 'agenda',
        exampleEn:
          'Please send me the {{agenda}} before the call this afternoon.',
      }),
    ).toBe('agenda');
    expect(dictationAudioText({ term: 'agenda', exampleEn: null })).toBe(
      'agenda',
    );
  });
});

describe('selectListeningWords', () => {
  const all = words(14);

  it('primero las de repaso, luego las demás estudiadas, luego las del nivel', () => {
    const picked = selectListeningWords({
      started: [
        { wordId: 'w5', due: false },
        { wordId: 'w9', due: true },
        { wordId: 'w2', due: false },
        { wordId: 'w7', due: true },
      ],
      words: all,
      userLevel: 'B1',
      count: 10,
      random: IDENTITY,
    });
    expect(picked!.map((w) => w.id)).toEqual([
      'w9',
      'w7',
      'w5',
      'w2',
      'w1',
      'w3',
      'w4',
      'w6',
      'w8',
      'w10',
    ]);
  });

  it('el relleno es solo del seed del nivel del usuario; las estudiadas valen de cualquier nivel', () => {
    const mixed = [
      ...words(8),
      word('a2', { cefrLevel: 'A2' }),
      word('own', { source: 'user' }),
      word('studied-c1', { cefrLevel: 'C1' }),
      word('b1-extra'),
    ];
    const picked = selectListeningWords({
      started: [{ wordId: 'studied-c1', due: false }],
      words: mixed,
      userLevel: 'B1',
      count: 10,
      random: IDENTITY,
    });
    expect(picked!.map((w) => w.id)).toEqual([
      'studied-c1',
      'w1',
      'w2',
      'w3',
      'w4',
      'w5',
      'w6',
      'w7',
      'w8',
      'b1-extra',
    ]);
  });

  it('no repite términos normalizados', () => {
    const picked = selectListeningWords({
      started: [],
      words: [...words(10), word('dup', { term: 'TERM-W1' })],
      userLevel: 'B1',
      count: 10,
      random: IDENTITY,
    });
    expect(picked!.map((w) => w.id)).not.toContain('dup');
  });

  it('null si no llegan a 10 palabras', () => {
    expect(
      selectListeningWords({
        started: [],
        words: [...words(9), word('a1', { cefrLevel: 'A1' })],
        userLevel: 'B1',
        count: 10,
        random: IDENTITY,
      }),
    ).toBeNull();
  });
});

describe('pickTermDistractors', () => {
  it('del mismo nivel y tema primero, luego del nivel, luego cualquiera', () => {
    const target = word('t');
    const pool = [
      target,
      word('other-level', { cefrLevel: 'A1' }),
      word('same-level', { topicId: 'topic-2' }),
      word('same-topic'),
    ];
    expect(
      pickTermDistractors(target, pool, 3, IDENTITY).map((w) => w.id),
    ).toEqual(['same-topic', 'same-level', 'other-level']);
  });

  it('con texto normalizado distinto del correcto y entre sí', () => {
    const target = word('t', { term: 'Follow-up' });
    const pool = [
      word('a', { term: 'follow up' }),
      word('b', { term: 'agenda' }),
      word('c', { term: 'Agenda.' }),
      word('d', { term: 'late' }),
    ];
    expect(
      pickTermDistractors(target, pool, 3, IDENTITY).map((w) => w.id),
    ).toEqual(['b', 'd']);
  });
});

describe('itemTypes', () => {
  it('6 choose y 4 dictation, barajados con el azar dado', () => {
    const types = itemTypes(() => 0);
    expect(types.filter((t) => t === 'choose')).toHaveLength(6);
    expect(types.filter((t) => t === 'dictation')).toHaveLength(4);
    expect(itemTypes(IDENTITY)).toEqual([
      ...Array<string>(6).fill('choose'),
      ...Array<string>(4).fill('dictation'),
    ]);
  });
});

describe('buildListeningItems', () => {
  it('10 ítems con ids opacos; choose con 4 opciones y una correcta', () => {
    const all = words(12, {
      exampleEn: 'I like {{it}}.',
    });
    const items = buildListeningItems({
      started: [],
      words: all,
      userLevel: 'B1',
      random: IDENTITY,
      newId: ids(),
    })!;
    expect(items).toHaveLength(10);
    const chooses = items.filter((i) => i.type === 'choose');
    const dictations = items.filter((i) => i.type === 'dictation');
    expect(chooses).toHaveLength(6);
    expect(dictations).toHaveLength(4);
    for (const item of chooses) {
      expect(item.audioText).toBe(item.term);
      expect(item.options).toHaveLength(4);
      expect(item.options.filter((o) => o.correct)).toEqual([
        expect.objectContaining({ text: item.term }),
      ]);
      expect(new Set(item.options.map((o) => o.text)).size).toBe(4);
    }
    for (const item of dictations) {
      expect(item.audioText).toBe('I like it.');
      expect(item.options).toEqual([]);
    }
    const allIds = items.flatMap((i) => [i.id, ...i.options.map((o) => o.id)]);
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(items.every((i) => i.answer === null)).toBe(true);
  });

  it('null sin 10 palabras', () => {
    expect(
      buildListeningItems({
        started: [],
        words: words(9),
        userLevel: 'B1',
        random: IDENTITY,
        newId: ids(),
      }),
    ).toBeNull();
  });
});
