import { join } from 'node:path';
import { loadContentFiles } from '../content/seed/content-files.js';
import {
  PLACEMENT_BLOCKS,
  PLACEMENT_FORMS,
  PLACEMENT_LEVELS,
  type PlacementBlock,
  type PlacementLevel,
  type PlacementSkill,
} from './placement.enums.js';
import {
  type PlacementBankItem,
  type PlacementScoredResponse,
  type PlacementScoringConfig,
  PlacementBankIncompleteError,
  buildStage,
  canStartAt,
  defaultScoringConfig,
  isExpired,
  pickForm,
  routeFor,
  scorePlacement,
  suggestion,
} from './placement.rules.js';
import { validatePlacementContent } from './seed/placement-validation.js';
import type { SeedPlacementItem } from './placement.types.js';

const PLACEMENT_DIR = join(
  import.meta.dirname,
  '..',
  '..',
  'content',
  'placement',
);

/** Azar determinista (LCG) para barajar de forma reproducible. */
function seededRandom(seed = 42): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function idFactory(): () => string {
  let n = 0;
  return () => `opt-${++n}`;
}

function item(
  overrides: Partial<PlacementBankItem> & Pick<SeedPlacementItem, 'id'>,
): PlacementBankItem {
  return {
    level: 'A1',
    skill: 'grammar',
    stage: 1,
    block: null,
    form: 'A',
    prompt: 'She ___ to work every day.',
    passage: null,
    audioText: null,
    options: ['goes', 'go', 'going', 'is go'],
    answer: 'goes',
    profileRef: 'EGP A1',
    substituteFor: null,
    ...overrides,
  };
}

describe('pickForm', () => {
  it('sin intentos previos empieza por la forma A', () => {
    expect(pickForm(null)).toBe('A');
  });

  it('alterna respecto al último intento iniciado', () => {
    expect(pickForm('A')).toBe('B');
    expect(pickForm('B')).toBe('A');
  });
});

