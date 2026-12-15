import type { CefrLevel } from '../common/cefr-level.js';
import type { StoryEndingType } from './stories.enums.js';

/** Pregunta de comprensión: 4 opciones y `answer` es una de ellas. */
export interface StoryQuestionContent {
  promptEn: string;
  options: string[];
  answer: string;
  /** Por qué esa es la respuesta, en español. */
  explanationEs: string;
}

/** Una opción de la decisión y el nodo al que lleva. */
export interface StoryDecisionOptionContent {
  textEn: string;
  next: string;
}

/** Decisión del nodo: 2 o 3 opciones. */
export interface StoryDecisionContent {
  promptEn: string;
  options: StoryDecisionOptionContent[];
}

/** Final de la historia. `id` es único en la historia. */
export interface StoryEndingContent {
  id: string;
  titleEs: string;
  type: StoryEndingType;
}

/**
 * Nodo que no es final: párrafos con marcadores `{{palabra|traducción|tipo}}`,
 * una pregunta opcional y una decisión.
 */
export interface StoryPassageNodeContent {
  paragraphsEn: string[];
  question: StoryQuestionContent | null;
  decision: StoryDecisionContent;
}

/** Nodo final: párrafos y el final. */
export interface StoryEndingNodeContent {
  paragraphsEn: string[];
  ending: StoryEndingContent;
}

export type StoryNodeContent = StoryPassageNodeContent | StoryEndingNodeContent;

/** Nodos de una historia por id (columna `nodes` de `stories`). */
export type StoryNodes = Record<string, StoryNodeContent>;

/** `true` si el nodo es un final. */
export function isEndingNode(
  node: StoryNodeContent,
): node is StoryEndingNodeContent {
  return 'ending' in node;
}

/** Los finales de la historia. */
export function endingsOf(nodes: StoryNodes): StoryEndingContent[] {
  return Object.values(nodes)
    .filter(isEndingNode)
    .map((node) => node.ending);
}

/** Una historia ya validada, lista para el seed. */
export interface SeedStory {
  slug: string;
  order: number;
  title: string;
  cefrLevel: CefrLevel;
  summaryEs: string;
  /** Emoji de portada. */
  cover: string;
  startNode: string;
  nodes: StoryNodes;
}

/**
 * Opción mostrada en una lectura: id opaco, propio de la lectura y del nodo,
 * y la posición de la opción en el contenido. Se guardan en el orden barajado
 * en que se muestran.
 */
export interface StoryRunOption {
  id: string;
  optionIndex: number;
}

/** Ids opacos del nodo actual (columna `options` de `story_runs`). */
export interface StoryRunOptions {
  /** Opciones de la pregunta; vacío si el nodo no tiene pregunta. */
  question: StoryRunOption[];
  /** Opciones de la decisión; vacío en un final o si la lectura terminó. */
  decision: StoryRunOption[];
}
