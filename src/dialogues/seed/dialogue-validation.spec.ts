import {
  type ContentFile,
  type ContentIssue,
  ContentValidationError,
  formatIssue,
} from '../../content/seed/content-validation.js';
import {
  dialogueFileName,
  findCycle,
  reachableFrom,
  turnRange,
  validateDialogueContent,
} from './dialogue-validation.js';

type Json = Record<string, unknown>;

/** Nodo con 3 opciones: best, ok y wrong, que llevan a `next`. */
function turn(
  id: string,
  [best, ok, wrong]: [string, string, string],
  overrides: Json = {},
): Json {
  return {
    textEn: `Line ${id}.`,
    textEs: `Línea ${id}.`,
    choices: [
      {
        textEn: `Best ${id}.`,
        quality: 'best',
        feedbackEs: 'Muy bien.',
        next: best,
      },
      {
        textEn: `Ok ${id}.`,
        quality: 'ok',
        feedbackEs: 'Se entiende.',
        next: ok,
      },
      {
        textEn: `Wrong ${id}.`,
        quality: 'wrong',
        feedbackEs: 'No encaja.',
        next: wrong,
      },
    ],
    ...overrides,
  };
}

function end(id: string): Json {
  return { textEn: `Bye ${id}.`, textEs: `Adiós ${id}.`, end: true };
}

/**
 * Caminos de 4 turnos (n1 → n2 → n3 → n4) y de 5 (con la recuperación n1b
 * tras un wrong en n1).
 */
function validNodes(): Record<string, Json> {
  return {
    n1: turn('n1', ['n2', 'n2', 'n1b']),
    n1b: turn('n1b', ['n2', 'n2', 'n2']),
    n2: turn('n2', ['n3', 'n3', 'n3']),
    n3: turn('n3', ['n4', 'n4', 'n4']),
    n4: turn('n4', ['end-good', 'end-good', 'end-bad']),
    'end-good': end('good'),
    'end-bad': end('bad'),
  };
}

function dialogue(overrides: Json = {}): Json {
  return {
    slug: 'coffee-order',
    order: 1,
    title: 'Pide un café',
    cefrLevel: 'A1',
    category: 'daily',
    summaryEs: 'Pides un café.',
    goalEs: 'Pide lo que quieres con cortesía.',
    character: { name: 'Sam', roleEs: 'Barista', avatar: '☕' },
    start: 'n1',
    nodes: validNodes(),
    ...overrides,
  };
}

function file(data: Json): ContentFile {
  return {
    file: dialogueFileName(data.order as number, data.slug as string),
    data,
  };
}

/** Problemas de validar `files`; falla si la validación pasa. */
function issuesOf(files: ContentFile[]): ContentIssue[] {
  try {
    validateDialogueContent(files);
  } catch (error) {
    expect(error).toBeInstanceOf(ContentValidationError);
    return (error as ContentValidationError).issues;
  }
  throw new Error('se esperaba un ContentValidationError');
}

function fieldsOf(files: ContentFile[]): string[] {
  return issuesOf(files).map((issue) => issue.field);
}

const withNodes = (changes: Record<string, Json | undefined>) => {
  const nodes: Record<string, Json | undefined> = {
    ...validNodes(),
    ...changes,
  };
  for (const key of Object.keys(nodes)) {
    if (nodes[key] === undefined) delete nodes[key];
  }
  return dialogue({ nodes });
};

