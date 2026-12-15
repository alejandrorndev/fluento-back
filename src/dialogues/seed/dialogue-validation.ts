import { CEFR_LEVELS, type CefrLevel } from '../../common/cefr-level.js';
import {
  type ContentFile,
  type ContentIssue,
  ContentValidationError,
} from '../../content/seed/content-validation.js';
import {
  DIALOGUE_CATEGORIES,
  DIALOGUE_CHOICE_QUALITIES,
  type DialogueCategory,
  type DialogueChoiceQuality,
} from '../dialogues.enums.js';
import type {
  DialogueCharacter,
  DialogueChoiceContent,
  DialogueNodeContent,
  DialogueNodes,
  SeedDialogue,
} from '../dialogues.types.js';

/** Carpeta de los diálogos, relativa a la raíz del proyecto. */
export const DEFAULT_DIALOGUES_DIR = 'content/dialogues';

/** Reglas de forma de un diálogo (spec fase 3, corte 10). */
export const DIALOGUE_CONTENT_RULES = {
  /** Opciones en cada nodo que no es final. */
  choices: 3,
  /** Turnos del usuario en cada camino de `start` a un final. */
  turns: { min: 4, max: 8 },
} as const;

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

type Json = Record<string, unknown>;
type Report = (field: string, message: string, node?: string) => void;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFilled(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** Nombre de archivo esperado: `07-job-interview-intro.json`. */
export function dialogueFileName(order: number, slug: string): string {
  return `${String(order).padStart(2, '0')}-${slug}.json`;
}

/**
 * Valida los diálogos de `content/dialogues/` y los devuelve ordenados por
 * `order`, con los textos recortados. Si hay problemas lanza
 * `ContentValidationError` con todos ellos.
 *
 * Reglas: archivo `NN-slug.json` con `order` igual a NN; `slug` y `order`
 * únicos; título, nivel, categoría (`work`/`daily`), resumen, objetivo y
 * personaje no vacíos; `start` existe; cada nodo que no es final tiene
 * `textEn`, `textEs` y exactamente 3 opciones (una `best`, las otras `ok` o
 * `wrong` con al menos una `wrong`), cada una con `textEn`, `feedbackEs` y un
 * `next` que existe; los finales tienen `textEn`, `textEs`, `"end": true` y
 * no tienen opciones. El grafo no tiene ciclos, todo nodo se alcanza desde
 * `start` y cada camino tiene de 4 a 8 turnos del usuario.
 */
export function validateDialogueContent(files: ContentFile[]): SeedDialogue[] {
  if (files.length === 0) {
    throw new ContentValidationError([
      { file: '(ninguno)', field: 'archivos', message: 'no hay diálogos' },
    ]);
  }

  const issues: ContentIssue[] = [];
  const dialogues: SeedDialogue[] = [];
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

    const { slug, order, title, cefrLevel, category, summaryEs, goalEs } = data;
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
      if (validOrder && dialogueFileName(order, slug) !== file) {
        report(
          'slug',
          `el archivo debe llamarse ${dialogueFileName(order, slug)}`,
        );
      }
    }
    if (!isFilled(title)) report('title', 'es obligatorio');
    if (!CEFR_LEVELS.includes(cefrLevel as CefrLevel)) {
      report('cefrLevel', `debe ser uno de: ${CEFR_LEVELS.join(', ')}`);
    }
    if (!DIALOGUE_CATEGORIES.includes(category as DialogueCategory)) {
      report('category', `debe ser uno de: ${DIALOGUE_CATEGORIES.join(', ')}`);
    }
    if (!isFilled(summaryEs)) report('summaryEs', 'es obligatorio');
    if (!isFilled(goalEs)) report('goalEs', 'es obligatorio');
    const character = validateCharacter(data.character, report);
    const graph = validateGraph(data.start, data.nodes, report);

    if (fileIssues.length > 0) {
      issues.push(...fileIssues);
      continue;
    }
    dialogues.push({
      slug: (slug as string).trim(),
      order: order as number,
      title: (title as string).trim(),
      cefrLevel: cefrLevel as CefrLevel,
      category: category as DialogueCategory,
      summaryEs: (summaryEs as string).trim(),
      goalEs: (goalEs as string).trim(),
      character: character!,
      startNode: graph!.start,
      nodes: graph!.nodes,
    });
  }

  if (issues.length > 0) {
    throw new ContentValidationError(issues);
  }
  return dialogues.sort((a, b) => a.order - b.order);
}

