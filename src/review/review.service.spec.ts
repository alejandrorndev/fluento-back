import { availableWordsCondition } from '../content/word-visibility.js';
import {
  reviewableWordsCondition,
  reviewableWordsParams,
} from './review.service.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';

describe('reviewableWordsCondition (D2: el reto empezado entra en el repaso)', () => {
  it('suma al filtro de disponibles el seed del nivel reto', () => {
    expect(reviewableWordsCondition('w', 'A1')).toBe(
      `(${availableWordsCondition('w')} OR (w.source = 'seed' AND w.cefrLevel = :reviewChallengeLevel))`,
    );
  });

  it('en C2 no hay nivel reto: queda el filtro de disponibles', () => {
    expect(reviewableWordsCondition('w', 'C2')).toBe(
      availableWordsCondition('w'),
    );
  });
});

describe('reviewableWordsParams', () => {
  it('lleva los parámetros de disponibles y el nivel reto', () => {
    expect(reviewableWordsParams(USER_ID, 'A2')).toEqual({
      availableToUserId: USER_ID,
      availableLevels: ['A1', 'A2'],
      reviewChallengeLevel: 'B1',
    });
  });

  it('en C2 no lleva nivel reto', () => {
    expect(reviewableWordsParams(USER_ID, 'C2')).not.toHaveProperty(
      'reviewChallengeLevel',
    );
  });
});