describe('validateDialogueContent', () => {
  it('acepta un diálogo válido y lo devuelve normalizado', () => {
    const [result] = validateDialogueContent([
      file(dialogue({ title: '  Pide un café ', extra: 'ignorado' })),
    ]);
    expect(result).toMatchObject({
      slug: 'coffee-order',
      order: 1,
      title: 'Pide un café',
      cefrLevel: 'A1',
      category: 'daily',
      summaryEs: 'Pides un café.',
      goalEs: 'Pide lo que quieres con cortesía.',
      character: { name: 'Sam', roleEs: 'Barista', avatar: '☕' },
      startNode: 'n1',
    });
    expect(result.nodes['end-good']).toEqual({
      textEn: 'Bye good.',
      textEs: 'Adiós good.',
      end: true,
    });
    expect(result.nodes.n1).toEqual({
      textEn: 'Line n1.',
      textEs: 'Línea n1.',
      end: false,
      choices: [
        {
          textEn: 'Best n1.',
          quality: 'best',
          feedbackEs: 'Muy bien.',
          next: 'n2',
        },
        {
          textEn: 'Ok n1.',
          quality: 'ok',
          feedbackEs: 'Se entiende.',
          next: 'n2',
        },
        {
          textEn: 'Wrong n1.',
          quality: 'wrong',
          feedbackEs: 'No encaja.',
          next: 'n1b',
        },
      ],
    });
  });

  it('ordena por order y admite huecos', () => {
    const dialogues = validateDialogueContent([
      file(dialogue({ slug: 'second', order: 3 })),
      file(dialogue()),
    ]);
    expect(dialogues.map((d) => d.slug)).toEqual(['coffee-order', 'second']);
  });

  it('sin archivos es un error', () => {
    expect(fieldsOf([])).toEqual(['archivos']);
  });

  it('el nombre del archivo debe ser NN-slug.json con order = NN', () => {
    expect(
      issuesOf([{ file: '1-coffee-order.json', data: dialogue() }]),
    ).toEqual([
      expect.objectContaining({
        field: 'slug',
        message: 'el archivo debe llamarse 01-coffee-order.json',
      }),
    ]);
    expect(
      issuesOf([{ file: '02-coffee-order.json', data: dialogue() }]),
    ).toEqual([expect.objectContaining({ field: 'slug' })]);
  });

  it('rechaza slugs y orders repetidos', () => {
    expect(
      fieldsOf([
        file(dialogue()),
        { file: '01-other.json', data: dialogue({ slug: 'other' }) },
      ]),
    ).toEqual(['order']);
    expect(
      fieldsOf([
        file(dialogue()),
        { file: '02-coffee-order.json', data: dialogue({ order: 2 }) },
      ]),
    ).toEqual(['slug']);
  });

  it('valida la cabecera y el personaje', () => {
    expect(
      fieldsOf([
        {
          file: 'x.json',
          data: dialogue({
            slug: 'Bad Slug',
            order: 0,
            title: ' ',
            cefrLevel: 'C9',
            category: 'school',
            summaryEs: undefined,
            goalEs: '',
            character: { name: 'Sam', roleEs: '', avatar: '☕' },
          }),
        },
      ]),
    ).toEqual([
      'order',
      'slug',
      'title',
      'cefrLevel',
      'category',
      'summaryEs',
      'goalEs',
      'character.roleEs',
    ]);
    expect(fieldsOf([file(dialogue({ character: 'Sam' }))])).toEqual([
      'character',
    ]);
  });

  it('start debe existir', () => {
    expect(issuesOf([file(dialogue({ start: 'n9' }))])).toEqual([
      expect.objectContaining({
        field: 'start',
        message: 'no existe el nodo n9',
      }),
    ]);
    expect(fieldsOf([file(dialogue({ start: undefined }))])).toEqual(['start']);
    expect(fieldsOf([file(dialogue({ nodes: {} }))])).toEqual(['nodes']);
  });

  it('todo next debe apuntar a un nodo existente', () => {
    expect(
      issuesOf([file(withNodes({ n3: turn('n3', ['n4', 'n4', 'nope']) }))]),
    ).toEqual([
      expect.objectContaining({
        node: 'n3',
        field: 'choices[2].next',
        message: 'no existe el nodo nope',
      }),
    ]);
  });

  it('rechaza ciclos', () => {
    const issues = issuesOf([
      file(withNodes({ n3: turn('n3', ['n4', 'n4', 'n2']) })),
    ]);
    expect(issues).toEqual([
      expect.objectContaining({
        field: 'next',
        message: 'hay un ciclo: n2 → n3 → n2',
      }),
    ]);
  });

  it('rechaza nodos que no se alcanzan desde start', () => {
    expect(
      issuesOf([
        file(withNodes({ orphan: turn('orphan', ['n4', 'n4', 'n4']) })),
      ]),
    ).toEqual([
      expect.objectContaining({
        node: 'orphan',
        message: 'no se alcanza desde start',
      }),
    ]);
  });

  it('rechaza un camino de menos de 4 turnos', () => {
    // Un wrong en n2 salta directo al final: n1 → n2 → fin (2 turnos).
    const issues = issuesOf([
      file(withNodes({ n2: turn('n2', ['n3', 'n3', 'end-bad']) })),
    ]);
    expect(issues).toEqual([
      expect.objectContaining({
        field: 'nodes',
        message: 'hay un camino de 2 turno(s): cada camino debe tener de 4 a 8',
      }),
    ]);
  });

  it('rechaza un camino de más de 8 turnos', () => {
    // Una cadena de recuperación de 5 nodos tras un wrong en n1:
    // n1, r1–r5, n2, n3 y n4 son 9 turnos.
    const chain: Record<string, Json> = {
      n1: turn('n1', ['n2', 'n1b', 'r1']),
      r5: turn('r5', ['n2', 'n2', 'n2']),
    };
    for (let i = 1; i <= 4; i++) {
      chain[`r${i}`] = turn(`r${i}`, [`r${i + 1}`, `r${i + 1}`, `r${i + 1}`]);
    }
    expect(issuesOf([file(withNodes(chain))])).toEqual([
      expect.objectContaining({
        field: 'nodes',
        message: 'hay un camino de 9 turnos: cada camino debe tener de 4 a 8',
      }),
    ]);
  });

  it('exige exactamente una best y al menos una wrong', () => {
    const twoBest = turn('n2', ['n3', 'n3', 'n3']);
    (twoBest.choices as Json[])[1].quality = 'best';
    expect(issuesOf([file(withNodes({ n2: twoBest }))])).toEqual([
      expect.objectContaining({
        node: 'n2',
        field: 'choices',
        message: 'debe tener exactamente una opción best (tiene 2)',
      }),
    ]);

    const noWrong = turn('n2', ['n3', 'n3', 'n3']);
    (noWrong.choices as Json[])[2].quality = 'ok';
    expect(issuesOf([file(withNodes({ n2: noWrong }))])).toEqual([
      expect.objectContaining({
        node: 'n2',
        message: 'debe tener al menos una opción wrong',
      }),
    ]);

    const noBest = turn('n2', ['n3', 'n3', 'n3']);
    (noBest.choices as Json[])[0].quality = 'wrong';
    expect(fieldsOf([file(withNodes({ n2: noBest }))])).toEqual(['choices']);
  });

  it('exige exactamente 3 opciones en los nodos que no son finales', () => {
    const two = turn('n2', ['n3', 'n3', 'n3']);
    two.choices = (two.choices as Json[]).slice(0, 2);
    expect(issuesOf([file(withNodes({ n2: two }))])).toEqual([
      expect.objectContaining({
        node: 'n2',
        field: 'choices',
        message: 'un nodo que no es final debe tener exactamente 3 opciones',
      }),
    ]);
  });

  it('valida los textos y la calidad de cada opción', () => {
    const bad = turn('n2', ['n3', 'n3', 'n3'], { textEs: '  ' });
    const choices = bad.choices as Json[];
    choices[0].textEn = '';
    choices[1].feedbackEs = ' ';
    choices[2].quality = 'great';
    expect(
      issuesOf([file(withNodes({ n2: bad }))]).map((i) => [i.node, i.field]),
    ).toEqual([
      ['n2', 'textEs'],
      ['n2', 'choices[0].textEn'],
      ['n2', 'choices[1].feedbackEs'],
      ['n2', 'choices[2].quality'],
    ]);
  });

  it('un nodo final lleva textos y no tiene opciones', () => {
    expect(
      issuesOf([
        file(
          withNodes({
            'end-bad': { ...end('bad'), textEn: '', choices: [] },
          }),
        ),
      ]).map((i) => [i.node, i.field]),
    ).toEqual([
      ['end-bad', 'textEn'],
      ['end-bad', 'choices'],
    ]);
    expect(
      fieldsOf([file(withNodes({ 'end-bad': { ...end('bad'), end: 'yes' } }))]),
    ).toEqual(['end']);
  });

  it('formatIssue nombra el nodo', () => {
    expect(
      formatIssue({
        file: '01-coffee-order.json',
        node: 'n2',
        field: 'choices',
        message: 'debe tener al menos una opción wrong',
      }),
    ).toBe(
      '01-coffee-order.json, nodo n2, campo choices: debe tener al menos una opción wrong',
    );
  });
});

describe('recorridos del grafo', () => {
  const { nodes } = validateDialogueContent([file(dialogue())])[0];

  it('turnRange da el mínimo y el máximo de turnos', () => {
    expect(turnRange('n1', nodes)).toEqual({ min: 4, max: 5 });
    expect(turnRange('n4', nodes)).toEqual({ min: 1, max: 1 });
    expect(turnRange('end-good', nodes)).toEqual({ min: 0, max: 0 });
  });

  it('reachableFrom y findCycle', () => {
    expect(reachableFrom('n2', nodes)).toEqual(
      new Set(['n2', 'n3', 'n4', 'end-good', 'end-bad']),
    );
    expect(findCycle('n1', nodes)).toBeNull();
  });
});
