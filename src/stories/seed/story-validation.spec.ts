import {
  type ContentFile,
  type ContentIssue,
  ContentValidationError,
} from '../../content/seed/content-validation.js';
import {
  decisionRange,
  markerProblems,
  questionRange,
  storyFileName,
  validateStoryContent,
} from './story-validation.js';

type Json = Record<string, unknown>;

function question(id: string): Json {
  return {
    promptEn: `Question ${id}?`,
    options: [`Right ${id}`, `Wrong A ${id}`, `Wrong B ${id}`, `Wrong C ${id}`],
    answer: `Right ${id}`,
    explanationEs: `Porque sí (${id}).`,
  };
}

/** Nodo con pregunta y una decisión que lleva a `next`. */
function passage(id: string, next: string[], overrides: Json = {}): Json {
  return {
    paragraphsEn: [`Ana takes the {{train|tren|noun}} (${id}).`],
    question: question(id),
    decision: {
      promptEn: `What now (${id})?`,
      options: next.map((target, i) => ({
        textEn: `Option ${i} of ${id}.`,
        next: target,
      })),
    },
    ...overrides,
  };
}

function ending(id: string, type = 'good'): Json {
  return {
    paragraphsEn: [`The end (${id}).`],
    ending: { id, titleEs: `Final ${id}`, type },
  };
}

/** Caminos de 3 decisiones y 3 preguntas: s1 → s2a|s2b → s3 → final. */
function validNodes(): Record<string, Json> {
  return {
    s1: passage('s1', ['s2a', 's2b']),
    s2a: passage('s2a', ['s3', 's3']),
    s2b: passage('s2b', ['s3', 's3', 's3']),
    s3: passage('s3', ['end-good', 'end-bad']),
    'end-good': ending('good'),
    'end-bad': ending('bad', 'bad'),
  };
}

function story(overrides: Json = {}): Json {
  return {
    slug: 'the-lost-laptop',
    order: 3,
    title: 'El portátil perdido',
    cefrLevel: 'A2',
    summaryEs: 'Ana deja su portátil en el tren.',
    cover: '💻',
    start: 's1',
    nodes: validNodes(),
    ...overrides,
  };
}

function file(data: Json): ContentFile {
  return {
    file: storyFileName(data.order as number, data.slug as string),
    data,
  };
}

function issuesOf(files: ContentFile[]): ContentIssue[] {
  try {
    validateStoryContent(files);
  } catch (error) {
    expect(error).toBeInstanceOf(ContentValidationError);
    return (error as ContentValidationError).issues;
  }
  throw new Error('se esperaba un ContentValidationError');
}

const fieldsOf = (files: ContentFile[]) =>
  issuesOf(files).map((issue) => issue.field);

const withNodes = (changes: Record<string, Json | undefined>) => {
  const nodes: Record<string, Json | undefined> = {
    ...validNodes(),
    ...changes,
  };
  for (const key of Object.keys(nodes)) {
    if (nodes[key] === undefined) delete nodes[key];
  }
  return story({ nodes });
};

