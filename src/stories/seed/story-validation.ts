import { CEFR_LEVELS, type CefrLevel } from '../../common/cefr-level.js';
import {
  PARTS_OF_SPEECH,
  type PartOfSpeech,
} from '../../content/content.enums.js';
import {
  checkGraph,
  pathRange,
  type Successors,
} from '../../content/graph-validation.js';
import {
  type ContentFile,
  type ContentIssue,
  ContentValidationError,
} from '../../content/seed/content-validation.js';
import { STORY_ENDING_TYPES, type StoryEndingType } from '../stories.enums.js';
import {
  isEndingNode,
  type SeedStory,
  type StoryDecisionOptionContent,
  type StoryNodeContent,
  type StoryNodes,
  type StoryQuestionContent,
} from '../stories.types.js';

/** Carpeta de las historias, relativa a la raíz del proyecto. */
export const DEFAULT_STORIES_DIR = 'content/stories';

/** Reglas de forma de una historia (spec fase 3, corte 11). */
export const STORY_CONTENT_RULES = {
  /** Finales por historia. */
  endings: { min: 2, max: 4 },
  /** Decisiones (nodos que no son finales) en cada camino de `start` a un final. */
  decisions: { min: 3, max: 6 },
  /** Preguntas mínimas en cada camino. */
  minQuestions: 2,
  /** Párrafos por nodo. */
  paragraphs: { min: 1, max: 3 },
  /** Opciones de una pregunta. */
  questionOptions: 4,
  /** Opciones de una decisión. */
  decisionOptions: { min: 2, max: 3 },
} as const;

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MARKER = /\{\{([^{}]*)\}\}/g;