describe('buildStage', () => {
  let bank: SeedPlacementItem[];

  beforeAll(async () => {
    bank = validatePlacementContent(await loadContentFiles(PLACEMENT_DIR));
  });

  it.each(PLACEMENT_FORMS)(
    'etapa 1, forma %s: 12 ítems de esa forma, 3 por nivel, en orden ascendente',
    (form) => {
      const built = buildStage(
        bank,
        { stage: 1, form, block: null, listeningIncluded: true },
        seededRandom(),
        idFactory(),
      );
      expect(built.items).toHaveLength(12);
      const levels = built.items.map((i) => built.key[i.id].level);
      expect(levels).toEqual([
        ...Array<PlacementLevel>(3).fill('A1'),
        ...Array<PlacementLevel>(3).fill('A2'),
        ...Array<PlacementLevel>(3).fill('B1'),
        ...Array<PlacementLevel>(3).fill('B2'),
      ]);
      for (const i of built.items) {
        const source = bank.find((b) => b.id === i.id)!;
        expect(source).toMatchObject({ stage: 1, form, block: null });
      }
    },
  );

  it.each(
    PLACEMENT_BLOCKS.flatMap((block) =>
      PLACEMENT_FORMS.map((form) => [block, form] as const),
    ),
  )(
    'etapa 2, bloque %s, forma %s: 12 ítems de sus dos niveles',
    (block, form) => {
      const built = buildStage(
        bank,
        { stage: 2, form, block, listeningIncluded: true },
        seededRandom(),
        idFactory(),
      );
      expect(built.items).toHaveLength(12);
      const levels = built.items.map((i) => built.key[i.id].level);
      const [low, high] =
        block === 'low'
          ? ['A1', 'A2']
          : block === 'medium'
            ? ['A2', 'B1']
            : ['B1', 'B2'];
      expect(levels).toEqual([
        ...Array<string>(6).fill(low),
        ...Array<string>(6).fill(high),
      ]);
      for (const i of built.items) {
        expect(bank.find((b) => b.id === i.id)).toMatchObject({
          stage: 2,
          form,
          block,
        });
      }
    },
  );

  it('el ítem para el cliente no lleva answer, ni correct, ni nivel', () => {
    const built = buildStage(
      bank,
      { stage: 1, form: 'A', block: null, listeningIncluded: true },
      seededRandom(),
      idFactory(),
    );
    for (const i of built.items) {
      expect(Object.keys(i).sort()).toEqual(
        ['audioText', 'id', 'options', 'passage', 'prompt', 'skill'].sort(),
      );
      for (const o of i.options) {
        expect(Object.keys(o).sort()).toEqual(['optionId', 'text']);
      }
      expect(JSON.stringify(i)).not.toMatch(/"(answer|correct|level)":/);
    }
  });

  it('la clave del servidor tiene exactamente una opción correcta: la respuesta', () => {
    const built = buildStage(
      bank,
      { stage: 2, form: 'B', block: 'medium', listeningIncluded: true },
      seededRandom(),
      idFactory(),
    );
    for (const i of built.items) {
      const source = bank.find((b) => b.id === i.id)!;
      const key = built.key[i.id];
      expect(key).toMatchObject({
        itemId: i.id,
        level: source.level,
        skill: source.skill,
        stage: 2,
      });
      const correct = Object.values(key.options).filter((o) => o.correct);
      expect(correct).toEqual([{ text: source.answer, correct: true }]);
      expect(Object.keys(key.options)).toEqual(
        i.options.map((o) => o.optionId),
      );
      expect(i.options.map((o) => key.options[o.optionId].text)).toEqual(
        i.options.map((o) => o.text),
      );
    }
  });

  it('optionId opacos y únicos, generados con newId', () => {
    const built = buildStage(
      bank,
      { stage: 1, form: 'A', block: null, listeningIncluded: true },
      seededRandom(),
      idFactory(),
    );
    const ids = built.items.flatMap((i) => i.options.map((o) => o.optionId));
    expect(ids).toHaveLength(48);
    expect(new Set(ids).size).toBe(48);
    expect(ids[0]).toBe('opt-1');
  });

  it('baraja las opciones con el azar inyectado (determinista)', () => {
    const opts = {
      stage: 1,
      form: 'A',
      block: null,
      listeningIncluded: true,
    } as const;
    const a = buildStage(bank, opts, seededRandom(1), idFactory());
    const b = buildStage(bank, opts, seededRandom(1), idFactory());
    expect(a).toEqual(b);

    const texts = (r: typeof a) =>
      r.items.map((i) => i.options.map((o) => o.text));
    const c = buildStage(bank, opts, seededRandom(7), idFactory());
    expect(texts(c)).not.toEqual(texts(a));
    // Siempre son las mismas opciones del ítem, solo en otro orden.
    for (const i of c.items) {
      const source = bank.find((s) => s.id === i.id)!;
      expect(i.options.map((o) => o.text).sort()).toEqual(
        [...source.options].sort(),
      );
    }
  });

  it('con random() = 0 rota las opciones; con casi 1 las deja igual', () => {
    const bankOne = [item({ id: 's1a-01' })];
    const opts = {
      stage: 1,
      form: 'A',
      block: null,
      listeningIncluded: true,
    } as const;
    const zero = buildStage(bankOne, opts, () => 0, idFactory());
    expect(zero.items[0].options.map((o) => o.text)).toEqual([
      'go',
      'going',
      'is go',
      'goes',
    ]);
    const one = buildStage(bankOne, opts, () => 0.999999, idFactory());
    expect(one.items[0].options.map((o) => o.text)).toEqual([
      'goes',
      'go',
      'going',
      'is go',
    ]);
  });

  it.each([
    [1, null],
    [2, 'low'],
    [2, 'high'],
  ] as const)(
    'sin escucha (etapa %s, bloque %s) cambia cada listening por su sustituto, en el mismo puesto',
    (stage, block) => {
      for (const form of PLACEMENT_FORMS) {
        const opts = { stage, form, block } as const;
        const withAudio = buildStage(
          bank,
          { ...opts, listeningIncluded: true },
          seededRandom(),
          idFactory(),
        );
        const without = buildStage(
          bank,
          { ...opts, listeningIncluded: false },
          seededRandom(),
          idFactory(),
        );
        expect(without.items).toHaveLength(withAudio.items.length);
        expect(without.items.some((i) => i.skill === 'listening')).toBe(false);
        withAudio.items.forEach((original, index) => {
          const replaced = without.items[index];
          if (original.skill === 'listening') {
            expect(replaced.id).toBe(`sub-${original.id}`);
            expect(replaced.skill).toBe('reading');
            expect(without.key[replaced.id].level).toBe(
              withAudio.key[original.id].level,
            );
          } else {
            expect(replaced.id).toBe(original.id);
          }
        });
      }
    },
  );

  it('con escucha no incluye sustitutos', () => {
    const built = buildStage(
      bank,
      { stage: 1, form: 'B', block: null, listeningIncluded: true },
      seededRandom(),
      idFactory(),
    );
    expect(built.items.some((i) => i.id.startsWith('sub-'))).toBe(false);
    expect(built.items.some((i) => i.skill === 'listening')).toBe(true);
  });

  it('ignora los ítems retirados (active = false) y ordena por nivel y id', () => {
    const items = [
      item({ id: 's1a-03', level: 'B1' }),
      item({ id: 's1a-02', level: 'A1', active: false }),
      item({ id: 's1a-04', level: 'A2' }),
      item({ id: 's1a-01', level: 'A2' }),
      item({ id: 's1b-01', form: 'B' }),
      item({ id: 's2la-01', stage: 2, block: 'low' }),
    ];
    const built = buildStage(
      items,
      { stage: 1, form: 'A', block: null, listeningIncluded: true },
      seededRandom(),
      idFactory(),
    );
    expect(built.items.map((i) => i.id)).toEqual([
      's1a-01',
      's1a-04',
      's1a-03',
    ]);
  });

  it('falla si un listening no tiene sustituto activo', () => {
    const items = [
      item({ id: 's1a-01', skill: 'listening', audioText: 'Hello there.' }),
      item({
        id: 'sub-s1a-01',
        skill: 'reading',
        passage: 'Hi.',
        substituteFor: 's1a-01',
        active: false,
      }),
    ];
    expect(() =>
      buildStage(
        items,
        { stage: 1, form: 'A', block: null, listeningIncluded: false },
        seededRandom(),
        idFactory(),
      ),
    ).toThrow(
      new PlacementBankIncompleteError('falta el sustituto activo de s1a-01'),
    );
  });

  it('falla si la etapa 2 no trae bloque o no hay ítems', () => {
    expect(() =>
      buildStage(
        bank,
        { stage: 2, form: 'A', block: null, listeningIncluded: true },
        seededRandom(),
        idFactory(),
      ),
    ).toThrow('la etapa 2 necesita un bloque');
    expect(() =>
      buildStage(
        [],
        { stage: 1, form: 'A', block: null, listeningIncluded: true },
        seededRandom(),
        idFactory(),
      ),
    ).toThrow(PlacementBankIncompleteError);
  });
});

