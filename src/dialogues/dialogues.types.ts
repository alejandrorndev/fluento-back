import type { CefrLevel } from '../common/cefr-level.js';
import type {
  DialogueCategory,
  DialogueChoiceQuality,
} from './dialogues.enums.js';

/** Personaje con el que se conversa. */
export interface DialogueCharacter {
  name: string;
  roleEs: string;
  /** Emoji del personaje. */
  avatar: string;
}

/** Una opción del usuario, con su calidad y la reacción a la que lleva. */
export interface DialogueChoiceContent {
  textEn: string;
  quality: DialogueChoiceQuality;
  /** Por qué es (o no) una buena respuesta, en español. */
  feedbackEs: string;
  /** Id del nodo al que lleva. */
  next: string;
}

/** Nodo en el que habla el personaje y el usuario elige entre 3 opciones. */
export interface DialogueTurnNodeContent {
  textEn: string;
  textEs: string;
  end: false;
  choices: DialogueChoiceContent[];
}

/** Nodo final: el personaje cierra la conversación. */
export interface DialogueEndNodeContent {
  textEn: string;
  textEs: string;
  end: true;
}

export type DialogueNodeContent =
  DialogueTurnNodeContent | DialogueEndNodeContent;

/** Nodos de un diálogo por id (columna `nodes` de `dialogues`). */
export type DialogueNodes = Record<string, DialogueNodeContent>;

/** Un diálogo ya validado, listo para el seed. */
export interface SeedDialogue {
  slug: string;
  order: number;
  title: string;
  cefrLevel: CefrLevel;
  category: DialogueCategory;
  summaryEs: string;
  goalEs: string;
  character: DialogueCharacter;
  startNode: string;
  nodes: DialogueNodes;
}

/**
 * Opción del nodo actual de una partida: id opaco, propio de la partida y
 * del turno, y la posición de la opción en el contenido. Se guardan en el
 * orden barajado en que se muestran.
 */
export interface DialogueRunOption {
  id: string;
  choiceIndex: number;
}

/** Un turno jugado (columna `turns` de `dialogue_runs`). */
export interface DialogueRunTurn {
  nodeId: string;
  choiceIndex: number;
  /** Texto de la opción elegida. */
  textEn: string;
  quality: DialogueChoiceQuality;
  points: number;
}
