import { CEFR_LEVELS, type CefrLevel } from '../common/cefr-level.js';
import { gameConfig } from '../common/game.config.js';
import { type LevelState, levelWindow } from '../common/level-window.js';
import { type Random, shuffle } from '../study/exercise.rules.js';
import type { GrammarLessonStatus } from './grammar.enums.js';
import type {
  AttemptExercise,
  GrammarExerciseContent,
  GrammarExerciseOutcome,
} from './grammar.types.js';

/** Veces que se vuelve a barajar un `order` que salió ya resuelto. */
const MAX_RESHUFFLES = 10;

/**
 * Frase normalizada para comparar: minúsculas, espacios simples y sin
 * puntuación final (`.`, `?`, `!`).
 */
export function normalizeSentence(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s*[.?!]+$/, '')
    .toLowerCase();
}

/** Palabras de una frase normalizada. */
export function sentenceWords(text: string): string[] {
  const normalized = normalizeSentence(text);
  return normalized === '' ? [] : normalized.split(' ');
}

/** Mismas palabras, con sus repeticiones, sin importar el orden. */
export function sameWords(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const left = [...a].map((w) => w.toLowerCase()).sort();
  const right = [...b].map((w) => w.toLowerCase()).sort();
  return left.every((word, i) => word === right[i]);
}

/** Frases que valen como respuesta de un `order`, normalizadas. */
export function acceptedSentences(exercise: {
  answer: string;
  alsoAccepted: readonly string[];
}): Set<string> {
  return new Set(
    [exercise.answer, ...exercise.alsoAccepted].map(normalizeSentence),
  );
}

/** La frase armada coincide con la respuesta o con un orden aceptado. */
export function isOrderCorrect(
  sentence: string,
  exercise: { answer: string; alsoAccepted: readonly string[] },
): boolean {
  return acceptedSentences(exercise).has(normalizeSentence(sentence));
}

/**
 * Ejercicios de un intento a partir de los de la lección, en el mismo orden:
 * ids opacos nuevos, opciones de `choice` barajadas y palabras de `order`
 * barajadas (si salen ya en un orden aceptado, se vuelven a barajar unas
 * veces). Guardan la respuesta; nunca se exponen tal cual.
 */
export function buildAttemptExercises(
  exercises: readonly GrammarExerciseContent[],
  random: Random,
  newId: () => string,
): AttemptExercise[] {
  return exercises.map((exercise): AttemptExercise => {
    if (exercise.type === 'choice') {
      return {
        exerciseId: newId(),
        type: 'choice',
        promptEn: exercise.promptEn,
        options: shuffle(exercise.options, random).map((text) => ({
          optionId: newId(),
          text,
        })),
        answer: exercise.answer,
        explanationEs: exercise.explanationEs,
        translationEs: exercise.translationEs,
        outcome: null,
      };
    }
    const accepted = acceptedSentences(exercise);
    let words = shuffle(exercise.words, random);
    for (
      let tries = 0;
      tries < MAX_RESHUFFLES &&
      accepted.has(normalizeSentence(words.join(' ')));
      tries++
    ) {
      words = shuffle(exercise.words, random);
    }
    return {
      exerciseId: newId(),
      type: 'order',
      promptEs: exercise.promptEs,
      words: words.map((text) => ({ wordId: newId(), text })),
      answer: exercise.answer,
      alsoAccepted: [...exercise.alsoAccepted],
      explanationEs: exercise.explanationEs,
      outcome: null,
    };
  });
}

/** Algún `choice` del intento no trae `translationEs` (intento antiguo). */
export function lacksTranslations(
  exercises: readonly AttemptExercise[],
): boolean {
  return exercises.some(
    (exercise) => exercise.type === 'choice' && exercise.translationEs == null,
  );
}

/**
 * Rellena `translationEs` de los `choice` que no la traen (intentos creados
 * antes del campo) con la del ejercicio de la lección de igual `promptEn` y
 * `answer`; si no hay ninguno así (la lección cambió), queda null. No pisa
 * una traducción ya guardada ni toca los `order`. Devuelve un arreglo nuevo.
 */