type Json = Record<string, unknown>;
type Report = (field: string, message: string, node?: string) => void;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFilled(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** Nombre de archivo esperado: `03-the-lost-laptop.json`. */
export function storyFileName(order: number, slug: string): string {
  return `${String(order).padStart(2, '0')}-${slug}.json`;
}

/**
 * Problemas de los marcadores `{{palabra|traducción|tipo}}` de un párrafo:
 * cada marcador tiene tres partes no vacías, `tipo` es de `PARTS_OF_SPEECH`
 * y no quedan llaves sueltas. Vacío si está bien.
 */
export function markerProblems(paragraph: string): string[] {
  const problems: string[] = [];
  for (const [whole, inner] of paragraph.matchAll(MARKER)) {
    const parts = inner.split('|').map((part) => part.trim());
    if (parts.length !== 3 || parts.some((part) => part === '')) {
      problems.push(
        `el marcador ${whole} debe ser {{palabra|traducción|tipo}} con las tres partes`,
      );
    } else if (!PARTS_OF_SPEECH.includes(parts[2] as PartOfSpeech)) {
      problems.push(
        `el tipo del marcador ${whole} debe ser uno de: ${PARTS_OF_SPEECH.join(', ')}`,
      );
    }
  }
  if (/[{}]/.test(paragraph.replace(MARKER, ''))) {
    problems.push('tiene llaves sueltas fuera de un marcador {{…}}');
  }
  return problems;
}

/**
 * Valida las historias de `content/stories/` y las devuelve ordenadas por
 * `order`, con los textos recortados. Si hay problemas lanza
 * `ContentValidationError` con todos ellos.
 *
 * Reglas: archivo `NN-slug.json` con `order` igual a NN; `slug` y `order`
 * únicos; título, nivel, resumen y portada no vacíos; `start` existe. Cada
 * nodo tiene de 1 a 3 párrafos con marcadores bien formados. Un nodo que no
 * es final tiene una pregunta opcional (4 opciones distintas, `answer` entre
 * ellas y `explanationEs`) y una decisión (2 o 3 opciones con `textEn` y un
 * `next` que existe). Un final tiene `ending` con `id` único, `titleEs` y
 * `type` (`good`/`neutral`/`bad`), sin pregunta ni decisión. El grafo no tiene
 * ciclos, todo nodo se alcanza desde `start`, hay de 2 a 4 finales y cada
 * camino tiene de 3 a 6 decisiones y al menos 2 preguntas.
 */
export function validateStoryContent(files: ContentFile[]): SeedStory[] {
  if (files.length === 0) {
    throw new ContentValidationError([
      { file: '(ninguno)', field: 'archivos', message: 'no hay historias' },
    ]);
  }

  const issues: ContentIssue[] = [];
  const stories: SeedStory[] = [];
  const slugs = new Map<string, string>();
  const orders = new Map<number, string>();

  for (const { file, data } of files) {
    const fileIssues: ContentIssue[] = [];
    const report: Report = (field, message, node) =>
      fileIssues.push({ file, field, message, ...(node ? { node } : {}) });

    if (!isObject(data)) {
      report('(archivo)', 'debe ser un objeto JSON');
      issues.push(...fileIssues);
      continue;
    }

    const { slug, order, title, cefrLevel, summaryEs, cover } = data;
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
      if (validOrder && storyFileName(order, slug) !== file) {
        report(
          'slug',
          `el archivo debe llamarse ${storyFileName(order, slug)}`,
        );
      }
    }
    if (!isFilled(title)) report('title', 'es obligatorio');
    if (!CEFR_LEVELS.includes(cefrLevel as CefrLevel)) {
      report('cefrLevel', `debe ser uno de: ${CEFR_LEVELS.join(', ')}`);
    }
    if (!isFilled(summaryEs)) report('summaryEs', 'es obligatorio');
    if (!isFilled(cover)) report('cover', 'es obligatorio');
    const graph = validateGraph(data.start, data.nodes, report);

    if (fileIssues.length > 0) {
      issues.push(...fileIssues);
      continue;
    }
    stories.push({
      slug: (slug as string).trim(),
      order: order as number,
      title: (title as string).trim(),
      cefrLevel: cefrLevel as CefrLevel,
      summaryEs: (summaryEs as string).trim(),
      cover: (cover as string).trim(),
      startNode: graph!.start,
      nodes: graph!.nodes,
    });
  }

  if (issues.length > 0) {
    throw new ContentValidationError(issues);
  }
  return stories.sort((a, b) => a.order - b.order);
}

/** Nodos a los que lleva `node` (sin repetir). */
function successors(node: StoryNodeContent): string[] {
  return isEndingNode(node)
    ? []
    : [...new Set(node.decision.options.map((o) => o.next))];
}

function successorsIn(nodes: StoryNodes): Successors {
  return (id) => successors(nodes[id]);
}

/** Mínimo y máximo de decisiones en los caminos de `start` a un final. */
export function decisionRange(
  start: string,
  nodes: StoryNodes,
): { min: number; max: number } {
  return pathRange(start, successorsIn(nodes), (id) =>
    isEndingNode(nodes[id]) ? 0 : 1,
  );
}

/** Mínimo y máximo de preguntas en los caminos de `start` a un final. */
export function questionRange(
  start: string,
  nodes: StoryNodes,
): { min: number; max: number } {
  return pathRange(start, successorsIn(nodes), (id) => {
    const node = nodes[id];
    return !isEndingNode(node) && node.question ? 1 : 0;
  });
}

/**
 * Valida cada nodo y luego el grafo: sin ciclos, todo alcanzable desde
 * `start`, de 2 a 4 finales con `id` único, de 3 a 6 decisiones y al menos 2
 * preguntas por camino.
 */
