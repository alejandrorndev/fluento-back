import type { CefrLevel } from '../common/cefr-level.js';

/** Tabla opcional de una lección: encabezados y filas del mismo largo. */
export interface GrammarTable {
  headers: string[];
  rows: string[][];
}

/** Ejemplo de una lección; `en` marca la parte clave con `{{…}}`. */
export interface GrammarExample {
  en: string;
  es: string;
}

/** Opción múltiple: completar el único `___` de `promptEn`. */
export interface GrammarChoiceContent {
  type: 'choice';
  promptEn: string;
  /** Exactamente 4 opciones distintas, con la respuesta entre ellas. */
  options: string[];
  answer: string;
  explanationEs: string;
  /** Traducción al español de la frase completa (con el hueco resuelto). */
  translationEs: string;
}

/** Ordenar palabras para armar la frase. */
export interface GrammarOrderContent {
  type: 'order';
  promptEs: string;
  words: string[];
  answer: string;
  /** Otros órdenes válidos de las mismas palabras. */
  alsoAccepted: string[];
  explanationEs: string | null;
}

export type GrammarExerciseContent = GrammarChoiceContent | GrammarOrderContent;

/** Explicación, tabla y ejemplos (columna `content` de `grammar_lessons`). */
export interface GrammarLessonBody {
  explanationEs: string[];
  table: GrammarTable | null;
  examples: GrammarExample[];
}

/** Una lección ya validada, lista para el seed. */
export interface SeedGrammarLesson {
  slug: string;
  order: number;
  title: string;
  cefrLevel: CefrLevel;
  summaryEs: string;
  content: GrammarLessonBody;
  exercises: GrammarExerciseContent[];
}

/** Lo que el usuario respondió en un ejercicio y si acertó. */
export interface GrammarExerciseOutcome {
  /** Texto de la opción elegida o frase armada. */
  answerGiven: string;
  correct: boolean;
}

/**
 * Ejercicio `choice` de un intento, guardado con la respuesta: nunca se
 * expone tal cual. `optionId` es opaco y propio del intento.
 */
export interface AttemptChoiceExercise {
  exerciseId: string;
  type: 'choice';
  promptEn: string;
  options: { optionId: string; text: string }[];
  answer: string;
  explanationEs: string;
  /**
   * Traducción al español de la frase completa. Los intentos creados antes
   * de que existiera no la traen en su JSON: se toma de la lección
   * (`withLessonTranslations`, por `promptEn` + `answer`) y, si la lección
   * cambió esa frase, queda null.
   */
  translationEs: string | null;
  /** null hasta que se responde el ejercicio. */
  outcome: GrammarExerciseOutcome | null;
}

/** Ejercicio `order` de un intento; las palabras ya van barajadas. */
export interface AttemptOrderExercise {
  exerciseId: string;
  type: 'order';
  promptEs: string;
  words: { wordId: string; text: string }[];
  answer: string;
  alsoAccepted: string[];
  explanationEs: string | null;
  outcome: GrammarExerciseOutcome | null;
}

export type AttemptExercise = AttemptChoiceExercise | AttemptOrderExercise;
