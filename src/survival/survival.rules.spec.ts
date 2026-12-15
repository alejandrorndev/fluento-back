import { gameConfig } from '../common/game.config.js';
import { buildExercise } from '../study/session-plan.js';
import {
  applySurvivalAnswer,
  isNewSurvivalRecord,
  isSurvivalUnlocked,
  pickNextWord,
  survivalAnswerPoints,
  survivalOwedPoints,
  survivalPoints,
} from './survival.rules.js';

describe('isSurvivalUnlocked', () => {
  it('se abre con 20 palabras empezadas', () => {
    expect(gameConfig.survival.unlockStartedWords).toBe(20);
    expect(isSurvivalUnlocked(0)).toBe(false);
    expect(isSurvivalUnlocked(19)).toBe(false);
    expect(isSurvivalUnlocked(20)).toBe(true);
    expect(isSurvivalUnlocked(21)).toBe(true);
  });
});

describe('applySurvivalAnswer', () => {
  it('un acierto suma 1 y no quita vidas', () => {
    expect(applySurvivalAnswer({ lives: 5, score: 3 }, true)).toEqual({
      lives: 5,
      score: 4,
      lost: false,
    });
  });

  it('un fallo quita una vida sin tocar el puntaje', () => {
    expect(applySurvivalAnswer({ lives: 5, score: 3 }, false)).toEqual({
      lives: 4,
      score: 3,
      lost: false,
    });
  });

  it('pierde al llegar a 0 vidas', () => {
    expect(applySurvivalAnswer({ lives: 1, score: 7 }, false)).toEqual({
      lives: 0,
      score: 7,
      lost: true,
    });
  });

  it('con las vidas de la configuración, el quinto fallo termina la partida', () => {
    let state: { lives: number; score: number } = {
      lives: gameConfig.survival.lives,
      score: 0,
    };
    const lost: boolean[] = [];
    for (let i = 0; i < gameConfig.survival.lives; i++) {
      const next = applySurvivalAnswer(state, false);
      lost.push(next.lost);
      state = next;
    }
    expect(lost).toEqual([false, false, false, false, true]);
    expect(state.lives).toBe(0);
  });

  it('nunca baja de 0 vidas', () => {
    expect(applySurvivalAnswer({ lives: 0, score: 0 }, false).lives).toBe(0);
  });
});

describe('pickNextWord', () => {
  const started = ['a', 'b', 'c', 'd'].map((wordId, i) => ({
    wordId,
    box: i + 1,
  }));

  it('elige al azar entre las que no salieron', () => {
    expect(pickNextWord(started, [], () => 0)?.wordId).toBe('a');
    expect(pickNextWord(started, [], () => 0.999999)?.wordId).toBe('d');
    expect(pickNextWord(started, ['a', 'b'], () => 0)?.wordId).toBe('c');
    expect(pickNextWord(started, ['a', 'b'], () => 0.6)?.wordId).toBe('d');
  });

  it('no repite palabras dentro de la partida', () => {
    const used: string[] = [];
    for (let i = 0; i < started.length; i++) {
      const next = pickNextWord(started, used, () => 0.5);
      expect(next).not.toBeNull();
      expect(used).not.toContain(next!.wordId);
      used.push(next!.wordId);
    }
    expect(new Set(used).size).toBe(started.length);
    expect(pickNextWord(started, used, () => 0.5)).toBeNull();
  });

  it('sin palabras empezadas devuelve null', () => {
    expect(pickNextWord([], [], () => 0)).toBeNull();
  });

  it('devuelve la entrada con su caja', () => {
    expect(pickNextWord(started, [], () => 0.3)).toEqual({
      wordId: 'b',
      box: 2,
    });
  });
});

describe('survivalPoints', () => {
  it('5 puntos por acierto', () => {
    expect(gameConfig.survival.pointsPerCorrect).toBe(5);
    expect(survivalPoints(0)).toBe(0);
    expect(survivalPoints(1)).toBe(5);
    expect(survivalPoints(12)).toBe(60);
  });
});

describe('survivalAnswerPoints (corte 5.1)', () => {
  it('un acierto acredita 5 al instante; un fallo, 0', () => {
    expect(survivalAnswerPoints(0, 1)).toBe(5);
    expect(survivalAnswerPoints(7, 8)).toBe(5);
    expect(survivalAnswerPoints(3, 3)).toBe(0);
  });

  it('la suma de una partida es survivalPoints(score), como antes', () => {
    const scores = [0, 1, 1, 2, 3, 3, 4];
    const total = scores
      .slice(1)
      .reduce(
        (sum, score, i) => sum + survivalAnswerPoints(scores[i], score),
        0,
      );
    expect(total).toBe(survivalPoints(4));
    expect(survivalOwedPoints(4, total)).toBe(0);
  });
});

describe('survivalOwedPoints (corte 5.1)', () => {
  it('0 si cada acierto ya se acreditó', () => {
    expect(survivalOwedPoints(0, 0)).toBe(0);
    expect(survivalOwedPoints(6, 30)).toBe(0);
  });

  it('una partida abierta antes del corte cobra al terminar lo que falta', () => {
    expect(survivalOwedPoints(6, 0)).toBe(30);
    expect(survivalOwedPoints(6, 10)).toBe(20);
  });

  it('nunca es negativo', () => {
    expect(survivalOwedPoints(1, 30)).toBe(0);
  });
});

describe('isNewSurvivalRecord', () => {
  it('solo si supera el récord; empatarlo no cuenta', () => {
    expect(isNewSurvivalRecord(5, 4)).toBe(true);
    expect(isNewSurvivalRecord(4, 4)).toBe(false);
    expect(isNewSurvivalRecord(3, 4)).toBe(false);
    expect(isNewSurvivalRecord(1, 0)).toBe(true);
    expect(isNewSurvivalRecord(0, 0)).toBe(false);
  });
});

describe('tipo de ejercicio por caja (buildExercise)', () => {
  const word = (id: string) => ({
    id,
    meaningEs: `m-${id}`,
    partOfSpeech: 'noun',
    cefrLevel: 'B1',
  });
  const pool = ['t', 'x', 'y', 'z'].map(word);
  let n = 0;
  const exercise = (box: number) =>
    buildExercise({
      word: pool[0],
      box,
      isNew: false,
      pool,
      random: () => 0.5,
      newId: () => `id-${++n}`,
    });

  it('choice en cajas 1–2, con 4 opciones opacas y la correcta entre ellas', () => {
    for (const box of [1, 2]) {
      const item = exercise(box);
      expect(item.type).toBe('choice');
      expect(item.isNew).toBe(false);
      expect(item.isRetry).toBe(false);
      expect(item.answered).toBe(false);
      expect(item.options).toHaveLength(4);
      expect(item.options!.map((o) => o.wordId)).toContain('t');
      expect(item.options!.every((o) => o.optionId.startsWith('id-'))).toBe(
        true,
      );
    }
  });

  it('write en cajas 3–5, sin opciones', () => {
    for (const box of [3, 4, 5]) {
      const item = exercise(box);
      expect(item.type).toBe('write');
      expect(item.options).toBeUndefined();
    }
  });
});