describe('routeFor', () => {
  it.each([
    [0, 'low'],
    [4, 'low'],
    [5, 'medium'],
    [8, 'medium'],
    [9, 'high'],
    [12, 'high'],
  ] as const)('%i aciertos → bloque %s', (correct, block) => {
    expect(routeFor(correct)).toBe(block);
  });

  it.each([-1, 13])('fuera de rango (%i) lanza', (correct) => {
    expect(() => routeFor(correct)).toThrow(RangeError);
  });
});

/** `correct` aciertos de `asked` en un nivel; los fallos, como "No lo sé" o no. */
function level(
  lvl: PlacementLevel,
  correct: number,
  asked: number,
  skill: PlacementSkill = 'grammar',
  miss: false | null = false,
): PlacementScoredResponse[] {
  return Array.from({ length: asked }, (_, i) => ({
    level: lvl,
    skill,
    correct: i < correct ? true : miss,
  }));
}

/** Respuestas por nivel: [aciertos, preguntados]. */
function responses(
  counts: Partial<Record<PlacementLevel, [number, number]>>,
): PlacementScoredResponse[] {
  return PLACEMENT_LEVELS.flatMap((l) =>
    counts[l] ? level(l, counts[l][0], counts[l][1]) : [],
  );
}

function score(
  route: PlacementBlock,
  counts: Partial<Record<PlacementLevel, [number, number]>>,
) {
  return scorePlacement(responses(counts), route);
}

