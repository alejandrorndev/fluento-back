import { gameConfig } from '../common/game.config.js';
import {
  QUALITY_THRESHOLDS,
  scorePronunciation,
} from '../common/speech/score.js';
import {
  applyAttempt,
  attemptAward,
  attemptsLeft,
  cappedPoints,
  isPhraseCandidate,
  itemPoints,
  pickCandidates,
  pickItems,
  type PronunciationCandidate,
  tallySession,
} from './pronunciation.rules.js';
import type { PronunciationItemState } from './pronunciation.types.js';

const candidate = (
  textEn: string,
  cefrLevel: PronunciationCandidate['cefrLevel'] = 'B1',
  textEs: string | null = null,
): PronunciationCandidate => ({
  textEn,
  textEs,
  cefrLevel,
  source: { type: 'word', wordId: `w-${textEn}` },
});

const item = (
  overrides: Partial<PronunciationItemState> = {},
): PronunciationItemState => ({
  itemId: 'i1',
  kind: 'word',
  textEn: 'luggage',
  textEs: 'equipaje',
  source: { type: 'word', wordId: 'w1' },
  attempts: [],
  bestScore: null,
  bestQuality: null,
  bestWords: null,
  skipped: false,
  ...overrides,
});

const attempt = { score: 0, quality: 'retry', transcript: '' } as const;

/** Con 0.999999 `shuffle` no cambia el orden. */
const keep = () => 0.999999;

describe('gameConfig.pronunciation', () => {
  it('tiene los valores de la spec', () => {
    expect(gameConfig.pronunciation).toEqual({
      words: 5,
      phrases: 3,
      phraseMinWords: 3,
      phraseMaxWords: 8,
      maxAttempts: 3,
      excellentThreshold: 0.9,
      goodThreshold: 0.6,
      pointsExcellent: 5,
      pointsGood: 2,
      dailyPointsCap: 100,
      maxAlternatives: 5,
      maxAlternativeLength: 200,
    });
  });

  it('los umbrales coinciden con los de score.ts', () => {
    expect(QUALITY_THRESHOLDS).toEqual({
      excellent: gameConfig.pronunciation.excellentThreshold,
      good: gameConfig.pronunciation.goodThreshold,
    });
  });
});

describe('isPhraseCandidate', () => {
  it('de 3 a 8 palabras normalizadas', () => {
    expect(isPhraseCandidate('Hello there.')).toBe(false);
    expect(isPhraseCandidate('Nice to meet.')).toBe(true);
    expect(isPhraseCandidate('one two three four five six seven eight')).toBe(
      true,
    );
    expect(
      isPhraseCandidate('one two three four five six seven eight nine'),
    ).toBe(false);
    // Las contracciones cuentan expandidas: "I'm late" son 3.
    expect(isPhraseCandidate("I'm late")).toBe(true);
  });
});

describe('pickCandidates', () => {
  it('prefiere el nivel del usuario, luego el inferior y nunca los superiores', () => {
    const pool = [
      candidate('above', 'B2'),
      candidate('far-below', 'A1'),
      candidate('below', 'A2'),
      candidate('same', 'B1'),
    ];
    expect(pickCandidates(pool, 'B1', 4, keep).map((c) => c.textEn)).toEqual([
      'same',
      'below',
      'far-below',
    ]);
    expect(pickCandidates(pool, 'B1', 2, keep).map((c) => c.textEn)).toEqual([
      'same',
      'below',
    ]);
  });

  it('elige al azar dentro de un mismo nivel', () => {
    const pool = ['a', 'b', 'c', 'd'].map((t) => candidate(t));
    expect(pickCandidates(pool, 'B1', 2, keep).map((c) => c.textEn)).toEqual([
      'a',
      'b',
    ]);
    expect(pickCandidates(pool, 'B1', 2, () => 0).map((c) => c.textEn)).toEqual(
      ['b', 'c'],
    );
  });

  it('no repite textos normalizados ni los excluidos, y descarta los vacíos', () => {
    const pool = [
      candidate('Delay'),
      candidate('delay!'),
      candidate('...'),
      candidate('book'),
      candidate('room'),
    ];
    expect(
      pickCandidates(pool, 'B1', 5, keep, new Set(['book'])).map(
        (c) => c.textEn,
      ),
    ).toEqual(['Delay', 'room']);
  });

  it('sin contenido de su nivel o inferior no elige ninguno', () => {
    const pool = [candidate('next', 'B2'), candidate('far', 'C1')];
    expect(pickCandidates(pool, 'B1', 5, keep)).toEqual([]);
    expect(pickCandidates([candidate('x', 'A2')], 'A1', 5, keep)).toEqual([]);
  });

  it('devuelve menos si no alcanza', () => {
    expect(pickCandidates([candidate('a')], 'B1', 5, keep)).toHaveLength(1);
    expect(pickCandidates([], 'B1', 5, keep)).toEqual([]);
  });
});