function validateGraph(
  start: unknown,
  rawNodes: unknown,
  report: Report,
): { start: string; nodes: StoryNodes } | null {
  if (!isObject(rawNodes) || Object.keys(rawNodes).length === 0) {
    report('nodes', 'debe ser un objeto con al menos un nodo');
    return null;
  }
  const nodes: StoryNodes = {};
  let valid = true;
  for (const [id, raw] of Object.entries(rawNodes)) {
    const node = validateNode(id, raw, rawNodes, report);
    if (node) {
      nodes[id] = node;
    } else {
      valid = false;
    }
  }
  if (!isFilled(start)) {
    report('start', 'es obligatorio');
    return null;
  }
  if (!(start in rawNodes)) {
    report('start', `no existe el nodo ${start}`);
    return null;
  }
  if (!valid) return null;

  const endingIds = new Map<string, string>();
  for (const [id, node] of Object.entries(nodes)) {
    if (!isEndingNode(node)) continue;
    const other = endingIds.get(node.ending.id);
    if (other) {
      report('ending.id', `el final ${node.ending.id} ya está en ${other}`, id);
    } else {
      endingIds.set(node.ending.id, id);
    }
  }
  const endings = STORY_CONTENT_RULES.endings;
  if (endingIds.size < endings.min || endingIds.size > endings.max) {
    report(
      'nodes',
      `tiene ${endingIds.size} final(es): debe tener de ${endings.min} a ${endings.max}`,
    );
  }

  if (!checkGraph(start, Object.keys(nodes), successorsIn(nodes), report)) {
    return null;
  }

  const { min, max } = STORY_CONTENT_RULES.decisions;
  const decisions = decisionRange(start, nodes);
  if (decisions.min < min) {
    report(
      'nodes',
      `hay un camino de ${decisions.min} decisión(es): cada camino debe tener de ${min} a ${max}`,
    );
  }
  if (decisions.max > max) {
    report(
      'nodes',
      `hay un camino de ${decisions.max} decisiones: cada camino debe tener de ${min} a ${max}`,
    );
  }
  const minQuestions = STORY_CONTENT_RULES.minQuestions;
  const questions = questionRange(start, nodes);
  if (questions.min < minQuestions) {
    report(
      'nodes',
      `hay un camino con ${questions.min} pregunta(s): cada camino debe tener al menos ${minQuestions}`,
    );
  }
  return { start, nodes };
}

function validateNode(
  id: string,
  raw: unknown,
  allNodes: Json,
  report: Report,
): StoryNodeContent | null {
  if (!isObject(raw)) {
    report('(nodo)', 'debe ser un objeto', id);
    return null;
  }
  let valid = true;
  const problem = (field: string, message: string) => {
    valid = false;
    report(field, message, id);
  };

  const paragraphsEn = validateParagraphs(raw.paragraphsEn, problem);

  if (raw.ending !== undefined) {
    if (raw.question !== undefined) {
      problem('question', 'un final no tiene pregunta');
    }
    if (raw.decision !== undefined) {
      problem('decision', 'un final no tiene decisión');
    }
    const ending = raw.ending;
    if (!isObject(ending)) {
      problem('ending', 'debe ser un objeto con id, titleEs y type');
      return null;
    }
    if (!isFilled(ending.id)) problem('ending.id', 'es obligatorio');
    if (!isFilled(ending.titleEs)) problem('ending.titleEs', 'es obligatorio');
    if (!STORY_ENDING_TYPES.includes(ending.type as StoryEndingType)) {
      problem(
        'ending.type',
        `debe ser uno de: ${STORY_ENDING_TYPES.join(', ')}`,
      );
    }
    if (!valid || !paragraphsEn) return null;
    return {
      paragraphsEn,
      ending: {
        id: (ending.id as string).trim(),
        titleEs: (ending.titleEs as string).trim(),
        type: ending.type as StoryEndingType,
      },
    };
  }

  const question =
    raw.question === undefined || raw.question === null
      ? null
      : validateQuestion(raw.question, problem);
  const decision = validateDecision(raw.decision, allNodes, problem);
  if (!valid || !paragraphsEn || !decision) return null;
  return { paragraphsEn, question, decision };
}