describe('validateStoryContent', () => {
  it('acepta una historia válida y la devuelve normalizada', () => {
    const [result] = validateStoryContent([
      file(story({ title: '  El portátil perdido ', extra: 'ignorado' })),
    ]);
    expect(result).toMatchObject({
      slug: 'the-lost-laptop',
      order: 3,
      title: 'El portátil perdido',
      cefrLevel: 'A2',
      summaryEs: 'Ana deja su portátil en el tren.',
      cover: '💻',
      startNode: 's1',
    });
    expect(result.nodes['end-bad']).toEqual({
      paragraphsEn: ['The end (bad).'],
      ending: { id: 'bad', titleEs: 'Final bad', type: 'bad' },
    });
    expect(result.nodes.s1).toEqual({
      paragraphsEn: ['Ana takes the {{train|tren|noun}} (s1).'],
      question: {
        promptEn: 'Question s1?',
        options: ['Right s1', 'Wrong A s1', 'Wrong B s1', 'Wrong C s1'],
        answer: 'Right s1',
        explanationEs: 'Porque sí (s1).',
      },
      decision: {
        promptEn: 'What now (s1)?',
        options: [
          { textEn: 'Option 0 of s1.', next: 's2a' },
          { textEn: 'Option 1 of s1.', next: 's2b' },
        ],
      },
    });
  });

  it('la pregunta es opcional: sin ella queda en null', () => {
    const { question: _q, ...noQuestion } = passage('s2a', ['s3', 's3']);
    const [result] = validateStoryContent([
      file(
        withNodes({
          s2a: noQuestion,
          // El camino por s2a sigue teniendo 2 preguntas (s1 y s3).
        }),
      ),
    ]);
    expect(result.nodes.s2a).toMatchObject({ question: null });
  });

  it('ordena por order', () => {
    const stories = validateStoryContent([
      file(story({ slug: 'second', order: 5 })),
      file(story()),
    ]);
    expect(stories.map((s) => s.slug)).toEqual(['the-lost-laptop', 'second']);
  });

  it('sin archivos es un error', () => {
    expect(fieldsOf([])).toEqual(['archivos']);
  });

  it('el nombre del archivo debe ser NN-slug.json; slug y order únicos', () => {
    expect(
      issuesOf([{ file: '3-the-lost-laptop.json', data: story() }]),
    ).toEqual([
      expect.objectContaining({
        field: 'slug',
        message: 'el archivo debe llamarse 03-the-lost-laptop.json',
      }),
    ]);
    expect(
      fieldsOf([
        file(story()),
        { file: '03-other.json', data: story({ slug: 'other' }) },
      ]),
    ).toEqual(['order']);
    expect(
      fieldsOf([
        file(story()),
        { file: '04-the-lost-laptop.json', data: story({ order: 4 }) },
      ]),
    ).toEqual(['slug']);
  });

  it('valida la cabecera', () => {
    expect(
      fieldsOf([
        {
          file: 'x.json',
          data: story({
            slug: 'Bad Slug',
            order: 0,
            title: ' ',
            cefrLevel: 'C9',
            summaryEs: undefined,
            cover: '',
          }),
        },
      ]),
    ).toEqual(['order', 'slug', 'title', 'cefrLevel', 'summaryEs', 'cover']);
  });

  it('start debe existir y nodes no puede estar vacío', () => {
    expect(issuesOf([file(story({ start: 'nope' }))])).toEqual([
      expect.objectContaining({
        field: 'start',
        message: 'no existe el nodo nope',
      }),
    ]);
    expect(fieldsOf([file(story({ start: undefined }))])).toEqual(['start']);
    expect(fieldsOf([file(story({ nodes: {} }))])).toEqual(['nodes']);
  });

  // Las comprobaciones de grafo comunes con los diálogos.

  it('todo next debe apuntar a un nodo existente', () => {
    expect(
      issuesOf([file(withNodes({ s3: passage('s3', ['end-good', 'nope']) }))]),
    ).toEqual([
      expect.objectContaining({
        node: 's3',
        field: 'decision.options[1].next',
        message: 'no existe el nodo nope',
      }),
    ]);
  });

  it('rechaza ciclos', () => {
    expect(
      issuesOf([file(withNodes({ s3: passage('s3', ['end-good', 's2a']) }))]),
    ).toEqual([
      expect.objectContaining({
        field: 'next',
        message: 'hay un ciclo: s2a → s3 → s2a',
      }),
    ]);
  });

  it('rechaza nodos que no se alcanzan desde start', () => {
    expect(
      issuesOf([file(withNodes({ orphan: passage('orphan', ['s3', 's3']) }))]),
    ).toEqual([
      expect.objectContaining({
        node: 'orphan',
        message: 'no se alcanza desde start',
      }),
    ]);
  });

  // Las propias de las historias.

  it('rechaza una historia con un solo final', () => {
    expect(
      issuesOf([
        file(
          withNodes({
            s3: passage('s3', ['end-good', 'end-good']),
            'end-bad': undefined,
          }),
        ),
      ]),
    ).toEqual([
      expect.objectContaining({
        field: 'nodes',
        message: 'tiene 1 final(es): debe tener de 2 a 4',
      }),
    ]);
  });

  it('rechaza una historia con cinco finales', () => {
    const issues = issuesOf([
      file(
        withNodes({
          s2a: passage('s2a', ['s3', 'end-1', 'end-2']),
          s2b: passage('s2b', ['s3', 'end-3']),
          'end-1': ending('one'),
          'end-2': ending('two', 'neutral'),
          'end-3': ending('three', 'bad'),
        }),
      ),
    ]);
    expect(issues).toContainEqual(
      expect.objectContaining({
        field: 'nodes',
        message: 'tiene 5 final(es): debe tener de 2 a 4',
      }),
    );
  });

  it('rechaza finales con el mismo id', () => {
    expect(
      issuesOf([file(withNodes({ 'end-bad': ending('good', 'bad') }))]),
    ).toEqual([
      expect.objectContaining({
        field: 'ending.id',
        message: expect.stringMatching(
          /^el final good ya está en end-/,
        ) as unknown,
      }),
      expect.objectContaining({
        message: 'tiene 1 final(es): debe tener de 2 a 4',
      }),
    ]);
  });

  it('rechaza un camino con 2 decisiones', () => {
    // s1 → s2b → final: 2 decisiones.
    expect(
      issuesOf([
        file(withNodes({ s2b: passage('s2b', ['end-good', 'end-bad']) })),
      ]),
    ).toEqual([
      expect.objectContaining({
        field: 'nodes',
        message:
          'hay un camino de 2 decisión(es): cada camino debe tener de 3 a 6',
      }),
    ]);
  });

  it('rechaza un camino con 7 decisiones', () => {
    const chain: Record<string, Json> = {
      s2a: passage('s2a', ['c1', 'c1']),
      c4: passage('c4', ['s3', 's3']),
    };
    for (let i = 1; i <= 3; i++) {
      chain[`c${i}`] = passage(`c${i}`, [`c${i + 1}`, `c${i + 1}`]);
    }
    expect(issuesOf([file(withNodes(chain))])).toEqual([
      expect.objectContaining({
        message:
          'hay un camino de 7 decisiones: cada camino debe tener de 3 a 6',
      }),
    ]);
  });

  it('rechaza un camino con una sola pregunta', () => {
    const { question: _a, ...s2a } = passage('s2a', ['s3', 's3']);
    const { question: _b, ...s3 } = passage('s3', ['end-good', 'end-bad']);
    expect(issuesOf([file(withNodes({ s2a, s3 }))])).toEqual([
      expect.objectContaining({
        field: 'nodes',
        message:
          'hay un camino con 1 pregunta(s): cada camino debe tener al menos 2',
      }),
    ]);
  });

  it('la pregunta tiene 4 opciones distintas, answer entre ellas y explicación', () => {
    const q = (changes: Json) =>
      withNodes({
        s1: passage('s1', ['s2a', 's2b'], {
          question: { ...question('s1'), ...changes },
        }),
      });
    expect(issuesOf([file(q({ answer: 'Something else' }))])).toEqual([
      expect.objectContaining({
        node: 's1',
        field: 'question.answer',
        message: 'debe ser una de las opciones',
      }),
    ]);
    expect(fieldsOf([file(q({ options: ['Right s1', 'B', 'C'] }))])).toEqual([
      'question.options',
    ]);
    expect(
      issuesOf([file(q({ options: ['Right s1', 'B', 'B ', 'C'] }))]),
    ).toEqual([
      expect.objectContaining({ message: 'las opciones no deben repetirse' }),
    ]);
    expect(
      fieldsOf([file(q({ promptEn: '', explanationEs: ' ', answer: '' }))]),
    ).toEqual([
      'question.promptEn',
      'question.explanationEs',
      'question.answer',
    ]);
    expect(fieldsOf([file(q({ options: 'nope' }))])).toEqual([
      'question.options',
    ]);
  });

  it('la decisión tiene 2 o 3 opciones con texto', () => {
    expect(
      issuesOf([file(withNodes({ s3: passage('s3', ['end-good']) }))]),
    ).toEqual([
      expect.objectContaining({
        node: 's3',
        field: 'decision.options',
        message: 'debe tener de 2 a 3 opciones',
      }),
    ]);
    expect(
      fieldsOf([
        file(
          withNodes({
            s3: passage('s3', ['end-good', 'end-bad', 'end-bad', 'end-bad']),
          }),
        ),
      ]),
    ).toEqual(['decision.options']);
    const noText = passage('s3', ['end-good', 'end-bad']);
    ((noText.decision as Json).options as Json[])[0].textEn = ' ';
    expect(fieldsOf([file(withNodes({ s3: noText }))])).toEqual([
      'decision.options[0].textEn',
    ]);
    const { decision: _d, ...noDecision } = passage('s3', []);
    expect(fieldsOf([file(withNodes({ s3: noDecision }))])).toEqual([
      'decision',
    ]);
  });

  it('cada nodo tiene de 1 a 3 párrafos', () => {
    expect(
      fieldsOf([
        file(
          withNodes({
            s2a: passage('s2a', ['s3', 's3'], { paragraphsEn: [] }),
          }),
        ),
      ]),
    ).toEqual(['paragraphsEn']);
    expect(
      fieldsOf([
        file(
          withNodes({
            'end-good': {
              ...ending('good'),
              paragraphsEn: ['a', 'b', 'c', 'd'],
            },
          }),
        ),
      ]),
    ).toEqual(['paragraphsEn']);
    expect(
      fieldsOf([
        file(
          withNodes({
            s2a: passage('s2a', ['s3', 's3'], { paragraphsEn: ['ok', ' '] }),
          }),
        ),
      ]),
    ).toEqual(['paragraphsEn[1]']);
  });

  it('rechaza marcadores mal formados', () => {
    const issues = issuesOf([
      file(
        withNodes({
          s2a: passage('s2a', ['s3', 's3'], {
            paragraphsEn: [
              'She {{waits|espera}} for the {{bus|autobús|thing}}.',
            ],
          }),
        }),
      ),
    ]);
    expect(issues).toEqual([
      expect.objectContaining({
        node: 's2a',
        field: 'paragraphsEn[0]',
        message:
          'el marcador {{waits|espera}} debe ser {{palabra|traducción|tipo}} con las tres partes',
      }),
      expect.objectContaining({
        field: 'paragraphsEn[0]',
        message:
          'el tipo del marcador {{bus|autobús|thing}} debe ser uno de: noun, verb, adjective, adverb, phrase',
      }),
    ]);
  });

  it('un final tiene id, titleEs y type válidos y no tiene pregunta ni decisión', () => {
    expect(
      issuesOf([
        file(
          withNodes({
            'end-bad': {
              ...ending('bad'),
              ending: { id: '', titleEs: ' ', type: 'awful' },
              question: question('x'),
              decision: {},
            },
          }),
        ),
      ]).map((i) => [i.node, i.field]),
    ).toEqual([
      ['end-bad', 'question'],
      ['end-bad', 'decision'],
      ['end-bad', 'ending.id'],
      ['end-bad', 'ending.titleEs'],
      ['end-bad', 'ending.type'],
    ]);
    expect(
      fieldsOf([
        file(withNodes({ 'end-bad': { ...ending('bad'), ending: 'x' } })),
      ]),
    ).toEqual(['ending']);
  });
});

