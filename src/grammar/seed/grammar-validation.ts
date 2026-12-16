import { CEFR_LEVELS, type CefrLevel } from '../../common/cefr-level.js';
import { hasSingleMarker } from '../../content/example-text.js';
import {
  type ContentFile,
  type ContentIssue,
  ContentValidationError,
} from '../../content/seed/content-validation.js';
import {
  normalizeSentence,
  sameWords,
  sentenceWords,
} from '../grammar.rules.js';
import type {
  GrammarExample,
  GrammarExerciseContent,
  GrammarTable,
  SeedGrammarLesson,
} from '../grammar.types.js';

/** Carpeta de las lecciones de gramática, relativa a la raíz del proyecto. */
export const DEFAULT_GRAMMAR_DIR = 'content/grammar';

/** Reglas de forma de una lección (spec fase 2, corte 8). */
export const GRAMMAR_CONTENT_RULES = {
  paragraphs: { min: 2, max: 4, maxWords: 60 },
  examples: { min: 4, max: 6 },
  exercises: 10,
  choice: { min: 7, max: 8, options: 4 },
  order: { min: 2, max: 3, minWords: 3, maxWords: 8 },
} as const;

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const BLANK = '___';

type Json = Record<string, unknown>;
type Report = (field: string, message: string, exercise?: string) => void;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFilled(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isFilledList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isFilled);
}

/** Nombre de archivo esperado: `01-verb-to-be.json`. */
export function grammarFileName(order: number, slug: string): string {
  return `${String(order).padStart(2, '0')}-${slug}.json`;
}

/**
 * Valida las lecciones de `content/grammar/` y las devuelve ordenadas por
 * `order`, con los textos recortados. Si hay problemas lanza
 * `ContentValidationError` con todos ellos.
 *
 * Reglas: `slug` en minúsculas con guiones, único e igual al nombre del
 * archivo (`NN-slug.json`); `order` 1..N sin huecos ni repetidos; título,
 * resumen y nivel; 2–4 párrafos de explicación de ≤ 60 palabras; tabla
 * opcional con filas del largo de los encabezados; 4–6 ejemplos con
 * exactamente un `{{…}}`; 10 ejercicios: 7–8 `choice` (un solo `___`, 4
 * opciones distintas con la respuesta incluida, explicación y traducción de
 * la frase) y 2–3 `order`
 * (3–8 palabras; `answer` y cada `alsoAccepted` usan las mismas palabras, sin
 * contar mayúsculas ni la puntuación final, y no se repiten).
 */
export function validateGrammarContent(
  files: ContentFile[],
): SeedGrammarLesson[] {
  if (files.length === 0) {
    throw new ContentValidationError([
      {
        file: '(ninguno)',
        field: 'archivos',
        message: 'no hay lecciones de gramática',
      },
    ]);
  }

  const issues: ContentIssue[] = [];
  const lessons: SeedGrammarLesson[] = [];
  const slugs = new Map<string, string>();
  const orders = new Map<number, string>();

  for (const { file, data } of files) {
    const fileIssues: ContentIssue[] = [];
    const report: Report = (field, message, exercise) =>
      fileIssues.push({
        file,
        field,
        message,
        ...(exercise ? { exercise } : {}),
      });

    if (!isObject(data)) {
      report('(archivo)', 'debe ser un objeto JSON');
      issues.push(...fileIssues);
      continue;
    }

    const { slug, order, title, cefrLevel, summaryEs } = data;
    const validOrder =
      typeof order === 'number' && Number.isInteger(order) && order >= 1;
    if (!validOrder) {
      report('order', 'debe ser un entero mayor o igual a 1');
    } else if (orders.has(order)) {
      report('order', `ya está en ${orders.get(order)}`);
    } else {
      orders.set(order, file);
    }

    if (!isFilled(slug)) {
      report('slug', 'es obligatorio');
    } else if (!SLUG.test(slug)) {
      report('slug', 'solo admite minúsculas, números y guiones');
    } else if (slugs.has(slug)) {
      report('slug', `ya está en ${slugs.get(slug)}`);
    } else {
      slugs.set(slug, file);
      if (validOrder && grammarFileName(order, slug) !== file) {
        report(
          'slug',
          `el archivo debe llamarse ${grammarFileName(order, slug)}`,
        );
      }
    }
    if (!isFilled(title)) report('title', 'es obligatorio');
    if (!isFilled(summaryEs)) report('summaryEs', 'es obligatorio');
    if (!CEFR_LEVELS.includes(cefrLevel as CefrLevel)) {
      report('cefrLevel', `debe ser uno de: ${CEFR_LEVELS.join(', ')}`);
    }

    const explanationEs = validateParagraphs(data.explanationEs, report);
    const table = validateTable(data.table, report);
    const examples = validateExamples(data.examples, report);
    const exercises = validateExercises(data.exercises, report);

    if (fileIssues.length > 0) {
      issues.push(...fileIssues);
      continue;
    }
    lessons.push({
      slug: (slug as string).trim(),
      order: order as number,
      title: (title as string).trim(),
      cefrLevel: cefrLevel as CefrLevel,
      summaryEs: (summaryEs as string).trim(),
      content: { explanationEs, table, examples },
      exercises,
    });
  }

  const sorted = [...orders.keys()].sort((a, b) => a - b);
  sorted.forEach((value, index) => {
    if (value !== index + 1) {
      issues.push({
        file: orders.get(value)!,
        field: 'order',
        message: `los órdenes deben ir de 1 a ${files.length} sin huecos (falta ${index + 1})`,
      });
    }
  });

  if (issues.length > 0) {
    throw new ContentValidationError(issues);
  }
  return lessons.sort((a, b) => a.order - b.order);
}