function validateCharacter(
  value: unknown,
  report: Report,
): DialogueCharacter | null {
  if (!isObject(value)) {
    report('character', 'debe ser un objeto con name, roleEs y avatar');
    return null;
  }
  let valid = true;
  for (const key of ['name', 'roleEs', 'avatar'] as const) {
    if (!isFilled(value[key])) {
      report(`character.${key}`, 'es obligatorio');
      valid = false;
    }
  }
  if (!valid) return null;
  return {
    name: (value.name as string).trim(),
    roleEs: (value.roleEs as string).trim(),
    avatar: (value.avatar as string).trim(),
  };
}

/**
 * Valida cada nodo y luego el grafo: `next` existentes, sin ciclos, todo
 * alcanzable desde `start` y de 4 a 8 turnos en cada camino.
 */
function validateGraph(
  start: unknown,
  rawNodes: unknown,
  report: Report,
): { start: string; nodes: DialogueNodes } | null {
  if (!isObject(rawNodes) || Object.keys(rawNodes).length === 0) {
    report('nodes', 'debe ser un objeto con al menos un nodo');
    return null;
  }
  const nodes: DialogueNodes = {};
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

  const cycle = findCycle(start, nodes);
  if (cycle) {
    report('next', `hay un ciclo: ${cycle.join(' → ')}`, cycle[0]);
    return null;
  }

  const reachable = reachableFrom(start, nodes);
  for (const id of Object.keys(nodes)) {
    if (!reachable.has(id)) {
      report('(nodo)', 'no se alcanza desde start', id);
    }
  }

  const { min, max } = DIALOGUE_CONTENT_RULES.turns;
  const range = turnRange(start, nodes);
  if (range.min < min) {
    report(
      'nodes',
      `hay un camino de ${range.min} turno(s): cada camino debe tener de ${min} a ${max}`,
    );
  }
  if (range.max > max) {
    report(
      'nodes',
      `hay un camino de ${range.max} turnos: cada camino debe tener de ${min} a ${max}`,
    );
  }
  return { start, nodes };
}

