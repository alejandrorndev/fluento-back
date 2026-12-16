import {
  type ContentFile,
  type ContentIssue,
  ContentValidationError,
  formatIssue,
} from '../../content/seed/content-validation.js';
import {
  grammarFileName,
  validateGrammarContent,
} from './grammar-validation.js';

type Json = Record<string, unknown>;

function choice(overrides: Json = {}): Json {
  return {
    type: 'choice',
    promptEn: 'They ___ at the office.',
    options: ['is', 'are', 'am', 'be'],
    answer: 'are',
    explanationEs: 'Con they se usa are.',
    translationEs: 'Ellos están en la oficina.',
    ...overrides,
  };
}

function order(overrides: Json = {}): Json {
  return {
    type: 'order',
    promptEs: 'Ordena: Ella está cansada.',
    words: ['tired', 'is', 'she'],
    answer: 'She is tired.',
    ...overrides,
  };
}

function lesson(overrides: Json = {}): Json {
  return {
    slug: 'verb-to-be',
    order: 1,
    title: 'El verbo to be',
    cefrLevel: 'A1',
    summaryEs: 'Quién eres y cómo estás.',
    explanationEs: ['Párrafo uno.', 'Párrafo dos.'],
    table: { headers: ['Sujeto', 'Verbo'], rows: [['I', 'am']] },
    examples: [1, 2, 3, 4].map((n) => ({
      en: `She {{is}} here ${n}.`,
      es: `Ella está aquí ${n}.`,
    })),
    exercises: [...Array.from({ length: 8 }, () => choice()), order(), order()],
    ...overrides,
  };
}

function file(data: Json): ContentFile {
  return {
    file: grammarFileName(data.order as number, data.slug as string),
    data,
  };
}

/** Problemas de validar `files`; falla si la validación pasa. */
function issuesOf(files: ContentFile[]): ContentIssue[] {
  try {
    validateGrammarContent(files);
  } catch (error) {
    expect(error).toBeInstanceOf(ContentValidationError);
    return (error as ContentValidationError).issues;
  }
  throw new Error('se esperaba un ContentValidationError');
}

function fieldsOf(files: ContentFile[]): string[] {
  return issuesOf(files).map((issue) => issue.field);
}

