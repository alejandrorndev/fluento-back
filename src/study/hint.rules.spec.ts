import { gameConfig } from '../common/game.config.js';
import {
  choiceHint,
  containsAnswer,
  needsHint,
  writeHint,
} from './hint.rules.js';
import { buildRetry, type PlanItem } from './session-plan.js';

const options = (wordIds: string[]) =>
  wordIds.map((wordId) => ({ optionId: `op-${wordId}`, wordId }));

const item = (wordIds: string[], wordId = 'w1'): PlanItem => ({
  exerciseId: 'e1',
  wordId,
  type: 'choice',
  isNew: false,
  isRetry: false,
  options: options(wordIds),
  answered: false,
});

/** Lo que tacha `choiceHint` con estos ids; si cambia, cambian las pistas guardadas. */
const PINNED = ['op-w2', 'op-w4'];

describe('choiceHint', () => {
  it('tacha exactamente 2 opciones incorrectas y nunca la correcta', () => {
    for (const correct of ['w1', 'w2', 'w3', 'w4']) {
      const { eliminatedOptionIds } = choiceHint(
        item(['w3', 'w1', 'w4', 'w2'], correct),
      );
      expect(eliminatedOptionIds).toHaveLength(2);
      expect(new Set(eliminatedOptionIds).size).toBe(2);
      expect(eliminatedOptionIds).not.toContain(`op-${correct}`);
      eliminatedOptionIds.forEach((id) =>
        expect(['op-w1', 'op-w2', 'op-w3', 'op-w4']).toContain(id),
      );
    }
  });

  it('es estable: no depende del orden de las opciones ni de la llamada', () => {
    const a = choiceHint(item(['w3', 'w1', 'w4', 'w2']));
    const b = choiceHint(item(['w2', 'w4', 'w1', 'w3']));
    expect(b.eliminatedOptionIds.sort()).toEqual(
      [...a.eliminatedOptionIds].sort(),
    );
    expect(choiceHint(item(['w3', 'w1', 'w4', 'w2']))).toEqual(a);
  });

  it('queda fijo para unos ids dados (no cambia entre versiones)', () => {
    expect(
      choiceHint(item(['w3', 'w1', 'w4', 'w2'])).eliminatedOptionIds.sort(),
    ).toEqual(PINNED);
  });

  it('un reintento (mismas opciones en otro orden) tacha las mismas', () => {
    const original = item(['w3', 'w1', 'w4', 'w2']);
    let n = 0;
    const retry = buildRetry(
      original,
      () => 0.1,
      () => `id-${n++}`,
    );
    expect(retry.options).not.toEqual(original.options);
    expect(choiceHint(retry).eliminatedOptionIds.sort()).toEqual(
      choiceHint(original).eliminatedOptionIds.sort(),
    );
  });

  it('con pocas opciones deja al menos una incorrecta', () => {
    expect(choiceHint(item(['w1', 'w2', 'w3'])).eliminatedOptionIds).toEqual([
      expect.stringMatching(/^op-w[23]$/),
    ]);
    expect(choiceHint(item(['w1', 'w2'])).eliminatedOptionIds).toEqual([]);
    expect(choiceHint(item(['w1'])).eliminatedOptionIds).toEqual([]);
    expect(
      choiceHint({ wordId: 'w1', options: undefined }).eliminatedOptionIds,
    ).toEqual([]);
  });
});

describe('writeHint', () => {
  it('una palabra: primera letra, largo y ejemplo en español', () => {
    expect(writeHint('postponed', 'Lo pospusimos.')).toEqual({
      firstLetter: 'p',
      length: 9,
      wordCount: 1,
      wordLengths: [9],
      exampleEs: 'Lo pospusimos.',
    });
  });

  it('varias palabras: length sin espacios, wordCount y wordLengths', () => {
    expect(writeHint('  give   up ', null)).toEqual({
      firstLetter: 'g',
      length: 6,
      wordCount: 2,
      wordLengths: [4, 2],
      exampleEs: null,
    });
  });

  it('respeta mayúsculas y signos de la respuesta', () => {
    expect(writeHint("Don't", null)).toMatchObject({
      firstLetter: 'D',
      length: 5,
    });
  });

  it('palabra de un carácter: sin primera letra (sería la respuesta)', () => {
    expect(writeHint('I', 'Yo lo hice.')).toEqual({
      firstLetter: null,
      length: 1,
      wordCount: 1,
      wordLengths: [1],
      exampleEs: 'Yo lo hice.',
    });
  });

  it('palabra de dos caracteres: da la primera letra', () => {
    expect(writeHint('go', null)).toMatchObject({
      firstLetter: 'g',
      length: 2,
    });
  });

  it('respuesta vacía: nada que revelar', () => {
    expect(writeHint('', null)).toEqual({
      firstLetter: null,
      length: 0,
      wordCount: 0,
      wordLengths: [],
      exampleEs: null,
    });
  });

  it('omite exampleEs si contiene la respuesta', () => {
    expect(writeHint('email', 'Mándame un Email hoy.').exampleEs).toBeNull();
    expect(writeHint('give up', 'No hay que give  up.').exampleEs).toBeNull();
    // Solo como palabra suelta: "a" dentro de otras palabras no cuenta.
    expect(writeHint('a', 'Mañana.').exampleEs).toBe('Mañana.');
  });

  it('nunca contiene la respuesta', () => {
    for (const answer of ['I', 'go', 'postponed', 'give up', 'a lot']) {
      const hint = writeHint(answer, `Frase con ${answer}.`);
      expect(JSON.stringify(hint).toLowerCase()).not.toContain(
        `"${answer.toLowerCase()}"`,
      );
      expect(hint.exampleEs).toBeNull();
    }
  });
});

describe('containsAnswer', () => {
  it('busca la respuesta como palabra suelta, sin distinguir mayúsculas', () => {
    expect(containsAnswer('Un BOOK nuevo', 'book')).toBe(true);
    expect(containsAnswer('Unos bookings', 'book')).toBe(false);
    expect(containsAnswer('a.b (c)', 'a.b')).toBe(true);
    expect(containsAnswer('cualquier cosa', '  ')).toBe(false);
  });
});

describe('needsHint', () => {
  const threshold = gameConfig.hints.wordWrongCountThreshold;

  it(`es true desde ${threshold} fallos de la palabra`, () => {
    expect(needsHint(threshold)).toBe(true);
    expect(needsHint(threshold + 5)).toBe(true);
    expect(needsHint(threshold - 1)).toBe(false);
    expect(needsHint(0)).toBe(false);
  });

  it('una palabra nueva (sin fila) no la necesita', () => {
    expect(needsHint(undefined)).toBe(false);
  });
});
