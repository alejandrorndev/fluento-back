import {
  type ContentFile,
  type ContentIssue,
  ContentValidationError,
  formatIssue,
  validateContent,
} from './content-validation.js';

function word(overrides: Record<string, unknown> = {}) {
  return {
    term: 'postpone',
    meaningEs: 'posponer',
    exampleEn: 'We had to {{postpone}} the meeting until Friday.',
    exampleEs: 'Tuvimos que posponer la reunión hasta el viernes.',
    partOfSpeech: 'verb',
    cefrLevel: 'B1',
    ...overrides,
  };
}

function topic(overrides: Record<string, unknown> = {}) {
  return {
    slug: 'meetings',
    name: 'Reuniones',
    category: 'work',
    words: [word()],
    ...overrides,
  };
}

function file(data: unknown, name = 'meetings.json'): ContentFile {
  return { file: name, data };
}

function issuesOf(files: ContentFile[]): ContentIssue[] {
  try {
    validateContent(files);
  } catch (error) {
    if (error instanceof ContentValidationError) {
      return error.issues;
    }
    throw error;
  }
  throw new Error('Se esperaba un ContentValidationError');
}

describe('validateContent', () => {
  it('devuelve los temas válidos con los textos recortados', () => {
    const topics = validateContent([
      file(
        topic({ name: ' Reuniones ', words: [word({ term: ' postpone ' })] }),
      ),
    ]);

    expect(topics).toEqual([
      {
        slug: 'meetings',
        name: 'Reuniones',
        category: 'work',
        words: [
          {
            term: 'postpone',
            meaningEs: 'posponer',
            exampleEn: 'We had to {{postpone}} the meeting until Friday.',
            exampleEs: 'Tuvimos que posponer la reunión hasta el viernes.',
            partOfSpeech: 'verb',
            cefrLevel: 'B1',
          },
        ],
      },
    ]);
  });

  it('rechaza una lista de archivos vacía', () => {
    expect(issuesOf([])).toEqual([
      expect.objectContaining({ message: 'no hay archivos de contenido' }),
    ]);
  });

  it('rechaza un archivo que no es un objeto', () => {
    expect(issuesOf([file([1, 2])])).toEqual([
      {
        file: 'meetings.json',
        field: '(archivo)',
        message: 'debe ser un objeto JSON',
      },
    ]);
  });

  describe('tema', () => {
    it.each(['slug', 'name'])('exige %s no vacío', (field) => {
      expect(issuesOf([file(topic({ [field]: '  ' }))])).toEqual([
        { file: 'meetings.json', field, message: 'es obligatorio' },
      ]);
    });

    it('exige slug en minúsculas con guiones', () => {
      expect(
        issuesOf([
          file(topic({ slug: 'Daily_Routine' }), 'Daily_Routine.json'),
        ]),
      ).toEqual([
        expect.objectContaining({
          field: 'slug',
          message: 'solo admite minúsculas, números y guiones',
        }),
      ]);
    });

    it('exige que slug coincida con el nombre del archivo', () => {
      expect(issuesOf([file(topic(), 'travel.json')])).toEqual([
        {
          file: 'travel.json',
          field: 'slug',
          message: 'debe coincidir con el nombre del archivo (travel.json)',
        },
      ]);
    });

    it('rechaza el slug my-words, reservado para las palabras propias', () => {
      expect(
        issuesOf([file(topic({ slug: 'my-words' }), 'my-words.json')]),
      ).toEqual([
        {
          file: 'my-words.json',
          field: 'slug',
          message: 'my-words está reservado para las palabras propias',
        },
      ]);
    });

    it('rechaza un slug repetido entre archivos', () => {
      const issues = issuesOf([
        file(topic({ words: [word({ term: 'a' })] })),
        file(topic({ words: [word({ term: 'b' })] })),
      ]);

      expect(issues).toEqual([
        {
          file: 'meetings.json',
          field: 'slug',
          message: 'ya está en meetings.json',
        },
      ]);
    });

    it('exige una categoría válida', () => {
      expect(issuesOf([file(topic({ category: 'hobbies' }))])).toEqual([
        {
          file: 'meetings.json',
          field: 'category',
          message: 'debe ser uno de: general, work',
        },
      ]);
    });

    it.each([[undefined], [[]], ['postpone']])(
      'exige una lista de palabras no vacía (%p)',
      (words) => {
        expect(issuesOf([file(topic({ words }))])).toEqual([
          {
            file: 'meetings.json',
            field: 'words',
            message: 'debe ser una lista con al menos una palabra',
          },
        ]);
      },
    );
  });

  describe('palabra', () => {
    it('rechaza una palabra que no es un objeto', () => {
      expect(issuesOf([file(topic({ words: ['postpone'] }))])).toEqual([
        {
          file: 'meetings.json',
          word: '#1',
          field: '(palabra)',
          message: 'debe ser un objeto',
        },
      ]);
    });

    it.each(['meaningEs', 'exampleEn', 'exampleEs'])(
      'exige %s no vacío y nombra archivo, palabra y campo',
      (field) => {
        expect(
          issuesOf([file(topic({ words: [word({ [field]: '' })] }))]),
        ).toEqual([
          {
            file: 'meetings.json',
            word: '"postpone"',
            field,
            message: 'es obligatorio',
          },
        ]);
      },
    );

    it('identifica por posición una palabra sin term', () => {
      const words = [word({ term: 'delay' }), word({ term: undefined })];

      expect(issuesOf([file(topic({ words }))])).toEqual([
        {
          file: 'meetings.json',
          word: '#2',
          field: 'term',
          message: 'es obligatorio',
        },
      ]);
    });

    it('exige un texto, no otro tipo', () => {
      expect(
        issuesOf([file(topic({ words: [word({ exampleEs: 42 })] }))]),
      ).toEqual([
        expect.objectContaining({
          field: 'exampleEs',
          message: 'es obligatorio',
        }),
      ]);
    });

    it.each([
      'We had to postpone the meeting.',
      'We {{had}} to {{postpone}} it.',
      'We had to {{}} it.',
    ])('exige exactamente un {{…}} en exampleEn: %s', (exampleEn) => {
      expect(issuesOf([file(topic({ words: [word({ exampleEn })] }))])).toEqual(
        [
          {
            file: 'meetings.json',
            word: '"postpone"',
            field: 'exampleEn',
            message: 'debe marcar la palabra con exactamente un {{…}}',
          },
        ],
      );
    });

    it('exige un partOfSpeech válido', () => {
      expect(
        issuesOf([file(topic({ words: [word({ partOfSpeech: 'pronoun' })] }))]),
      ).toEqual([
        {
          file: 'meetings.json',
          word: '"postpone"',
          field: 'partOfSpeech',
          message: 'debe ser uno de: noun, verb, adjective, adverb, phrase',
        },
      ]);
    });

    it('exige un cefrLevel válido', () => {
      expect(
        issuesOf([file(topic({ words: [word({ cefrLevel: 'b1' })] }))]),
      ).toEqual([
        {
          file: 'meetings.json',
          word: '"postpone"',
          field: 'cefrLevel',
          message: 'debe ser uno de: A1, A2, B1, B2, C1, C2',
        },
      ]);
    });

    it('rechaza un term repetido en el mismo archivo, sin distinguir mayúsculas', () => {
      const words = [word(), word({ term: 'Postpone' })];

      expect(issuesOf([file(topic({ words }))])).toEqual([
        {
          file: 'meetings.json',
          word: '"Postpone"',
          field: 'term',
          message: 'está repetido en este archivo',
        },
      ]);
    });

    it('rechaza un term repetido entre archivos, sin distinguir mayúsculas', () => {
      const issues = issuesOf([
        file(topic()),
        file(
          topic({
            slug: 'travel',
            category: 'general',
            words: [word({ term: 'POSTPONE' })],
          }),
          'travel.json',
        ),
      ]);

      expect(issues).toEqual([
        {
          file: 'travel.json',
          word: '"POSTPONE"',
          field: 'term',
          message: 'ya está en meetings.json',
        },
      ]);
    });
  });

  it('reúne todos los problemas de todos los archivos en un solo error', () => {
    const error = (() => {
      try {
        validateContent([
          file(topic({ category: 'x' })),
          file(
            topic({
              slug: 'travel',
              category: 'general',
              words: [word({ term: 'go', cefrLevel: 'Z9' })],
            }),
            'travel.json',
          ),
        ]);
      } catch (caught) {
        return caught as ContentValidationError;
      }
      throw new Error('Se esperaba un error');
    })();

    expect(error.issues).toHaveLength(2);
    expect(error.message).toContain('El contenido tiene 2 error(es):');
    expect(error.message).toContain(
      '- travel.json, palabra "go", campo cefrLevel: debe ser uno de: A1, A2, B1, B2, C1, C2',
    );
  });
});

describe('formatIssue', () => {
  it('nombra archivo y campo cuando el problema es del tema', () => {
    expect(
      formatIssue({
        file: 'meetings.json',
        field: 'name',
        message: 'es obligatorio',
      }),
    ).toBe('meetings.json, campo name: es obligatorio');
  });
});