export function withLessonTranslations(
  attemptExercises: readonly AttemptExercise[],
  lessonExercises: readonly GrammarExerciseContent[],
): AttemptExercise[] {
  if (!lacksTranslations(attemptExercises)) return [...attemptExercises];
  const byKey = new Map<string, string>();
  for (const exercise of lessonExercises) {
    if (exercise.type === 'choice') {
      byKey.set(
        JSON.stringify([exercise.promptEn, exercise.answer]),
        exercise.translationEs,
      );
    }
  }
  return attemptExercises.map((exercise): AttemptExercise => {
    if (exercise.type !== 'choice' || exercise.translationEs != null) {
      return exercise;
    }
    return {
      ...exercise,
      translationEs:
        byKey.get(JSON.stringify([exercise.promptEn, exercise.answer])) ?? null,
    };
  });
}

/** Respuesta a un ejercicio, tal como llega en el cuerpo del envío. */
export interface GrammarAnswerInput {
  exerciseId: string;
  optionId?: string;
  wordIds?: string[];
}

/** Problema de una respuesta: campo (`answers[i]…`) y mensaje. */
export interface AnswerProblem {
  field: string;
  message: string;
}

export type GradeResult =
  | { ok: true; outcomes: GrammarExerciseOutcome[] }
  | { ok: false; problems: AnswerProblem[] };

/**
 * Corrige el intento. Debe haber exactamente una respuesta por ejercicio: en
 * `choice`, `optionId` es una de sus opciones; en `order`, `wordIds` usa cada
 * palabra exactamente una vez. Si algo no cumple devuelve todos los problemas
 * y no corrige nada. Los resultados van en el orden de `exercises`.
 */
export function gradeAttempt(
  exercises: readonly AttemptExercise[],
  answers: readonly GrammarAnswerInput[],
): GradeResult {
  const problems: AnswerProblem[] = [];
  const byExercise = new Map<
    string,
    { answer: GrammarAnswerInput; index: number }
  >();
  const known = new Set(exercises.map((exercise) => exercise.exerciseId));

  answers.forEach((answer, index) => {
    const field = `answers[${index}].exerciseId`;
    if (!known.has(answer.exerciseId)) {
      problems.push({ field, message: 'no es un ejercicio del intento' });
    } else if (byExercise.has(answer.exerciseId)) {
      problems.push({ field, message: 'el ejercicio ya tiene una respuesta' });
    } else {
      byExercise.set(answer.exerciseId, { answer, index });
    }
  });

  const outcomes: GrammarExerciseOutcome[] = [];
  exercises.forEach((exercise, position) => {
    const entry = byExercise.get(exercise.exerciseId);
    if (!entry) {
      problems.push({
        field: 'answers',
        message: `falta la respuesta del ejercicio ${position + 1} (${exercise.exerciseId})`,
      });
      return;
    }
    const graded = gradeAnswer(
      exercise,
      entry.answer,
      `answers[${entry.index}].`,
    );
    if (graded.ok) {
      outcomes.push(graded.outcome);
    } else {
      problems.push(...graded.problems);
    }
  });

  return problems.length > 0 ? { ok: false, problems } : { ok: true, outcomes };
}

export type AnswerGradeResult =
  | { ok: true; outcome: GrammarExerciseOutcome }
  | { ok: false; problems: AnswerProblem[] };

/**
 * Corrige una respuesta de `exercise`: en `choice`, `optionId` es una de sus
 * opciones; en `order`, `wordIds` usa cada palabra exactamente una vez. Los
 * campos de los problemas llevan el prefijo `prefix` (p. ej. `answers[2].`).
 */
