import { gameConfig } from '../common/game.config.js';
import { stripMarkers } from '../content/example-text.js';
import { Word } from '../content/word.entity.js';
import { levelForPoints } from '../gamification/level.rules.js';
import type { CompletionOutcome } from '../gamification/stats.rules.js';
import type { ProgressUpdateDto } from '../progress-award/dto/progress-update.dto.js';
import type { Attempt } from './attempt.entity.js';
import type {
  ExerciseDto,
  ExerciseResultDto,
  SessionProgressDto,
  SessionSummaryDto,
  StudySessionDto,
} from './dto/study-session.dto.js';
import {
  blankExample,
  expectedWrittenAnswer,
  writeInstruction,
} from './exercise.rules.js';
import { choiceHint, needsHint, writeHint } from './hint.rules.js';
import type { PlanItem } from './session-plan.js';
import type { StudySession } from './study-session.entity.js';

/** Palabras por id: las del plan y sus opciones que siguen existiendo. */
export type WordsById = ReadonlyMap<string, Word>;

/** `user_words.wrongCount` por id de palabra; falta si la palabra es nueva. */
export type WrongCountsByWord = ReadonlyMap<string, number>;

const NO_WRONG_COUNTS: WrongCountsByWord = new Map();

/** Texto con que se muestra una palabra propia que se borró. */
export const DELETED_WORD_TEXT = '(palabra borrada)';

/**
 * Palabra del plan. Una palabra propia borrada después de completar la sesión
 * ya no existe (borrarla con una sesión abierta que la use está prohibido):
 * para que la sesión se siga pudiendo leer, se muestra como
 * `DELETED_WORD_TEXT`, sin ejemplo.
 */
function wordOf(words: WordsById, id: string): Word {
  return (
    words.get(id) ??
    Object.assign(new Word(), {
      id,
      term: DELETED_WORD_TEXT,
      meaningEs: DELETED_WORD_TEXT,
      exampleEn: null,
      exampleEs: null,
      partOfSpeech: 'noun',
      cefrLevel: 'A1',
      source: 'user' as const,
    })
  );
}

/** Frase de ejemplo para mostrar (sin marcas), o `null` si no tiene. */
function shownExample(word: Word): string | null {
  return word.exampleEn === null ? null : stripMarkers(word.exampleEn);
}

/** Ids de todas las palabras que aparecen en el plan (objetivo y opciones). */
export function planWordIds(plan: readonly PlanItem[]): string[] {
  const ids = new Set<string>();
  for (const item of plan) {
    ids.add(item.wordId);
    item.options?.forEach((option) => ids.add(option.wordId));
  }
  return [...ids];
}

/** Respuesta correcta para mostrar: el significado o el texto esperado. */
export function correctAnswerFor(item: PlanItem, word: Word): string {
  return item.type === 'choice' ? word.meaningEs : expectedWrittenAnswer(word);
}

/** Resultado de un ejercicio a partir de su intento guardado. */
export function toExerciseResult(
  item: PlanItem,
  word: Word,
  attempt: Attempt,
): ExerciseResultDto {
  return {
    exerciseId: item.exerciseId,
    isCorrect: attempt.isCorrect,
    answerGiven: attempt.answerGiven,
    correctAnswer: correctAnswerFor(item, word),
    word: {
      id: word.id,
      term: word.term,
      meaningEs: word.meaningEs,
      exampleEn: shownExample(word),
      exampleEs: word.exampleEs,
    },
    points: {
      base: attempt.points - attempt.streakBonus,
      streakBonus: attempt.streakBonus,
      total: attempt.points,
    },
    review:
      attempt.newBox === null || attempt.nextReviewOn === null
        ? null
        : {
            previousBox: attempt.previousBox,
            newBox: attempt.newBox,
            nextReviewOn: attempt.nextReviewOn,
          },
  };
}

/**
 * Un ejercicio tal como lo ve el front. Sin `attempt` no incluye nada que
 * revele la respuesta (salvo la tarjeta de presentación de una palabra nueva,
 * que la muestra a propósito). `hint` se calcula aquí desde el ejercicio y la
 * palabra (ver `hint.rules.ts`) y `needsHint` desde `wrongCounts`.
 */