function validateNode(
  id: string,
  raw: unknown,
  allNodes: Json,
  report: Report,
): DialogueNodeContent | null {
  if (!isObject(raw)) {
    report('(nodo)', 'debe ser un objeto', id);
    return null;
  }
  let valid = true;
  const problem = (field: string, message: string) => {
    valid = false;
    report(field, message, id);
  };
  if (!isFilled(raw.textEn)) problem('textEn', 'es obligatorio');
  if (!isFilled(raw.textEs)) problem('textEs', 'es obligatorio');

  if (raw.end !== undefined && typeof raw.end !== 'boolean') {
    problem('end', 'si está, debe ser true o false');
    return null;
  }
  if (raw.end === true) {
    if (raw.choices !== undefined) {
      problem('choices', 'un nodo final no tiene opciones');
    }
    if (!valid) return null;
    return {
      textEn: (raw.textEn as string).trim(),
      textEs: (raw.textEs as string).trim(),
      end: true,
    };
  }

  const count = DIALOGUE_CONTENT_RULES.choices;
  if (!Array.isArray(raw.choices) || raw.choices.length !== count) {
    problem(
      'choices',
      `un nodo que no es final debe tener exactamente ${count} opciones`,
    );
    return null;
  }
  const choices: DialogueChoiceContent[] = [];
  raw.choices.forEach((choice: unknown, index) => {
    const field = `choices[${index}]`;
    if (!isObject(choice)) {
      problem(field, 'debe ser un objeto');
      return;
    }
    let choiceValid = true;
    const choiceProblem = (key: string, message: string) => {
      choiceValid = false;
      problem(`${field}.${key}`, message);
    };
    if (!isFilled(choice.textEn)) choiceProblem('textEn', 'es obligatorio');
    if (!isFilled(choice.feedbackEs)) {
      choiceProblem('feedbackEs', 'es obligatorio');
    }
    if (
      !DIALOGUE_CHOICE_QUALITIES.includes(
        choice.quality as DialogueChoiceQuality,
      )
    ) {
      choiceProblem(
        'quality',
        `debe ser uno de: ${DIALOGUE_CHOICE_QUALITIES.join(', ')}`,
      );
    }
    if (!isFilled(choice.next)) {
      choiceProblem('next', 'es obligatorio');
    } else if (!(choice.next in allNodes)) {
      choiceProblem('next', `no existe el nodo ${choice.next}`);
    }
    if (!choiceValid) return;
    choices.push({
      textEn: (choice.textEn as string).trim(),
      quality: choice.quality as DialogueChoiceQuality,
      feedbackEs: (choice.feedbackEs as string).trim(),
      next: choice.next as string,
    });
  });
  if (choices.length === count) {
    const best = choices.filter((c) => c.quality === 'best').length;
    const wrong = choices.filter((c) => c.quality === 'wrong').length;
    if (best !== 1) {
      problem(
        'choices',
        `debe tener exactamente una opción best (tiene ${best})`,
      );
    } else if (wrong < 1) {
      problem('choices', 'debe tener al menos una opción wrong');
    }
  }
  if (!valid) return null;
  return {
    textEn: (raw.textEn as string).trim(),
    textEs: (raw.textEs as string).trim(),
    end: false,
    choices,
  };
}

/** Nodos a los que lleva `node` (sin repetir). */
function successors(node: DialogueNodeContent): string[] {
  return node.end ? [] : [...new Set(node.choices.map((c) => c.next))];
}

/**
 * Un ciclo del grafo, como lista de nodos que vuelve al primero, o `null`.
 * Recorre desde `start` y luego desde los nodos que no alcanzó.
 */
export function findCycle(
  start: string,
  nodes: DialogueNodes,
): string[] | null {
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];

  const visit = (id: string): string[] | null => {
    state.set(id, 'visiting');
    stack.push(id);
    for (const next of successors(nodes[id])) {
      if (state.get(next) === 'visiting') {
        return [...stack.slice(stack.indexOf(next)), next];
      }
      if (!state.has(next)) {
        const cycle = visit(next);
        if (cycle) return cycle;
      }
    }
    stack.pop();
    state.set(id, 'done');
    return null;
  };

  for (const id of [start, ...Object.keys(nodes)]) {
    if (!state.has(id)) {
      const cycle = visit(id);
      if (cycle) return cycle;
    }
  }
  return null;
}

/** Nodos alcanzables desde `start`, incluido él. */
export function reachableFrom(
  start: string,
  nodes: DialogueNodes,
): Set<string> {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length > 0) {
    for (const next of successors(nodes[queue.shift()!])) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

/**
 * Mínimo y máximo de turnos del usuario (nodos con opciones) en los caminos
 * de `start` a un final. El grafo debe ser acíclico.
 */
export function turnRange(
  start: string,
  nodes: DialogueNodes,
): { min: number; max: number } {
  const memo = new Map<string, { min: number; max: number }>();
  const range = (id: string): { min: number; max: number } => {
    const known = memo.get(id);
    if (known) return known;
    const node = nodes[id];
    let result = { min: 0, max: 0 };
    if (!node.end) {
      const below = successors(node).map(range);
      result = {
        min: 1 + Math.min(...below.map((r) => r.min)),
        max: 1 + Math.max(...below.map((r) => r.max)),
      };
    }
    memo.set(id, result);
    return result;
  };
  return range(start);
}