describe('scorePlacement', () => {
  describe('umbral de aprobado (65 %)', () => {
    it('6/9 aprueba y 5/9 no', () => {
      expect(
        score('low', { A1: [9, 9], A2: [6, 9], B1: [0, 3], B2: [0, 3] }).level,
      ).toBe('A2');
      expect(
        score('low', { A1: [9, 9], A2: [5, 9], B1: [0, 3], B2: [0, 3] }).level,
      ).toBe('A1');
    });

    it('2/3 aprueba y 1/3 no', () => {
      expect(defaultScoringConfig.minCorrectToPass(3)).toBe(2);
      expect(score('low', { A1: [2, 3], A2: [2, 3] }).level).toBe('A2');
      expect(score('low', { A1: [2, 3], A2: [1, 3] }).level).toBe('A1');
    });

    it('4/6 aprueba y 3/6 no', () => {
      expect(defaultScoringConfig.minCorrectToPass(6)).toBe(4);
      expect(score('low', { A1: [6, 6], A2: [4, 6] }).level).toBe('A2');
      expect(score('low', { A1: [6, 6], A2: [3, 6] }).level).toBe('A1');
    });
  });

  describe('huecos (≥ 50 % en inferiores con ≥ 6 ítems)', () => {
    it('A1 con 4/9 es un hueco: A2 9/9 no cuenta → A1', () => {
      expect(
        score('low', { A1: [4, 9], A2: [9, 9], B1: [3, 3], B2: [3, 3] }).level,
      ).toBe('A1');
    });

    it('A1 con 5/9 no aprueba pero no es hueco: A2 6/9 → A2', () => {
      expect(
        score('low', { A1: [5, 9], A2: [6, 9], B1: [0, 3], B2: [0, 3] }).level,
      ).toBe('A2');
    });

    it('en 6 ítems el hueco está en 2/6 (3/6 no es hueco)', () => {
      expect(score('low', { A1: [3, 6], A2: [6, 6] }).level).toBe('A2');
      expect(score('low', { A1: [2, 6], A2: [6, 6] }).level).toBe('A1');
    });

    it('un nivel con 3 ítems nunca es hueco', () => {
      // Ruta media: A1 solo tuvo los 3 de la etapa 1 → se asume aprobado.
      expect(
        score('medium', { A1: [0, 3], A2: [6, 9], B1: [6, 9], B2: [0, 3] })
          .level,
      ).toBe('B1');
      // En el propio bloque (ruta baja), 0/3 en A1 tampoco es hueco.
      expect(score('low', { A1: [0, 3], A2: [2, 3] }).level).toBe('A2');
    });

    it('ruta media: A2 4/9 (hueco) bloquea B1 9/9 → A1', () => {
      expect(
        score('medium', { A1: [3, 3], A2: [4, 9], B1: [9, 9], B2: [3, 3] })
          .level,
      ).toBe('A1');
    });

    it('ruta alta: B1 5/9 sin aprobar ni hueco, B2 6/9 → B2', () => {
      const r = score('high', {
        A1: [3, 3],
        A2: [3, 3],
        B1: [5, 9],
        B2: [6, 9],
      });
      expect(r.level).toBe('B2');
      expect(r.capped).toBe(true);
    });

    it('ruta alta: B1 4/9 (hueco) bloquea B2 9/9 → A2 (asumido)', () => {
      expect(
        score('high', { A1: [3, 3], A2: [3, 3], B1: [4, 9], B2: [9, 9] }).level,
      ).toBe('A2');
    });
  });

  describe('niveles por debajo de la ruta', () => {
    it('ruta media: A1 0/3 se asume aprobado → A2 6/9', () => {
      expect(
        score('medium', { A1: [0, 3], A2: [6, 9], B1: [2, 9], B2: [0, 3] })
          .level,
      ).toBe('A2');
    });

    it('ruta alta sin aprobar B1 ni B2 → A2 (asumido aunque falló sus 3)', () => {
      expect(
        score('high', { A1: [0, 3], A2: [0, 3], B1: [5, 9], B2: [3, 9] }).level,
      ).toBe('A2');
    });

    it('ruta media sin aprobar A2 ni B1 → A1', () => {
      expect(
        score('medium', { A1: [3, 3], A2: [5, 9], B1: [5, 9], B2: [3, 3] })
          .level,
      ).toBe('A1');
    });
  });

  it('ninguno aprobado → A1', () => {
    const r = score('low', { A1: [0, 9], A2: [0, 9], B1: [0, 3], B2: [0, 3] });
    expect(r.level).toBe('A1');
    expect(r.capped).toBe(false);
  });

  it('sin respuestas → A1', () => {
    expect(scorePlacement([], 'low').level).toBe('A1');
  });

  describe('tope del bloque', () => {
    it('ruta baja: aunque acierte todo B1 y B2, como mucho A2', () => {
      const r = score('low', {
        A1: [9, 9],
        A2: [9, 9],
        B1: [3, 3],
        B2: [3, 3],
      });
      expect(r.level).toBe('A2');
      expect(r.capped).toBe(false);
    });

    it('ruta media: como mucho B1 y sin capped', () => {
      const r = score('medium', {
        A1: [3, 3],
        A2: [9, 9],
        B1: [9, 9],
        B2: [3, 3],
      });
      expect(r.level).toBe('B1');
      expect(r.capped).toBe(false);
    });

    it('ruta alta: B2 aprobado → capped ("B2 o superior")', () => {
      const r = score('high', {
        A1: [3, 3],
        A2: [3, 3],
        B1: [9, 9],
        B2: [9, 9],
      });
      expect(r.level).toBe('B2');
      expect(r.capped).toBe(true);
    });

    it('ruta alta con B1 como resultado → sin capped', () => {
      const r = score('high', {
        A1: [3, 3],
        A2: [3, 3],
        B1: [6, 9],
        B2: [5, 9],
      });
      expect(r.level).toBe('B1');
      expect(r.capped).toBe(false);
    });
  });

  it('"No lo sé" (correct: null) cuenta como preguntada y fallada', () => {
    const rs = [
      ...level('A1', 9, 9),
      ...level('A2', 5, 9, 'grammar', null),
      ...level('B1', 0, 3, 'grammar', null),
      ...level('B2', 0, 3, 'grammar', null),
    ];
    const r = scorePlacement(rs, 'low');
    expect(r.level).toBe('A1');
    expect(r.perLevel.find((p) => p.level === 'A2')).toEqual({
      level: 'A2',
      correct: 5,
      asked: 9,
    });
  });

  it('perLevel lista los cuatro niveles en orden y perSkill solo las preguntadas', () => {
    const rs = [
      ...level('A1', 2, 3, 'grammar'),
      ...level('A1', 1, 2, 'vocabulary'),
      ...level('A2', 1, 1, 'reading'),
    ];
    const r = scorePlacement(rs, 'low');
    expect(r.perLevel).toEqual([
      { level: 'A1', correct: 3, asked: 5 },
      { level: 'A2', correct: 1, asked: 1 },
      { level: 'B1', correct: 0, asked: 0 },
      { level: 'B2', correct: 0, asked: 0 },
    ]);
    expect(r.perSkill).toEqual([
      { skill: 'grammar', correct: 2, asked: 3 },
      { skill: 'vocabulary', correct: 1, asked: 2 },
      { skill: 'reading', correct: 1, asked: 1 },
    ]);
  });

  it('acepta umbrales inyectados', () => {
    const strict: PlacementScoringConfig = {
      ...defaultScoringConfig,
      minCorrectToPass: (asked) => asked,
    };
    const counts: Partial<Record<PlacementLevel, [number, number]>> = {
      A1: [9, 9],
      A2: [8, 9],
      B1: [0, 3],
      B2: [0, 3],
    };
    expect(scorePlacement(responses({ ...counts }), 'low', strict).level).toBe(
      'A1',
    );
    expect(score('low', { ...counts }).level).toBe('A2');
  });
});