export function toExerciseDto(
  item: PlanItem,
  words: WordsById,
  attempt?: Attempt,
  wrongCounts: WrongCountsByWord = NO_WRONG_COUNTS,
): ExerciseDto {
  const word = wordOf(words, item.wordId);
  const tail = {
    presentation:
      item.isNew && !item.isRetry
        ? {
            meaningEs: word.meaningEs,
            exampleEn: shownExample(word),
            exampleEs: word.exampleEs,
          }
        : null,
    result: attempt ? toExerciseResult(item, word, attempt) : null,
  };
  const hintFlag = { needsHint: needsHint(wrongCounts.get(word.id)) };

  if (item.type === 'choice') {
    return {
      exerciseId: item.exerciseId,
      type: 'choice',
      isNew: item.isNew,
      isRetry: item.isRetry,
      answered: item.answered,
      word: {
        id: word.id,
        term: word.term,
        partOfSpeech: word.partOfSpeech,
        cefrLevel: word.cefrLevel,
      },
      prompt: { exampleEn: shownExample(word) },
      // Solo el id opaco de la opción: nunca el id de la palabra.
      options: (item.options ?? []).map((option) => ({
        id: option.optionId,
        text: wordOf(words, option.wordId).meaningEs,
      })),
      ...tail,
      hint: choiceHint(item),
      ...hintFlag,
    };
  }
  return {
    exerciseId: item.exerciseId,
    type: 'write',
    isNew: item.isNew,
    isRetry: item.isRetry,
    answered: item.answered,
    word: {
      id: word.id,
      partOfSpeech: word.partOfSpeech,
      cefrLevel: word.cefrLevel,
    },
    // Sin ejemplo (palabra propia) no hay frase con hueco: se pide escribir
    // la palabra a partir de su significado.
    prompt:
      word.exampleEn === null
        ? {
            exampleEnWithBlank: null,
            meaningEs: word.meaningEs,
            instruction: writeInstruction(word.meaningEs),
          }
        : {
            exampleEnWithBlank: blankExample(word.exampleEn),
            meaningEs: word.meaningEs,
            instruction: null,
          },
    options: null,
    ...tail,
    hint: writeHint(expectedWrittenAnswer(word), word.exampleEs),
    ...hintFlag,
  };
}

export function toProgress(session: StudySession): SessionProgressDto {
  return {
    answered: session.plan.filter((item) => item.answered).length,
    total: session.plan.length,
    consecutiveCorrect: session.consecutiveCorrect,
    pointsEarned: session.pointsEarned,
  };
}

/**
 * Resumen de una sesión completada: sus contadores más `outcome`, lo que
 * cambió en las estadísticas del usuario al completarla. Aciertos y fallos no
 * cuentan reintentos; las palabras falladas son las que se fallaron en su
 * primer intento. `session.pointsEarned` ya incluye el bono diario.
 */
/**
 * Lo que va en el resumen al completar una sesión (corte 5.1). Completar no da
 * bono ni mueve la racha: la racha "antes" y "después" es la actual y el bono
 * es 0. `sessionPoints` ya se sumaron al responder, así que el nivel "antes"
 * es el de `totalPoints - sessionPoints`.
 */
export function completionOutcome(
  progress: Pick<
    ProgressUpdateDto,
    'totalPoints' | 'gameLevel' | 'currentStreak'
  >,
  sessionPoints: number,
): CompletionOutcome {
  return {
    dailyBonus: 0,
    levelBefore: levelForPoints(progress.totalPoints - sessionPoints),
    levelAfter: progress.gameLevel,
    streakBefore: progress.currentStreak,
    streakAfter: progress.currentStreak,
    isNewStreakRecord: false,
    totalPoints: progress.totalPoints,
  };
}

export function buildSummary(
  session: StudySession,
  attempts: readonly Attempt[],
  words: WordsById,
  outcome: CompletionOutcome,
): SessionSummaryDto {
  const byExercise = new Map(attempts.map((a) => [a.exerciseId, a]));
  const firstTries = session.plan.filter((item) => !item.isRetry);
  return {
    pointsEarned: session.pointsEarned,
    dailyBonus: outcome.dailyBonus,
    correctCount: session.correctCount,
    wrongCount: session.wrongCount,
    newWords: firstTries.filter((item) => item.isNew).length,
    levelBefore: outcome.levelBefore,
    levelAfter: outcome.levelAfter,
    streakBefore: outcome.streakBefore,
    streakAfter: outcome.streakAfter,
    isNewStreakRecord: outcome.isNewStreakRecord,
    totalPoints: outcome.totalPoints,
    missedWords: firstTries
      .filter((item) => byExercise.get(item.exerciseId)?.isCorrect === false)
      .map((item) => {
        const word = wordOf(words, item.wordId);
        return { term: word.term, meaningEs: word.meaningEs };
      }),
  };
}

/**
 * La sesión completa para la API. `summary` es el resumen de la sesión
 * completada (el guardado al completarla); null si está abierta.
 */
export function toStudySessionDto(
  session: StudySession,
  attempts: readonly Attempt[],
  words: WordsById,
  summary: SessionSummaryDto | null,
  wrongCounts: WrongCountsByWord = NO_WRONG_COUNTS,
): StudySessionDto {
  const byExercise = new Map(attempts.map((a) => [a.exerciseId, a]));
  return {
    id: session.id,
    status: session.status,
    topicId: session.topicId,
    startedAt: session.startedAt.toISOString(),
    completedAt: session.completedAt?.toISOString() ?? null,
    progress: toProgress(session),
    exercises: session.plan.map((item) =>
      toExerciseDto(item, words, byExercise.get(item.exerciseId), wrongCounts),
    ),
    summary: session.status === 'completed' ? summary : null,
  };
}

/** `true` si la palabra ya alcanzó su máximo de reintentos en el plan. */
export function retriesExhausted(
  plan: readonly PlanItem[],
  wordId: string,
): boolean {
  const retries = plan.filter(
    (item) => item.isRetry && item.wordId === wordId,
  ).length;
  return retries >= gameConfig.session.maxRetriesPerWord;
}
