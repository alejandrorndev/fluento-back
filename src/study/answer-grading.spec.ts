import { AppError, ErrorCode } from '../common/errors/app-error.js';
import { gradeAnswer } from './answer-grading.js';

const example = {
  term: 'postpone',
  exampleEn: 'We had to {{postpone}} the meeting.',
};
const choice = {
  type: 'choice' as const,
  wordId: 'w1',
  options: [
    { optionId: 'opt-a', wordId: 'w2' },
    { optionId: 'opt-b', wordId: 'w1' },
  ],
};

describe('gradeAnswer', () => {
  it('choice: acierta con el id de la opción de la palabra', () => {
    expect(gradeAnswer(choice, example, 'opt-b')).toEqual({
      answerGiven: 'opt-b',
      isCorrect: true,
    });
    expect(gradeAnswer(choice, example, 'opt-a')).toEqual({
      answerGiven: 'opt-a',
      isCorrect: false,
    });
  });

  it('choice: ignora mayúsculas y espacios en el id', () => {
    expect(gradeAnswer(choice, example, '  OPT-B ')).toEqual({
      answerGiven: 'opt-b',
      isCorrect: true,
    });
  });

  it('choice: un id que no es de las opciones es VALIDATION_ERROR', () => {
    expect(() => gradeAnswer(choice, example, 'w1')).toThrow(AppError);
    try {
      gradeAnswer(choice, example, 'w1');
    } catch (error) {
      expect((error as AppError).code).toBe(ErrorCode.VALIDATION_ERROR);
    }
  });

  it('write: compara con el texto marcado, sin importar mayúsculas ni espacios', () => {
    const write = { type: 'write' as const, wordId: 'w1' };
    expect(gradeAnswer(write, example, '  PostPone ')).toEqual({
      answerGiven: '  PostPone ',
      isCorrect: true,
    });
    expect(gradeAnswer(write, example, 'delay').isCorrect).toBe(false);
  });

  it('write sin ejemplo: compara con term', () => {
    const write = { type: 'write' as const, wordId: 'w1' };
    const own = { term: 'kettle', exampleEn: null };
    expect(gradeAnswer(write, own, ' Kettle ').isCorrect).toBe(true);
    expect(gradeAnswer(write, own, 'tetera').isCorrect).toBe(false);
  });
});
