import {
  type ContentFile,
  type ContentIssue,
  ContentValidationError,
  formatIssue,
} from '../../content/seed/content-validation.js';
import {
  type LevelDistribution,
  placementConfig,
} from '../placement.config.js';
import {
  PLACEMENT_BLOCKS,
  PLACEMENT_FORMS,
  PLACEMENT_LEVELS,
  PLACEMENT_SKILLS,
  type PlacementBlock,
  type PlacementForm,
  type PlacementLevel,
  type PlacementSkill,
} from '../placement.enums.js';
import {
  PLACEMENT_FILES,
  validatePlacementContent,
} from './placement-validation.js';

type Json = Record<string, unknown>;

function words(count: number): string {
  return Array.from({ length: count }, (_, i) => `word${i + 1}`).join(' ');
}

function makeItem(
  id: string,
  level: PlacementLevel,
  skill: PlacementSkill,
  stage: 1 | 2,
  block: PlacementBlock | null,
  form: PlacementForm,
): Json {
  return {
    id,
    level,
    skill,
    stage,
    block,
    form,
    prompt:
      skill === 'grammar' ? 'She ___ to work every day.' : 'What does she do?',
    passage:
      skill === 'reading' ? 'Ana works in Medellín. She writes code.' : null,
    audioText:
      skill === 'listening'
        ? words(placementConfig.audioTextWords[level].min)
        : null,
    options: ['goes', 'go', 'going', 'is go'],
    answer: 'goes',
    profileRef: `EGP ${level} · present simple`,
    substituteFor: null,
  };
}

function itemsFile(
  stage: 1 | 2,
  block: PlacementBlock | null,
  form: PlacementForm,
): Json[] {
  const distribution: LevelDistribution =
    block === null
      ? placementConfig.distribution.stage1[form]
      : placementConfig.distribution.stage2[form][block];
  const prefix =
    block === null
      ? `s1${form.toLowerCase()}`
      : `s2${block[0]}${form.toLowerCase()}`;
  const items: Json[] = [];
  for (const level of PLACEMENT_LEVELS) {
    for (const skill of PLACEMENT_SKILLS) {
      const count: number = distribution[level]?.[skill] ?? 0;
      for (let n = 0; n < count; n++) {
        const id = `${prefix}-${String(items.length + 1).padStart(2, '0')}`;
        items.push(makeItem(id, level, skill, stage, block, form));
      }
    }
  }
  return items;
}

function substitutesOf(items: Json[]): Json[] {
  return items
    .filter((item) => item.skill === 'listening')
    .map((item) => ({
      ...item,
      id: `sub-${item.id as string}`,
      skill: 'reading',
      audioText: null,
      passage: 'Ana works in Medellín. She writes code.',
      substituteFor: item.id,
    }));
}

/** Un banco completo y válido: los 12 archivos del contrato. */
function validBank(): ContentFile[] {
  const files: ContentFile[] = [];
  const stage1 = PLACEMENT_FORMS.flatMap((form) => {
    const items = itemsFile(1, null, form);
    files.push({ file: `stage1-${form}.json`, data: { items } });
    return items;
  });
  const byBlock = PLACEMENT_BLOCKS.map((block) =>
    PLACEMENT_FORMS.flatMap((form) => {
      const items = itemsFile(2, block, form);
      files.push({ file: `stage2-${block}-${form}.json`, data: { items } });
      return items;
    }),
  );
  files.push({
    file: 'substitutes-stage1.json',
    data: { items: substitutesOf(stage1) },
  });
  PLACEMENT_BLOCKS.forEach((block, index) => {
    files.push({
      file: `substitutes-${block}.json`,
      data: { items: substitutesOf(byBlock[index]) },
    });
  });
  return files;
}

function itemsOf(files: ContentFile[], file: string): Json[] {
  return (files.find((f) => f.file === file)!.data as { items: Json[] }).items;
}

/** El banco válido con el ítem `index` de `file` cambiado. */
function withItem(file: string, index: number, overrides: Json): ContentFile[] {
  const files = validBank();
  const items = itemsOf(files, file);
  items[index] = { ...items[index], ...overrides };
  return files;
}

