import { CEFR_LEVELS, type CefrLevel } from '../../common/cefr-level.js';
import {
  PARTS_OF_SPEECH,
  type PartOfSpeech,
  TOPIC_CATEGORIES,
  type TopicCategory,
} from '../content.enums.js';
import { hasSingleMarker } from '../example-text.js';
import { MY_WORDS_TOPIC } from '../my-words.rules.js';

/** Un archivo de `content/seed/` ya leído, antes de validarlo. */
export interface ContentFile {
  /** Nombre del archivo, p. ej. `meetings.json`. */
  file: string;
  data: unknown;
}

export interface SeedWord {
  term: string;
  meaningEs: string;
  exampleEn: string;
  exampleEs: string;
  partOfSpeech: PartOfSpeech;
  cefrLevel: CefrLevel;
}

export interface SeedTopic {
  slug: string;
  name: string;
  category: TopicCategory;
  words: SeedWord[];
}

/** Un problema del contenido: archivo, palabra (si aplica) y campo. */
export interface ContentIssue {
  file: string;
  /** `term` de la palabra, o `#n` (desde 1) si la palabra no tiene `term`. */
  word?: string;
  /** Ejercicio de una lección de gramática, `#n` (desde 1). */
  exercise?: string;
  /** Nodo de un diálogo, por su id. */
  node?: string;
  /** Ítem del examen de nivel: `#n` (desde 1) y su `id` si lo tiene. */
  item?: string;
  field: string;
  message: string;
}

export function formatIssue(issue: ContentIssue): string {
  const word = issue.word ? `, palabra ${issue.word}` : '';
  const exercise = issue.exercise ? `, ejercicio ${issue.exercise}` : '';
  const node = issue.node ? `, nodo ${issue.node}` : '';
  const item = issue.item ? `, ítem ${issue.item}` : '';
  return `${issue.file}${word}${exercise}${node}${item}, campo ${issue.field}: ${issue.message}`;
}