describe('validateGrammarContent', () => {
  it('acepta una lección válida y la devuelve normalizada', () => {
    const [result] = validateGrammarContent([
      file(lesson({ title: '  El verbo to be ', table: undefined })),
    ]);
    expect(result).toMatchObject({
      slug: 'verb-to-be',
      order: 1,
      title: 'El verbo to be',
      cefrLevel: 'A1',
      content: { table: null },
    });
    expect(result.exercises[0]).toEqual({
      type: 'choice',
      promptEn: 'They ___ at the office.',
      options: ['is', 'are', 'am', 'be'],
      answer: 'are',
      explanationEs: 'Con they se usa are.',
      translationEs: 'Ellos están en la oficina.',
    });
    expect(result.exercises[8]).toEqual({
      type: 'order',
      promptEs: 'Ordena: Ella está cansada.',
      words: ['tired', 'is', 'she'],
      answer: 'She is tired.',
      alsoAccepted: [],
      explanationEs: null,
    });
  });

  it('ordena por order', () => {
    const lessons = validateGrammarContent([
      file(lesson({ slug: 'second', order: 2 })),
      file(lesson()),
    ]);
    expect(lessons.map((l) => l.slug)).toEqual(['verb-to-be', 'second']);
  });

  it('sin archivos es un error', () => {
    expect(fieldsOf([])).toEqual(['archivos']);
  });

  it('el nombre del archivo debe coincidir con order y slug', () => {
    const issues = issuesOf([{ file: '1-verb-to-be.json', data: lesson() }]);
    expect(issues).toEqual([
      expect.objectContaining({
        field: 'slug',
        message: 'el archivo debe llamarse 01-verb-to-be.json',
      }),
    ]);
  });

  it('rechaza órdenes repetidos o con huecos y slugs repetidos', () => {
    expect(
      fieldsOf([file(lesson()), file(lesson({ slug: 'other', order: 3 }))]),
    ).toEqual(['order']);
    expect(
      fieldsOf([
        file(lesson()),
        { file: '01-other.json', data: lesson({ slug: 'other' }) },
      ]),
    ).toEqual(['order']);
    expect(
      fieldsOf([
        file(lesson()),
        { file: '02-verb-to-be.json', data: lesson({ order: 2 }) },
      ]),
    ).toEqual(['slug']);
  });

  it('valida los campos de la cabecera', () => {
    expect(
      fieldsOf([
        {
          file: 'x.json',
          data: lesson({
            slug: 'Bad Slug',
            order: 0,
            title: ' ',
            summaryEs: undefined,
            cefrLevel: 'C9',
          }),
        },
      ]),
    ).toEqual(['order', 'slug', 'title', 'summaryEs', 'cefrLevel']);
  });

  it('valida explicación, tabla y ejemplos', () => {
    expect(fieldsOf([file(lesson({ explanationEs: ['Uno.'] }))])).toEqual([
      'explanationEs',
    ]);
    expect(
      fieldsOf([
        file(lesson({ explanationEs: ['Uno.', 'palabra '.repeat(61)] })),
      ]),
    ).toEqual(['explanationEs[1]']);
    expect(
      fieldsOf([
        file(lesson({ table: { headers: ['A', 'B'], rows: [['x']] } })),
      ]),
    ).toEqual(['table.rows']);
    expect(fieldsOf([file(lesson({ examples: [] }))])).toEqual(['examples']);
    const examples = lesson().examples as Json[];
    expect(
      fieldsOf([
        file(
          lesson({
            examples: [{ en: 'Sin marca.', es: 'x' }, ...examples.slice(1)],
          }),
        ),
      ]),
    ).toEqual(['examples[0].en']);
  });

  it('exige 10 ejercicios con 7–8 choice y 2–3 order', () => {
    expect(
      fieldsOf([
        file(lesson({ exercises: Array.from({ length: 10 }, () => choice()) })),
      ]),
    ).toEqual(['exercises', 'exercises']);
    expect(fieldsOf([file(lesson({ exercises: [choice()] }))])).toEqual([
      'exercises',
    ]);
  });

  it('valida cada choice: un solo ___, 4 opciones distintas con la respuesta', () => {
    const withExercise = (exercise: Json) =>
      lesson({
        exercises: [exercise, ...(lesson().exercises as Json[]).slice(1)],
      });
    const cases: [Json, string][] = [
      [choice({ promptEn: 'No blank.' }), 'promptEn'],
      [choice({ promptEn: '___ and ___.' }), 'promptEn'],
      [choice({ promptEn: 'Too ____ long.' }), 'promptEn'],
      [choice({ options: ['is', 'are', 'am'] }), 'options'],
      [choice({ options: ['is', 'Is', 'am', 'are'] }), 'options'],
      [choice({ answer: 'were' }), 'answer'],
      [choice({ explanationEs: '' }), 'explanationEs'],
      [choice({ translationEs: undefined }), 'translationEs'],
      [choice({ translationEs: '  ' }), 'translationEs'],
      [choice({ translationEs: 42 }), 'translationEs'],
    ];
    for (const [exercise, field] of cases) {
      const issues = issuesOf([file(withExercise(exercise))]);
      expect(issues).toEqual([
        expect.objectContaining({ field, exercise: '#1' }),
      ]);
    }
  });

  it('recorta translationEs y avisa con el mismo formato que los demás campos', () => {
    const [result] = validateGrammarContent([
      file(
        lesson({
          exercises: [
            choice({ translationEs: '  Ellos están en la oficina.  ' }),
            ...(lesson().exercises as Json[]).slice(1),
          ],
        }),
      ),
    ]);
    expect(result.exercises[0]).toMatchObject({
      translationEs: 'Ellos están en la oficina.',
    });

    const [issue] = issuesOf([
      file(
        lesson({
          exercises: [
            choice({ translationEs: undefined }),
            ...(lesson().exercises as Json[]).slice(1),
          ],
        }),
      ),
    ]);
    expect(formatIssue(issue)).toBe(
      '01-verb-to-be.json, ejercicio #1, campo translationEs: es obligatorio',
    );
  });

  it('valida cada order: palabras, answer y alsoAccepted', () => {
    const withExercise = (exercise: Json) =>
      lesson({
        exercises: [...(lesson().exercises as Json[]).slice(0, 9), exercise],
      });
    const cases: [Json, string][] = [
      [order({ words: ['is', 'she'] }), 'words'],
      [order({ words: ['is', 'she', 'very tired'] }), 'words'],
      [order({ answer: 'she is very tired' }), 'answer'],
      [order({ alsoAccepted: [] }), 'alsoAccepted'],
      [
        order({ alsoAccepted: ['is she tired', 'is she tired?'] }),
        'alsoAccepted[1]',
      ],
      [order({ alsoAccepted: ['she is tired'] }), 'alsoAccepted[0]'],
      [order({ alsoAccepted: ['she is'] }), 'alsoAccepted[0]'],
      [order({ explanationEs: ' ' }), 'explanationEs'],
      [order({ promptEs: '' }), 'promptEs'],
    ];
    for (const [exercise, field] of cases) {
      const issues = issuesOf([file(withExercise(exercise))]);
      expect(issues).toEqual([
        expect.objectContaining({ field, exercise: '#10' }),
      ]);
    }
  });

  it('acepta alsoAccepted con las mismas palabras en otro orden', () => {
    const [result] = validateGrammarContent([
      file(
        lesson({
          exercises: [
            ...(lesson().exercises as Json[]).slice(0, 9),
            order({
              words: ['study', 'pass', 'if', 'will', 'you', 'you'],
              answer: 'You will pass if you study.',
              alsoAccepted: ['If you study you will pass.'],
              explanationEs: 'El if puede ir al principio.',
            }),
          ],
        }),
      ),
    ]);
    expect(result.exercises[9]).toMatchObject({
      alsoAccepted: ['If you study you will pass.'],
      explanationEs: 'El if puede ir al principio.',
    });
  });

  it('formatIssue nombra el ejercicio', () => {
    expect(
      formatIssue({
        file: '01-verb-to-be.json',
        exercise: '#3',
        field: 'answer',
        message: 'debe ser una de las opciones',
      }),
    ).toBe(
      '01-verb-to-be.json, ejercicio #3, campo answer: debe ser una de las opciones',
    );
  });
});