export function gradeAnswer(
  exercise: AttemptExercise,
  answer: GrammarAnswerInput,
  prefix = '',
): AnswerGradeResult {
  const problems: AnswerProblem[] = [];
  if (exercise.type === 'choice') {
    const field = `${prefix}optionId`;
    if (answer.wordIds !== undefined) {
      problems.push({
        field: `${prefix}wordIds`,
        message: 'no aplica a un ejercicio choice',
      });
    }
    const option = exercise.options.find(
      (candidate) => candidate.optionId === answer.optionId,
    );
    if (answer.optionId === undefined) {
      problems.push({
        field,
        message: 'es obligatorio en un ejercicio choice',
      });
    } else if (!option) {
      problems.push({ field, message: 'no es una opción del ejercicio' });
    }
    if (problems.length > 0 || !option) return { ok: false, problems };
    return {
      ok: true,
      outcome: {
        answerGiven: option.text,
        correct: option.text === exercise.answer,
      },
    };
  }

  const field = `${prefix}wordIds`;
  if (answer.optionId !== undefined) {
    problems.push({
      field: `${prefix}optionId`,
      message: 'no aplica a un ejercicio order',
    });
  }
  if (answer.wordIds === undefined) {
    problems.push({ field, message: 'es obligatorio en un ejercicio order' });
    return { ok: false, problems };
  }
  const texts = new Map(exercise.words.map((w) => [w.wordId, w.text]));
  const unique = new Set(answer.wordIds);
  if (
    answer.wordIds.length !== exercise.words.length ||
    unique.size !== answer.wordIds.length ||
    answer.wordIds.some((id) => !texts.has(id))
  ) {
    problems.push({
      field,
      message: 'debe usar cada palabra del ejercicio exactamente una vez',
    });
  }
  if (problems.length > 0) return { ok: false, problems };
  const sentence = answer.wordIds.map((id) => texts.get(id)!).join(' ');
  return {
    ok: true,
    outcome: {
      answerGiven: sentence,
      correct: isOrderCorrect(sentence, exercise),
    },
  };
}

/** Puntos de una respuesta: `pointsPerCorrect` si acertó. */
export function answerPoints(correct: boolean): number {
  return correct ? gameConfig.grammar.pointsPerCorrect : 0;
}

/** Bono al terminar un intento: solo la primera aprobación de la lección. */
export function finishBonus(firstPass: boolean): number {
  return firstPass ? gameConfig.grammar.firstPassBonus : 0;
}

/** Aprueba con `passPercent` % de aciertos o más. */
export function isPassed(score: number, total: number): boolean {
  return total > 0 && score * 100 >= gameConfig.grammar.passPercent * total;
}

/** Puntos de un intento: por acierto, más el bono si es la primera aprobación. */
export function grammarPoints(score: number, firstPass: boolean): number {
  const { pointsPerCorrect, firstPassBonus } = gameConfig.grammar;
  return score * pointsPerCorrect + (firstPass ? firstPassBonus : 0);
}

/** Estado de una lección en el camino del usuario (fase 7). */
export interface GrammarLessonState {
  /** `passed`, `available` o `locked` (secuencial o por nivel). */
  status: GrammarLessonStatus;
  /** Ventana de nivel de la lección respecto al nivel del usuario. */
  levelState: LevelState;
  /** Lección de un nivel inferior al del usuario: repaso opcional. */
  review: boolean;
}

/**
 * Estado de cada lección, en el orden dado (por `order`), según el nivel del
 * usuario (fase 7):
 *
 * - niveles inferiores al suyo: repaso (`review: true`), `available` o
 *   `passed`, sin orden y sin bloquear el avance;
 * - su nivel y el del reto (`challenge`): un solo tramo secuencial; la
 *   primera del tramo está abierta y cada una se abre al aprobar la anterior
 *   del tramo (así la primera del reto exige la última de su nivel, y si no
 *   hay lecciones de su nivel la primera del reto queda abierta);
 * - más arriba: `locked` por nivel (`levelState: 'locked'`).
 */
export function lessonStatuses(
  lessons: readonly { id: string; cefrLevel: CefrLevel }[],
  passedIds: ReadonlySet<string>,
  userLevel: CefrLevel,
): GrammarLessonState[] {
  const userRank = CEFR_LEVELS.indexOf(userLevel);
  // La primera del tramo está abierta; luego, si se aprobó la anterior.
  let previousPassed = true;
  return lessons.map((lesson): GrammarLessonState => {
    const levelState = levelWindow(userLevel, lesson.cefrLevel);
    const passed = passedIds.has(lesson.id);
    if (CEFR_LEVELS.indexOf(lesson.cefrLevel) < userRank) {
      return {
        status: passed ? 'passed' : 'available',
        levelState,
        review: true,
      };
    }
    if (levelState === 'locked') {
      return { status: 'locked', levelState, review: false };
    }
    const open = previousPassed;
    previousPassed = passed;
    return {
      status: passed ? 'passed' : open ? 'available' : 'locked',
      levelState,
      review: false,
    };
  });
}
