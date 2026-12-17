import { In } from 'typeorm';
import {
  availableWordsCondition,
  availableWordsParams,
  availableWordsWhere,
} from './word-visibility.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';

describe('availableWordsWhere', () => {
  it('un A1 ve el seed A1 y todas sus palabras propias', () => {
    expect(availableWordsWhere(USER_ID, 'A1')).toEqual([
      { source: 'seed', cefrLevel: In(['A1']) },
      { source: 'user', createdById: USER_ID },
    ]);
  });

  it('un B2 ve el seed de A1 a B2 y sus palabras propias', () => {
    expect(availableWordsWhere(USER_ID, 'B2')).toEqual([
      { source: 'seed', cefrLevel: In(['A1', 'A2', 'B1', 'B2']) },
      { source: 'user', createdById: USER_ID },
    ]);
  });
});

describe('availableWordsCondition', () => {
  it('filtra el seed por nivel y las propias por autor, con el alias dado', () => {
    expect(availableWordsCondition('w')).toBe(
      "((w.source = 'seed' AND w.cefrLevel IN (:...availableLevels)) OR (w.source = 'user' AND w.createdById = :availableToUserId))",
    );
  });

  it('sus parámetros llevan el usuario y los niveles disponibles', () => {
    expect(availableWordsParams(USER_ID, 'A2')).toEqual({
      availableToUserId: USER_ID,
      availableLevels: ['A1', 'A2'],
    });
  });
});