describe('pickItems', () => {
  let n = 0;
  const newId = () => `id-${++n}`;
  const words = ['luggage', 'book', 'delay', 'agenda', 'deadline', 'extra'].map(
    (t) => candidate(t, 'B1', `es-${t}`),
  );
  const line = (
    textEn: string,
    cefrLevel: PronunciationCandidate['cefrLevel'],
  ): PronunciationCandidate => ({
    textEn,
    textEs: null,
    cefrLevel,
    source: { type: 'dialogue', dialogueId: 'd1' },
  });
  const phrases = [
    candidate('My luggage did not arrive.', 'B1', 'Mi equipaje no llegó.'),
    line('Hi there', 'B1'),
    line('There is a two-hour delay.', 'B1'),
    line('Can I get a coffee, please?', 'A2'),
    line('I would like the soup today.', 'B2'),
    candidate('book a room now', 'B1'),
    candidate('This sentence is far too long to be a short phrase.', 'B1'),
  ];

  it('5 palabras y luego 3 frases de 3 a 8 palabras, con el estado inicial', () => {
    n = 0;
    const items = pickItems({
      words,
      phrases,
      level: 'B1',
      random: keep,
      newId,
    });
    expect(items.map((i) => [i.kind, i.textEn])).toEqual([
      ['word', 'luggage'],
      ['word', 'book'],
      ['word', 'delay'],
      ['word', 'agenda'],
      ['word', 'deadline'],
      ['phrase', 'My luggage did not arrive.'],
      ['phrase', 'There is a two-hour delay.'],
      ['phrase', 'book a room now'],
    ]);
    expect(items[0]).toEqual({
      itemId: 'id-1',
      kind: 'word',
      textEn: 'luggage',
      textEs: 'es-luggage',
      source: { type: 'word', wordId: 'w-luggage' },
      attempts: [],
      bestScore: null,
      bestQuality: null,
      bestWords: null,
      skipped: false,
      awards: [],
    });
    expect(items[6].source).toEqual({ type: 'dialogue', dialogueId: 'd1' });
    expect(new Set(items.map((i) => i.itemId)).size).toBe(8);
  });

  it('completa las frases con el nivel inferior y nunca con el superior', () => {
    const items = pickItems({
      words,
      phrases: phrases.filter((p) => p.textEn !== 'book a room now'),
      level: 'B1',
      random: keep,
      newId,
    });
    expect(
      items.filter((i) => i.kind === 'phrase').map((i) => i.textEn),
    ).toEqual([
      'My luggage did not arrive.',
      'There is a two-hour delay.',
      'Can I get a coffee, please?',
    ]);
  });

  it('sin frases de su nivel o inferior la sesión no completa con las superiores', () => {
    const items = pickItems({
      words,
      phrases: [line('I would like the soup today.', 'B2')],
      level: 'B1',
      random: keep,
      newId,
    });
    expect(items.filter((i) => i.kind === 'phrase')).toEqual([]);
  });

  it('con poco contenido la sesión es más corta', () => {
    const items = pickItems({
      words: words.slice(0, 2),
      phrases: [],
      level: 'B1',
      random: keep,
      newId,
    });
    expect(items.map((i) => i.kind)).toEqual(['word', 'word']);
  });
});

describe('attemptsLeft', () => {
  it('3 menos los usados; 0 si se saltó', () => {
    expect(attemptsLeft(item())).toBe(3);
    expect(attemptsLeft(item({ attempts: [attempt, attempt] }))).toBe(1);
    expect(attemptsLeft(item({ attempts: [attempt, attempt, attempt] }))).toBe(
      0,
    );
    expect(attemptsLeft(item({ attempts: [attempt], skipped: true }))).toBe(0);
  });
});