function validateParagraphs(value: unknown, report: Report): string[] {
  const { min, max, maxWords } = GRAMMAR_CONTENT_RULES.paragraphs;
  if (!isFilledList(value) || value.length < min || value.length > max) {
    report(
      'explanationEs',
      `debe ser una lista de ${min} a ${max} párrafos no vacíos`,
    );
    return [];
  }
  value.forEach((paragraph, index) => {
    const words = paragraph.trim().split(/\s+/).length;
    if (words > maxWords) {
      report(
        `explanationEs[${index}]`,
        `tiene ${words} palabras (máximo ${maxWords})`,
      );
    }
  });
  return value.map((paragraph) => paragraph.trim());
}

function validateTable(value: unknown, report: Report): GrammarTable | null {
  if (value === undefined || value === null) return null;
  if (!isObject(value)) {
    report('table', 'debe ser un objeto con headers y rows');
    return null;
  }
  const { headers, rows } = value;
  if (!isFilledList(headers) || headers.length === 0) {
    report('table.headers', 'debe ser una lista de textos no vacía');
    return null;
  }
  if (
    !Array.isArray(rows) ||
    rows.length === 0 ||
    !rows.every((row) => isFilledList(row) && row.length === headers.length)
  ) {
    report(
      'table.rows',
      `debe ser una lista no vacía de filas de ${headers.length} textos`,
    );
    return null;
  }
  return {
    headers: headers.map((header) => header.trim()),
    rows: (rows as string[][]).map((row) => row.map((cell) => cell.trim())),
  };
}

function validateExamples(value: unknown, report: Report): GrammarExample[] {
  const { min, max } = GRAMMAR_CONTENT_RULES.examples;
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    report('examples', `debe ser una lista de ${min} a ${max} ejemplos`);
    return [];
  }
  const examples: GrammarExample[] = [];
  value.forEach((raw: unknown, index) => {
    const field = `examples[${index}]`;
    if (!isObject(raw) || !isFilled(raw.en) || !isFilled(raw.es)) {
      report(field, 'debe tener en y es no vacíos');
      return;
    }
    if (!hasSingleMarker(raw.en)) {
      report(
        `${field}.en`,
        'debe marcar la parte clave con exactamente un {{…}}',
      );
      return;
    }
    examples.push({ en: raw.en.trim(), es: raw.es.trim() });
  });
  return examples;
}

function validateExercises(
  value: unknown,
  report: Report,
): GrammarExerciseContent[] {
  const rules = GRAMMAR_CONTENT_RULES;
  if (!Array.isArray(value) || value.length !== rules.exercises) {
    report('exercises', `debe ser una lista de ${rules.exercises} ejercicios`);
    return [];
  }
  const exercises: GrammarExerciseContent[] = [];
  value.forEach((raw: unknown, index) => {
    const label = `#${index + 1}`;
    const fail = (field: string, message: string) =>
      report(field, message, label);
    if (!isObject(raw)) {
      fail('(ejercicio)', 'debe ser un objeto');
    } else if (raw.type === 'choice') {
      const exercise = validateChoice(raw, fail);
      if (exercise) exercises.push(exercise);
    } else if (raw.type === 'order') {
      const exercise = validateOrder(raw, fail);
      if (exercise) exercises.push(exercise);
    } else {
      fail('type', 'debe ser choice u order');
    }
  });

  const choices = value.filter(
    (e) => isObject(e) && e.type === 'choice',
  ).length;
  const orders = value.filter((e) => isObject(e) && e.type === 'order').length;
  if (choices < rules.choice.min || choices > rules.choice.max) {
    report(
      'exercises',
      `debe tener de ${rules.choice.min} a ${rules.choice.max} ejercicios choice (tiene ${choices})`,
    );
  }
  if (orders < rules.order.min || orders > rules.order.max) {
    report(
      'exercises',
      `debe tener de ${rules.order.min} a ${rules.order.max} ejercicios order (tiene ${orders})`,
    );
  }
  return exercises;
}

