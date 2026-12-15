import { isWriteAnswerCorrect, type WrittenWord } from './exercise.rules.js';
import type { PlanItem } from './session-plan.js';
import { StudyErrors } from './study.errors.js';

/** Una respuesta calificada. */
export interface GradedAnswer {
  /** Lo que se guarda como respuesta: el id de la opción (normalizado) o el texto. */
  answerGiven: string;
  isCorrect: boolean;
}

/**
 * Califica `answer` para un ejercicio. En `choice`, `answer` es el id opaco de
 * una de las opciones (sin importar mayúsculas ni espacios); si no lo es,
 * lanza `VALIDATION_ERROR`. En `write`, se compara con el texto marcado en
 * `exampleEn` de la palabra o, si no tiene ejemplo, con `term`, ignorando
 * mayúsculas y espacios.
 */
export function gradeAnswer(
  item: Pick<PlanItem, 'type' | 'wordId' | 'options'>,
  word: WrittenWord,
  answer: string,
): GradedAnswer {
  if (item.type === 'choice') {
    const answerGiven = answer.trim().toLowerCase();
    const chosen = item.options?.find(
      (option) => option.optionId === answerGiven,
    );
    if (!chosen) {
      throw StudyErrors.invalidOption();
    }
    return { answerGiven, isCorrect: chosen.wordId === item.wordId };
  }
  return {
    answerGiven: answer,
    isCorrect: isWriteAnswerCorrect(answer, word),
  };
}