describe('applyAttempt', () => {
  it('guarda el intento y el primero queda como el mejor', () => {
    const result = scorePronunciation('luggage', ['language']);
    expect(applyAttempt(item(), result)).toMatchObject({
      attempts: [{ score: 0, quality: 'retry', transcript: 'language' }],
      bestScore: 0,
      bestQuality: 'retry',
      bestWords: [{ word: 'luggage', matched: false }],
    });
  });

  it('cuenta el mejor aunque el último sea peor', () => {
    const target = 'my luggage';
    const good = applyAttempt(
      item({ textEn: target }),
      scorePronunciation(target, ['my luggage']),
    );
    const worse = applyAttempt(
      good,
      scorePronunciation(target, ['my language']),
    );
    expect(worse.attempts.map((a) => a.score)).toEqual([1, 0.5]);
    expect(worse).toMatchObject({ bestScore: 1, bestQuality: 'excellent' });
    expect(worse.bestWords?.every((w) => w.matched)).toBe(true);
  });

  it('un empate no reemplaza al mejor', () => {
    const first = applyAttempt(
      item({ textEn: 'a b' }),
      scorePronunciation('a b', ['a x']),
    );
    const tie = applyAttempt(first, scorePronunciation('a b', ['x b']));
    expect(tie.bestWords).toEqual(first.bestWords);
  });
});

describe('itemPoints y tallySession', () => {
  it('excellent 5, good 2, retry y sin intentos 0', () => {
    expect(itemPoints('excellent')).toBe(5);
    expect(itemPoints('good')).toBe(2);
    expect(itemPoints('retry')).toBe(0);
    expect(itemPoints(null)).toBe(0);
  });

  it('cuenta por mejor calidad y suma puntos; un saltado con intento cuenta por su calidad', () => {
    expect(
      tallySession([
        item({ bestQuality: 'excellent' }),
        item({ bestQuality: 'excellent' }),
        item({ bestQuality: 'good' }),
        item({ bestQuality: 'retry' }),
        item({ skipped: true }),
        item(),
        item({ bestQuality: 'good', skipped: true }),
      ]),
    ).toEqual({
      excellent: 2,
      good: 2,
      retry: 1,
      skipped: 2,
      pointsEarned: 14,
    });
  });

  it('el máximo por sesión es 8 × 5 = 40', () => {
    const items = Array.from({ length: 8 }, () =>
      item({ bestQuality: 'excellent' }),
    );
    expect(tallySession(items).pointsEarned).toBe(40);
  });
});

describe('cappedPoints', () => {
  it('sin llegar al tope se otorga todo', () => {
    expect(cappedPoints(40, 0)).toEqual({ awarded: 40, capReached: false });
    expect(cappedPoints(40, 59)).toEqual({ awarded: 40, capReached: false });
  });

  it('justo en el tope se otorga todo y se marca alcanzado', () => {
    expect(cappedPoints(40, 60)).toEqual({ awarded: 40, capReached: true });
  });

  it('pasando el tope solo se otorga lo que cabe', () => {
    expect(cappedPoints(40, 80)).toEqual({ awarded: 20, capReached: true });
  });

  it('con el tope ya alcanzado no se otorga nada', () => {
    expect(cappedPoints(40, 100)).toEqual({ awarded: 0, capReached: true });
    expect(cappedPoints(0, 100)).toEqual({ awarded: 0, capReached: true });
    expect(cappedPoints(0, 0)).toEqual({ awarded: 0, capReached: false });
  });
});

describe('attemptAward (corte 5.1)', () => {
  it('la primera vez que el ítem se puntúa acredita lo que vale su calidad', () => {
    expect(attemptAward(null, 'excellent', 0)).toEqual({
      awarded: 5,
      capReached: false,
    });
    expect(attemptAward(null, 'good', 0).awarded).toBe(2);
    expect(attemptAward(null, 'retry', 0).awarded).toBe(0);
  });

  it('si sube la mejor calidad acredita solo la diferencia', () => {
    expect(attemptAward('good', 'excellent', 0).awarded).toBe(3);
    expect(attemptAward('retry', 'good', 0).awarded).toBe(2);
    expect(attemptAward('retry', 'excellent', 0).awarded).toBe(5);
  });

  it('la misma calidad nunca se acredita dos veces', () => {
    expect(attemptAward('good', 'good', 0).awarded).toBe(0);
    expect(attemptAward('excellent', 'excellent', 0).awarded).toBe(0);
    expect(attemptAward('retry', 'retry', 0).awarded).toBe(0);
  });

  it('respeta el tope diario', () => {
    expect(attemptAward(null, 'excellent', 98)).toEqual({
      awarded: 2,
      capReached: true,
    });
    expect(attemptAward('good', 'excellent', 100)).toEqual({
      awarded: 0,
      capReached: true,
    });
  });
});