/** El contenido no es válido; `issues` trae todos los problemas encontrados. */
export class ContentValidationError extends Error {
  constructor(readonly issues: ContentIssue[]) {
    super(
      [
        `El contenido tiene ${issues.length} error(es):`,
        ...issues.map((issue) => `- ${formatIssue(issue)}`),
      ].join('\n'),
    );
    this.name = 'ContentValidationError';
  }
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const WORD_TEXT_FIELDS = [
  'term',
  'meaningEs',
  'exampleEn',
  'exampleEs',
] as const;

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFilled(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function list(values: readonly string[]): string {
  return values.join(', ');
}

/**
 * Valida todos los archivos de contenido y devuelve los temas listos para el
 * seed (con los textos sin espacios sobrantes). Si hay algún problema lanza
 * `ContentValidationError` con todos ellos, para corregirlos de una vez.
 *
 * Reglas: campos obligatorios y no vacíos; `slug` en minúsculas con guiones e
 * igual al nombre del archivo; `category`, `partOfSpeech` y `cefrLevel`
 * válidos; exactamente un `{{…}}` en `exampleEn`; `my-words` reservado (es
 * el tema de las palabras propias); ningún `slug` repetido y
 * ningún `term` repetido en el mismo archivo ni entre archivos (sin distinguir
 * mayúsculas).
 */
export function validateContent(files: ContentFile[]): SeedTopic[] {
  const issues: ContentIssue[] = [];
  const topics: SeedTopic[] = [];
  const slugs = new Map<string, string>();
  const terms = new Map<string, string>();

  if (files.length === 0) {
    throw new ContentValidationError([
      {
        file: '(ninguno)',
        field: 'archivos',
        message: 'no hay archivos de contenido',
      },
    ]);
  }

  for (const { file, data } of files) {
    const fileIssues: ContentIssue[] = [];
    const report = (field: string, message: string, word?: string) =>
      fileIssues.push({ file, field, message, ...(word ? { word } : {}) });

    if (!isObject(data)) {
      report('(archivo)', 'debe ser un objeto JSON');
      issues.push(...fileIssues);
      continue;
    }

    const { slug, name, category, words } = data;
    if (!isFilled(slug)) {
      report('slug', 'es obligatorio');
    } else if (!SLUG.test(slug)) {
      report('slug', 'solo admite minúsculas, números y guiones');
    } else if (slug === MY_WORDS_TOPIC.slug) {
      report('slug', `${slug} está reservado para las palabras propias`);
    } else if (`${slug}.json` !== file) {
      report('slug', `debe coincidir con el nombre del archivo (${file})`);
    } else if (slugs.has(slug)) {
      report('slug', `ya está en ${slugs.get(slug)}`);
    } else {
      slugs.set(slug, file);
    }
    if (!isFilled(name)) {
      report('name', 'es obligatorio');
    }
    if (!TOPIC_CATEGORIES.includes(category as TopicCategory)) {
      report('category', `debe ser uno de: ${list(TOPIC_CATEGORIES)}`);
    }

    const seedWords: SeedWord[] = [];
    if (!Array.isArray(words) || words.length === 0) {
      report('words', 'debe ser una lista con al menos una palabra');
    } else {
      const termsInFile = new Set<string>();
      words.forEach((raw: unknown, index) => {
        const word = validateWord(raw, index, report);
        if (!word) {
          return;
        }
        const key = word.term.toLowerCase();
        const label = `"${word.term}"`;
        if (termsInFile.has(key)) {
          report('term', 'está repetido en este archivo', label);
        } else if (terms.has(key)) {
          report('term', `ya está en ${terms.get(key)}`, label);
        } else {
          termsInFile.add(key);
          seedWords.push(word);
        }
      });
      for (const key of termsInFile) {
        terms.set(key, file);
      }
    }

    if (fileIssues.length > 0) {
      issues.push(...fileIssues);
    } else {
      topics.push({
        slug: (slug as string).trim(),
        name: (name as string).trim(),
        category: category as TopicCategory,
        words: seedWords,
      });
    }
  }

  if (issues.length > 0) {
    throw new ContentValidationError(issues);
  }
  return topics;
}

/** Valida una palabra; reporta sus problemas y devuelve `null` si tiene alguno. */
function validateWord(
  raw: unknown,
  index: number,
  report: (field: string, message: string, word?: string) => void,
): SeedWord | null {
  const fallbackLabel = `#${index + 1}`;
  if (!isObject(raw)) {
    report('(palabra)', 'debe ser un objeto', fallbackLabel);
    return null;
  }
  const label = isFilled(raw.term) ? `"${raw.term.trim()}"` : fallbackLabel;
  let valid = true;
  const fail = (field: string, message: string) => {
    valid = false;
    report(field, message, label);
  };

  for (const field of WORD_TEXT_FIELDS) {
    if (!isFilled(raw[field])) {
      fail(field, 'es obligatorio');
    }
  }
  if (isFilled(raw.exampleEn) && !hasSingleMarker(raw.exampleEn)) {
    fail('exampleEn', 'debe marcar la palabra con exactamente un {{…}}');
  }
  if (!PARTS_OF_SPEECH.includes(raw.partOfSpeech as PartOfSpeech)) {
    fail('partOfSpeech', `debe ser uno de: ${list(PARTS_OF_SPEECH)}`);
  }
  if (!CEFR_LEVELS.includes(raw.cefrLevel as CefrLevel)) {
    fail('cefrLevel', `debe ser uno de: ${list(CEFR_LEVELS)}`);
  }
  if (!valid) {
    return null;
  }

  return {
    term: (raw.term as string).trim(),
    meaningEs: (raw.meaningEs as string).trim(),
    exampleEn: (raw.exampleEn as string).trim(),
    exampleEs: (raw.exampleEs as string).trim(),
    partOfSpeech: raw.partOfSpeech as PartOfSpeech,
    cefrLevel: raw.cefrLevel as CefrLevel,
  };
}