describe('markerProblems', () => {
  it('acepta marcadores bien formados y texto sin marcadores', () => {
    expect(
      markerProblems(
        'Ana {{gets on|sube a|phrase}} the {{train|tren|noun}} {{quickly|rápido|adverb}}.',
      ),
    ).toEqual([]);
    expect(markerProblems('No markers here.')).toEqual([]);
  });

  it('rechaza partes vacías, tipos inválidos y llaves sueltas', () => {
    expect(markerProblems('{{|tren|noun}}')).toHaveLength(1);
    expect(markerProblems('{{train| |noun}}')).toHaveLength(1);
    expect(markerProblems('{{train|tren|noun|extra}}')).toHaveLength(1);
    expect(markerProblems('{{train|tren|Noun}}')).toEqual([
      expect.stringContaining('el tipo del marcador'),
    ]);
    expect(markerProblems('the {{train|tren|noun} today')).toEqual([
      'tiene llaves sueltas fuera de un marcador {{…}}',
    ]);
    expect(markerProblems('a } b')).toEqual([
      'tiene llaves sueltas fuera de un marcador {{…}}',
    ]);
    expect(markerProblems('{{{train|tren|noun}}}')).toEqual([
      'tiene llaves sueltas fuera de un marcador {{…}}',
    ]);
  });
});

describe('recorridos del grafo', () => {
  const { nodes } = validateStoryContent([file(story())])[0];

  it('decisionRange y questionRange', () => {
    expect(decisionRange('s1', nodes)).toEqual({ min: 3, max: 3 });
    expect(questionRange('s1', nodes)).toEqual({ min: 3, max: 3 });
    expect(decisionRange('s3', nodes)).toEqual({ min: 1, max: 1 });
    expect(decisionRange('end-good', nodes)).toEqual({ min: 0, max: 0 });
  });
});