function validateChoice(
  raw: Json,
  fail: (field: string, message: string) => void,
): GrammarExerciseContent | null {
  let valid = true;
  const problem = (field: string, message: string) => {
    valid = false;
    fail(field, message);
  };
  const { options: count } = GRAMMAR_CONTENT_RULES.choice;

  if (!isFilled(raw.promptEn)) {
    problem('promptEn', 'es obligatorio');
  } else if (
    raw.promptEn.split(BLANK).length !== 2 ||
    raw.promptEn.includes(`${BLANK}_`)
  ) {
    problem('promptEn', `debe tener exactamente un ${BLANK}`);
  }
  if (!isFilled(raw.explanationEs)) problem('explanationEs', 'es obligatorio');
  if (!isFilled(raw.translationEs)) problem('translationEs', 'es obligatorio');
  if (!isFilledList(raw.options) || raw.options.length !== count) {
    problem('options', `debe ser una lista de ${count} textos no vacíos`);
  } else {
    const options = raw.options.map((option) => option.trim());
    if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) {
      problem('options', 'no puede repetir opciones');
    }
    if (!isFilled(raw.answer)) {
      problem('answer', 'es obligatorio');
    } else if (!options.includes(raw.answer.trim())) {
      problem('answer', 'debe ser una de las opciones');
    }
  }
  if (!valid) return null;
  return {
    type: 'choice',
    promptEn: (raw.promptEn as string).trim(),
    options: (raw.options as string[]).map((option) => option.trim()),
    answer: (raw.answer as string).trim(),
    explanationEs: (raw.explanationEs as string).trim(),
    translationEs: (raw.translationEs as string).trim(),
  };
}

function validateOrder(
  raw: Json,
  fail: (field: string, message: string) => void,
): GrammarExerciseContent | null {
  let valid = true;
  const problem = (field: string, message: string) => {
    valid = false;
    fail(field, message);
  };
  const { minWords, maxWords } = GRAMMAR_CONTENT_RULES.order;

  if (!isFilled(raw.promptEs)) problem('promptEs', 'es obligatorio');
  if (raw.explanationEs !== undefined && !isFilled(raw.explanationEs)) {
    problem('explanationEs', 'si está, no puede estar vacío');
  }
  const words = raw.words;
  if (
    !isFilledList(words) ||
    words.length < minWords ||
    words.length > maxWords ||
    words.some((word) => /\s/.test(word.trim()))
  ) {
    problem(
      'words',
      `debe ser una lista de ${minWords} a ${maxWords} palabras sueltas`,
    );
    return null;
  }
  const tiles = words.map((word) => word.trim());
  if (!isFilled(raw.answer)) {
    problem('answer', 'es obligatorio');
  } else if (!sameWords(sentenceWords(raw.answer), tiles)) {
    problem('answer', 'debe usar exactamente las palabras de words');
  }

  const alsoAccepted: string[] = [];
  if (raw.alsoAccepted !== undefined) {
    if (!isFilledList(raw.alsoAccepted) || raw.alsoAccepted.length === 0) {
      problem('alsoAccepted', 'si está, debe ser una lista de frases no vacía');
    } else {
      const seen = new Set(
        isFilled(raw.answer) ? [normalizeSentence(raw.answer)] : [],
      );
      raw.alsoAccepted.forEach((sentence, index) => {
        const field = `alsoAccepted[${index}]`;
        if (!sameWords(sentenceWords(sentence), tiles)) {
          problem(field, 'debe usar exactamente las palabras de words');
        } else if (seen.has(normalizeSentence(sentence))) {
          problem(field, 'repite answer u otro orden aceptado');
        } else {
          seen.add(normalizeSentence(sentence));
          alsoAccepted.push(sentence.trim());
        }
      });
    }
  }
  if (!valid) return null;
  return {
    type: 'order',
    promptEs: (raw.promptEs as string).trim(),
    words: tiles,
    answer: (raw.answer as string).trim(),
    alsoAccepted,
    explanationEs: isFilled(raw.explanationEs)
      ? raw.explanationEs.trim()
      : null,
  };
}