/** Problemas de validar `files`; falla si la validación pasa. */
function issuesOf(files: ContentFile[]): ContentIssue[] {
  try {
    validatePlacementContent(files);
  } catch (error) {
    expect(error).toBeInstanceOf(ContentValidationError);
    return (error as ContentValidationError).issues;
  }
  throw new Error('se esperaba un ContentValidationError');
}

function expectIssue(
  files: ContentFile[],
  expected: Partial<ContentIssue> & { field: string },
): void {
  expect(issuesOf(files)).toContainEqual(expect.objectContaining(expected));
}

describe('validatePlacementContent', () => {
  it('acepta un banco completo y devuelve 96 ítems + 16 sustitutos recortados', () => {
    const files = withItem('stage1-A.json', 0, {
      id: ' s1a-01 ',
      prompt: '  She ___ to work every day. ',
      options: [' goes', 'go ', 'going', 'is go'],
      answer: ' goes ',
      profileRef: ' EGP A1 ',
    });

    const items = validatePlacementContent(files);

    expect(items).toHaveLength(112);
    expect(items.filter((i) => i.substituteFor !== null)).toHaveLength(16);
    expect(items[0]).toEqual({
      id: 's1a-01',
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
    });
    expect(PLACEMENT_FILES).toHaveLength(12);
  });

  describe('archivos', () => {
    it('rechaza una lista vacía', () => {
      expect(fieldsOfAll([])).toEqual(['archivos']);
    });

    it('rechaza un archivo que no es del banco', () => {
      const files = [...validBank(), { file: 'extra.json', data: {} }];
      expectIssue(files, { file: 'extra.json', field: '(archivo)' });
    });

    it('reporta los archivos que faltan', () => {
      const files = validBank().filter((f) => f.file !== 'stage2-high-B.json');
      expectIssue(files, {
        file: 'stage2-high-B.json',
        field: '(archivo)',
        message: 'falta el archivo',
      });
    });

    it('exige un objeto con una lista items', () => {
      const files = validBank().map((f) =>
        f.file === 'stage1-A.json' ? { ...f, data: [] } : f,
      );
      expectIssue(files, { file: 'stage1-A.json', field: '(archivo)' });
    });

    it('rechaza un ítem que no es un objeto', () => {
      const files = validBank();
      itemsOf(files, 'stage1-A.json')[0] = 'hola' as unknown as Json;
      expectIssue(files, { field: '(ítem)', item: '#1' });
    });
  });

  describe('id', () => {
    it('es obligatorio', () => {
      expectIssue(withItem('stage1-A.json', 0, { id: ' ' }), {
        field: 'id',
        message: 'es obligatorio',
      });
    });

    it('sigue el formato del archivo', () => {
      expectIssue(withItem('stage2-low-B.json', 0, { id: 's2la-01' }), {
        file: 'stage2-low-B.json',
        field: 'id',
        message: 'debe tener el formato s2lb-NN',
      });
    });

    it('no se repite', () => {
      expectIssue(withItem('stage1-A.json', 1, { id: 's1a-01' }), {
        field: 'id',
        item: '#2 (s1a-01)',
        message: 'está repetido (ya está en este archivo)',
      });
    });
  });

  describe('nivel, habilidad, etapa, bloque y forma', () => {
    it('level debe ser A1–B2', () => {
      expectIssue(withItem('stage1-A.json', 0, { level: 'C1' }), {
        field: 'level',
      });
    });

    it('skill debe ser una habilidad del examen', () => {
      expectIssue(withItem('stage1-A.json', 0, { skill: 'writing' }), {
        field: 'skill',
      });
    });

    it('stage coincide con el archivo', () => {
      expectIssue(withItem('stage1-A.json', 0, { stage: 2 }), {
        field: 'stage',
        message: 'debe ser 1 en este archivo',
      });
    });

    it('block es null en la etapa 1', () => {
      expectIssue(withItem('stage1-A.json', 0, { block: 'low' }), {
        field: 'block',
        message: 'debe ser null en la etapa 1',
      });
    });

    it('block es obligatorio en la etapa 2', () => {
      expectIssue(withItem('stage2-low-A.json', 0, { block: null }), {
        field: 'block',
        message: 'es obligatorio en la etapa 2',
      });
    });

    it('block coincide con el archivo', () => {
      expectIssue(withItem('stage2-low-A.json', 0, { block: 'high' }), {
        field: 'block',
        message: 'debe ser low en este archivo',
      });
    });

    it('level está entre los niveles del bloque', () => {
      expectIssue(withItem('stage2-low-A.json', 0, { level: 'B1' }), {
        field: 'level',
        message: 'debe ser uno de los niveles del bloque low: A1, A2',
      });
    });

    it('form debe ser A o B', () => {
      expectIssue(withItem('stage1-A.json', 0, { form: 'C' }), {
        field: 'form',
      });
    });

    it('form coincide con el archivo', () => {
      expectIssue(withItem('stage1-A.json', 0, { form: 'B' }), {
        field: 'form',
        message: 'debe ser A en este archivo',
      });
    });

    it('los niveles van de menor a mayor', () => {
      const files = validBank();
      const items = itemsOf(files, 'stage1-A.json');
      [items[0], items[3]] = [items[3], items[0]];
      expectIssue(files, { file: 'stage1-A.json', field: 'level' });
    });
  });

  describe('prompt', () => {
    it('es obligatorio', () => {
      expectIssue(withItem('stage1-A.json', 1, { prompt: '' }), {
        field: 'prompt',
        message: 'es obligatorio',
      });
    });

    it.each(['She goes to work.', 'She ___ to ___.', 'She ____ to work.'])(
      'en grammar lleva exactamente un ___ (%s)',
      (prompt) => {
        expectIssue(withItem('stage1-A.json', 0, { prompt }), {
          field: 'prompt',
          message: 'debe tener exactamente un ___ en grammar',
        });
      },
    );
  });

  describe('opciones y respuesta', () => {
    it('son exactamente 4', () => {
      expectIssue(
        withItem('stage1-A.json', 0, { options: ['goes', 'go', 'going'] }),
        { field: 'options' },
      );
    });

    it('no se repiten sin contar mayúsculas ni espacios', () => {
      expectIssue(
        withItem('stage1-A.json', 0, {
          options: ['goes', ' Goes ', 'going', 'is go'],
        }),
        { field: 'options', message: 'no puede repetir opciones' },
      );
    });

    it('la respuesta es exactamente una de las opciones', () => {
      expectIssue(withItem('stage1-A.json', 0, { answer: 'Goes' }), {
        field: 'answer',
        message: 'debe ser exactamente una de las opciones',
      });
    });
  });

  describe('passage', () => {
    it('es obligatorio en reading', () => {
      // stage1-A: A2 reading es el #6.
      expectIssue(withItem('stage1-A.json', 5, { passage: null }), {
        field: 'passage',
        message: 'es obligatorio en reading',
      });
    });

    it('solo va en reading', () => {
      expectIssue(withItem('stage1-A.json', 0, { passage: 'Hola.' }), {
        field: 'passage',
      });
    });

    it('respeta el máximo de palabras del nivel', () => {
      expectIssue(withItem('stage1-A.json', 5, { passage: words(61) }), {
        field: 'passage',
        message: 'tiene 61 palabras (máximo 60 en A2)',
      });
    });
  });

  describe('audioText', () => {
    it('es obligatorio en listening', () => {
      // stage1-A: A1 listening es el #3.
      expectIssue(withItem('stage1-A.json', 2, { audioText: ' ' }), {
        field: 'audioText',
        message: 'es obligatorio en listening',
      });
    });

    it('solo va en listening', () => {
      expectIssue(withItem('stage1-A.json', 0, { audioText: words(6) }), {
        field: 'audioText',
      });
    });

    it.each([5, 11])('respeta el rango de palabras del nivel (%i)', (n) => {
      expectIssue(withItem('stage1-A.json', 2, { audioText: words(n) }), {
        field: 'audioText',
        message: `tiene ${n} palabras (de 6 a 10 en A1)`,
      });
    });
  });

  it('profileRef es obligatorio', () => {
    expectIssue(withItem('stage1-A.json', 0, { profileRef: ' ' }), {
      field: 'profileRef',
    });
  });

  it('substituteFor solo va en los sustitutos', () => {
    expectIssue(withItem('stage1-A.json', 0, { substituteFor: 's1a-03' }), {
      field: 'substituteFor',
      message: 'solo va en los sustitutos (debe ser null)',
    });
  });

  describe('distribución', () => {
    it('exige los conteos exactos por nivel y habilidad', () => {
      const issues = issuesOf(
        withItem('stage1-A.json', 0, { skill: 'vocabulary' }),
      );
      expect(issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            file: 'stage1-A.json',
            field: 'items',
            message: 'nivel A1, grammar: tiene 0 (deben ser 1)',
          }),
          expect.objectContaining({
            message: 'nivel A1, vocabulary: tiene 2 (deben ser 1)',
          }),
        ]),
      );
    });

    it('exige la alternancia de comprensión de la forma', () => {
      // stage1-A: A1 es de listening; con reading no cuadra.
      const issues = issuesOf(
        withItem('stage1-A.json', 2, {
          skill: 'reading',
          audioText: null,
          passage: 'Ana works. She codes.',
        }),
      );
      expect(issues).toContainEqual(
        expect.objectContaining({
          message: 'nivel A1, reading: tiene 1 (deben ser 0)',
        }),
      );
    });

    it('exige el total del archivo', () => {
      const files = validBank();
      itemsOf(files, 'stage2-medium-B.json').pop();
      expectIssue(files, {
        file: 'stage2-medium-B.json',
        field: 'items',
        message: 'nivel B1, listening: tiene 0 (deben ser 1)',
      });
    });
  });

  describe('sustitutos', () => {
    const SUBS = 'substitutes-stage1.json';

    it('substituteFor es obligatorio', () => {
      expectIssue(withItem(SUBS, 0, { substituteFor: null }), {
        file: SUBS,
        field: 'substituteFor',
        message: 'es obligatorio en los sustitutos',
      });
    });

    it('son de reading', () => {
      expectIssue(
        withItem(SUBS, 0, {
          skill: 'listening',
          passage: null,
          audioText: words(6),
        }),
        { field: 'skill', message: 'los sustitutos deben ser de reading' },
      );
    });

    it('el id tiene el formato sub-<id>', () => {
      expectIssue(withItem(SUBS, 0, { id: 'x-s1a-03' }), { field: 'id' });
    });

    it('apuntan a un ítem que existe', () => {
      expectIssue(
        withItem(SUBS, 0, { id: 'sub-s1a-99', substituteFor: 's1a-99' }),
        { field: 'substituteFor', message: 'no existe el ítem s1a-99' },
      );
    });

    it('apuntan a un ítem de listening', () => {
      expectIssue(
        withItem(SUBS, 0, { id: 'sub-s1a-01', substituteFor: 's1a-01' }),
        {
          field: 'substituteFor',
          message: 'debe apuntar a un ítem de listening (s1a-01 es de grammar)',
        },
      );
    });

    it.each([
      ['level', 'A2', 'A1'],
      ['form', 'B', 'A'],
    ])(
      'tienen el mismo %s que el ítem que sustituyen',
      (field, value, want) => {
        expectIssue(withItem(SUBS, 0, { [field]: value }), {
          field,
          message: `debe coincidir con el de s1a-03 (${want})`,
        });
      },
    );

    it('el id es sub- más el id sustituido', () => {
      expectIssue(withItem(SUBS, 0, { id: 'sub-s1a-04' }), {
        field: 'id',
        message: 'debe ser sub-s1a-03',
      });
    });

    it('hay uno solo por ítem de listening', () => {
      const files = validBank();
      const items = itemsOf(files, SUBS);
      items.push({ ...items[0], id: 'sub-s1a-99' });
      expectIssue(files, {
        field: 'substituteFor',
        message: 's1a-03 ya tiene sustituto (sub-s1a-03)',
      });
    });

    it('cada ítem de listening tiene su sustituto', () => {
      const files = validBank();
      itemsOf(files, 'substitutes-low.json').shift();
      expectIssue(files, {
        file: 'substitutes-low.json',
        field: 'substituteFor',
        message: 'falta el sustituto de s2la-06',
      });
    });
  });

  it('formatIssue nombra el ítem', () => {
    const [issue] = issuesOf(withItem('stage1-A.json', 0, { profileRef: '' }));
    expect(formatIssue(issue)).toBe(
      'stage1-A.json, ítem #1 (s1a-01), campo profileRef: es obligatorio',
    );
  });
});

function fieldsOfAll(files: ContentFile[]): string[] {
  return issuesOf(files).map((issue) => issue.field);
}
