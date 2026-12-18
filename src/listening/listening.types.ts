import type { ListeningItemType } from './listening.enums.js';

/** Una opción de un ítem `choose`: id opaco y el término en inglés. */
export interface ListeningOptionState {
  id: string;
  text: string;
  correct: boolean;
}

/** Respuesta guardada de un ítem. */
export interface ListeningAnswerState {
  /** Opción elegida (`choose`); null en un `dictation`. */
  optionId: string | null;
  /** Texto escrito (`dictation`, puede ser vacío); null en un `choose`. */
  text: string | null;
  correct: boolean;
  /** Dictado aceptado con pequeños errores (cuenta como correcto). */
  almost: boolean;
  /**
   * Dictado saltado con "No lo entendí" (texto vacío): no suma puntos ni cuenta
   * como fallo. Ausente en las respuestas guardadas antes de existir (= false).
   */
  skipped?: boolean;
  /** Puntos del ítem; se acreditan al responder (corte 5.1). */
  points: number;
}

/**
 * Un ítem de la sesión (columna `items` de `listening_sessions`). Guarda una
 * copia del término y su traducción para no depender de la palabra (una
 * palabra propia se puede borrar). Nunca se expone tal cual.
 */
export interface ListeningItemState {
  id: string;
  type: ListeningItemType;
  wordId: string;
  term: string;
  meaningEs: string;
  /** Lo que se reproduce con TTS; en un `dictation`, lo que hay que escribir. */
  audioText: string;
  /** Opciones barajadas de un `choose`; vacío en un `dictation`. */
  options: ListeningOptionState[];
  answer: ListeningAnswerState | null;
}

/** Lo que necesitan las reglas de una palabra. */
export interface ListeningWord {
  id: string;
  term: string;
  meaningEs: string;
  exampleEn: string | null;
  cefrLevel: string;
  topicId: string;
  /** `seed` o `user` (palabra propia). */
  source: string;
}

/** Una palabra empezada (fila de `user_words`). */
export interface StartedListeningWord {
  wordId: string;
  /** Su repaso está pendiente (`next_review_on <= hoy`). */
  due: boolean;
}