describe('suggestion', () => {
  it.each([
    ['B1', 'A2', 'raise'],
    ['B2', 'A1', 'raise'],
    ['A1', 'B1', 'lower'],
    ['A2', 'C1', 'lower'],
    ['B1', 'B1', 'same'],
  ] as const)('resultado %s con nivel %s → %s', (result, current, expected) => {
    expect(suggestion({ level: result }, current)).toBe(expected);
  });
});

describe('isExpired', () => {
  const startedAt = new Date('2026-12-01T10:00:00.000Z');
  const hours = (h: number) => new Date(startedAt.getTime() + h * 3_600_000);

  it('no caduca antes ni justo en las 24 h', () => {
    expect(isExpired(startedAt, startedAt)).toBe(false);
    expect(isExpired(startedAt, hours(23.99))).toBe(false);
    expect(isExpired(startedAt, hours(24))).toBe(false);
  });

  it('caduca pasado el límite (1 ms después)', () => {
    expect(isExpired(startedAt, new Date(hours(24).getTime() + 1))).toBe(true);
    expect(isExpired(startedAt, hours(48))).toBe(true);
  });
});

describe('canStartAt', () => {
  const finishedAt = new Date('2026-12-01T10:00:00.000Z');
  const sevenDaysLater = new Date('2026-12-08T10:00:00.000Z');

  it('sin intentos terminados puede empezar ya', () => {
    expect(canStartAt(null, finishedAt)).toBeNull();
  });

  it('dentro del cooldown devuelve la fecha exacta (7 días después)', () => {
    expect(canStartAt(finishedAt, finishedAt)).toEqual(sevenDaysLater);
    expect(
      canStartAt(finishedAt, new Date(sevenDaysLater.getTime() - 1)),
    ).toEqual(sevenDaysLater);
  });

  it('justo en el límite y después puede empezar', () => {
    expect(canStartAt(finishedAt, sevenDaysLater)).toBeNull();
    expect(
      canStartAt(finishedAt, new Date(sevenDaysLater.getTime() + 1)),
    ).toBeNull();
  });
});