function validateParagraphs(
  value: unknown,
  problem: (field: string, message: string) => void,
): string[] | null {
  const { min, max } = STORY_CONTENT_RULES.paragraphs;
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    problem('paragraphsEn', `debe tener de ${min} a ${max} párrafos`);
    return null;
  }
  let valid = true;
  value.forEach((paragraph: unknown, index) => {
    const field = `paragraphsEn[${index}]`;
    if (!isFilled(paragraph)) {
      problem(field, 'es obligatorio');
      valid = false;
      return;
    }
    for (const message of markerProblems(paragraph)) {
      problem(field, message);
      valid = false;
    }
  });
  return valid ? (value as string[]).map((p) => p.trim()) : null;
}

function validateQuestion(
  value: unknown,
  problem: (field: string, message: string) => void,
): StoryQuestionContent | null {
  if (!isObject(value)) {
    problem(
      'question',
      'debe ser un objeto con promptEn, options, answer y explanationEs',
    );
    return null;
  }
  let valid = true;
  const questionProblem = (key: string, message: string) => {
    valid = false;
    problem(`question.${key}`, message);
  };
  if (!isFilled(value.promptEn)) questionProblem('promptEn', 'es obligatorio');
  if (!isFilled(value.explanationEs)) {
    questionProblem('explanationEs', 'es obligatorio');
  }
  const count = STORY_CONTENT_RULES.questionOptions;
  const options = value.options;
  if (
    !Array.isArray(options) ||
    options.length !== count ||
    !options.every(isFilled)
  ) {
    questionProblem(
      'options',
      `debe tener ${count} opciones de texto no vacías`,
    );
  } else if (
    new Set(options.map((o: string) => o.trim())).size !== options.length
  ) {
    questionProblem('options', 'las opciones no deben repetirse');
  } else if (!isFilled(value.answer)) {
    questionProblem('answer', 'es obligatorio');
  } else if (
    !options.some((o: string) => o.trim() === (value.answer as string).trim())
  ) {
    questionProblem('answer', 'debe ser una de las opciones');
  }
  if (!valid) return null;
  return {
    promptEn: (value.promptEn as string).trim(),
    options: (options as string[]).map((o) => o.trim()),
    answer: (value.answer as string).trim(),
    explanationEs: (value.explanationEs as string).trim(),
  };
}

function validateDecision(
  value: unknown,
  allNodes: Json,
  problem: (field: string, message: string) => void,
): { promptEn: string; options: StoryDecisionOptionContent[] } | null {
  if (!isObject(value)) {
    problem(
      'decision',
      'un nodo que no es final debe tener una decisión con promptEn y options',
    );
    return null;
  }
  let valid = true;
  if (!isFilled(value.promptEn)) {
    problem('decision.promptEn', 'es obligatorio');
    valid = false;
  }
  const { min, max } = STORY_CONTENT_RULES.decisionOptions;
  if (
    !Array.isArray(value.options) ||
    value.options.length < min ||
    value.options.length > max
  ) {
    problem('decision.options', `debe tener de ${min} a ${max} opciones`);
    return null;
  }
  const options: StoryDecisionOptionContent[] = [];
  value.options.forEach((option: unknown, index) => {
    const field = `decision.options[${index}]`;
    if (!isObject(option)) {
      problem(field, 'debe ser un objeto');
      valid = false;
      return;
    }
    let optionValid = true;
    if (!isFilled(option.textEn)) {
      problem(`${field}.textEn`, 'es obligatorio');
      optionValid = false;
    }
    if (!isFilled(option.next)) {
      problem(`${field}.next`, 'es obligatorio');
      optionValid = false;
    } else if (!(option.next in allNodes)) {
      problem(`${field}.next`, `no existe el nodo ${option.next}`);
      optionValid = false;
    }
    if (!optionValid) {
      valid = false;
      return;
    }
    options.push({
      textEn: (option.textEn as string).trim(),
      next: option.next as string,
    });
  });
  if (!valid) return null;
  return { promptEn: (value.promptEn as string).trim(), options };
}
