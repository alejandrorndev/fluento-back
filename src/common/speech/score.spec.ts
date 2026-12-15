import {
  alignTokens,
  normalizeText,
  normalizeWord,
  QUALITY_THRESHOLDS,
  qualityFor,
  scoreAlternative,
  scorePronunciation,
} from './score.js';

describe('normalizeText', () => {
  it('pasa a minúsculas y quita la puntuación', () => {
    expect(normalizeText('Hello, World!  How are you?')).toEqual([
      'hello',
      'world',
      'how',
      'are',
      'you',
    ]);
    expect(normalizeText('"Fine" — thanks... (really)')).toEqual([
      'fine',
      'thanks',
      'really',
    ]);
  });

  it('los guiones y otros signos separan palabras', () => {
    expect(normalizeText('a two-hour delay')).toEqual([
      'a',
      'two',
      'hour',
      'delay',
    ]);
    expect(normalizeText('e-mail/phone')).toEqual(['e', 'mail', 'phone']);
  });

  it('quita las tildes', () => {
    expect(normalizeText('Café résumé naïve')).toEqual([
      'cafe',
      'resume',
      'naive',
    ]);
  });

  it('expande contracciones regulares', () => {
    expect(normalizeText("I'm sure you're right, we've done it")).toEqual([
      'i',
      'am',
      'sure',
      'you',
      'are',
      'right',
      'we',
      'have',
      'done',
      'it',
    ]);
    expect(normalizeText("I'll go, she'd stay, don't wait")).toEqual([
      'i',
      'will',
      'go',
      'she',
      'would',
      'stay',
      'do',
      'not',
      'wait',
    ]);
    expect(normalizeText("isn't, doesn't, wouldn't")).toEqual([
      'is',
      'not',
      'does',
      'not',
      'would',
      'not',
    ]);
  });

  it('expande contracciones irregulares', () => {
    expect(normalizeText("I can't")).toEqual(['i', 'can', 'not']);
    expect(normalizeText('I cannot')).toEqual(['i', 'can', 'not']);
    expect(normalizeText("won't")).toEqual(['will', 'not']);
  });

  it("'s es 'is' tras pronombres y adverbios; si no, posesivo sin apóstrofo", () => {
    expect(normalizeText("It's late, that's fine, what's up")).toEqual([
      'it',
      'is',
      'late',
      'that',
      'is',
      'fine',
      'what',
      'is',
      'up',
    ]);
    expect(normalizeText("Maria's laptop")).toEqual(['marias', 'laptop']);
  });

  it('acepta apóstrofos tipográficos', () => {
    expect(normalizeText('I’m fine, don’t worry')).toEqual(
      normalizeText("I'm fine, don't worry"),
    );
    expect(normalizeText('itʼs')).toEqual(['it', 'is']);
  });

  it('las comillas simples que envuelven no son apóstrofos', () => {
    expect(normalizeText("'hello' 'world'")).toEqual(['hello', 'world']);
    expect(normalizeText("the dogs' bowl")).toEqual(['the', 'dogs', 'bowl']);
  });

  it('los números del 0 al 20 pasan a palabras; los demás se quedan', () => {
    expect(normalizeText('0 1 7 12 20 21 100')).toEqual([
      'zero',
      'one',
      'seven',
      'twelve',
      'twenty',
      '21',
      '100',
    ]);
    expect(normalizeText('a 2-hour delay')).toEqual(
      normalizeText('a two-hour delay'),
    );
    expect(normalizeText('at 3:15')).toEqual(['at', 'three', 'fifteen']);
  });

  it('texto vacío o solo puntuación no da tokens', () => {
    expect(normalizeText('')).toEqual([]);
    expect(normalizeText('   ')).toEqual([]);
    expect(normalizeText('?! — ...')).toEqual([]);
  });

  it('normalizar palabra por palabra da lo mismo que todo el texto', () => {
    const text = "It's a 2-hour delay, isn't it? Let's wait.";
    expect(text.split(/\s+/).flatMap(normalizeWord)).toEqual(
      normalizeText(text),
    );
  });
});

describe('alignTokens', () => {
  it('empareja la subsecuencia común más larga', () => {
    expect(alignTokens(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'd'])).toEqual([
      true,
      false,
      true,
      true,
    ]);
  });

  it('respeta el orden: palabras cambiadas de lugar no cuentan todas', () => {
    expect(alignTokens(['a', 'b', 'c'], ['c', 'b', 'a'])).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('ignora palabras de más en lo que se oyó', () => {
    expect(
      alignTokens(['i', 'need', 'help'], ['um', 'i', 'really', 'need', 'help']),
    ).toEqual([true, true, true]);
  });

  it('cada token oído empareja a lo sumo uno del objetivo', () => {
    expect(alignTokens(['go', 'go', 'go'], ['go'])).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('con listas vacías no empareja nada', () => {
    expect(alignTokens([], ['a'])).toEqual([]);
    expect(alignTokens(['a', 'b'], [])).toEqual([false, false]);
  });
});

describe('qualityFor', () => {
  it('excellent ≥ 0.9, good ≥ 0.6, si no retry', () => {
    expect(QUALITY_THRESHOLDS).toEqual({ excellent: 0.9, good: 0.6 });
    expect(qualityFor(1)).toBe('excellent');
    expect(qualityFor(0.9)).toBe('excellent');
    expect(qualityFor(0.89)).toBe('good');
    expect(qualityFor(0.6)).toBe('good');
    expect(qualityFor(0.59)).toBe('retry');
    expect(qualityFor(0)).toBe('retry');
  });
});

describe('scoreAlternative', () => {
  it('todo igual da 1 y excellent, sin importar mayúsculas ni puntuación', () => {
    expect(
      scoreAlternative(
        'My luggage did not arrive.',
        'my luggage did not arrive',
      ),
    ).toEqual({
      score: 1,
      quality: 'excellent',
      transcript: 'my luggage did not arrive',
      words: [
        { word: 'My', matched: true },
        { word: 'luggage', matched: true },
        { word: 'did', matched: true },
        { word: 'not', matched: true },
        { word: 'arrive.', matched: true },
      ],
    });
  });

  it('marca las palabras que no se oyeron', () => {
    const result = scoreAlternative(
      'I need to book a hotel room.',
      'I need to look a hotel room',
    );
    expect(result.score).toBe(0.86);
    expect(result.quality).toBe('good');
    expect(result.words.map((w) => w.matched)).toEqual([
      true,
      true,
      true,
      false,
      true,
      true,
      true,
    ]);
  });

  it('una contracción del objetivo se empareja con su forma larga y al revés', () => {
    expect(scoreAlternative("I'm late", 'I am late').score).toBe(1);
    expect(scoreAlternative('I am late', "I'm late").score).toBe(1);
    expect(scoreAlternative("Don't worry", 'do not worry').score).toBe(1);
  });

  it('una palabra con varios tokens se marca solo si se emparejan todos', () => {
    const result = scoreAlternative("I don't know", 'I do know');
    expect(result.score).toBe(0.75);
    expect(result.words).toEqual([
      { word: 'I', matched: true },
      { word: "don't", matched: false },
      { word: 'know', matched: true },
    ]);
  });

  it('los números en cifras se emparejan con su palabra', () => {
    expect(
      scoreAlternative('There is a two-hour delay.', 'there is a 2 hour delay')
        .score,
    ).toBe(1);
    expect(scoreAlternative('I have 3 cats', 'I have three cats').score).toBe(
      1,
    );
  });

  it('omite del resultado las palabras que son solo puntuación', () => {
    const result = scoreAlternative('Wait — please!', 'wait please');
    expect(result.words).toEqual([
      { word: 'Wait', matched: true },
      { word: 'please!', matched: true },
    ]);
    expect(result.score).toBe(1);
  });

  it('nada oído da 0 y retry', () => {
    const result = scoreAlternative('hello there', '');
    expect(result).toMatchObject({
      score: 0,
      quality: 'retry',
      transcript: '',
    });
    expect(result.words.every((w) => !w.matched)).toBe(true);
  });

  it('un objetivo sin palabras da 0', () => {
    expect(scoreAlternative('', 'hello')).toEqual({
      score: 0,
      quality: 'retry',
      words: [],
      transcript: 'hello',
    });
  });

  it('una sola palabra: acierto o fallo', () => {
    expect(scoreAlternative('luggage', 'luggage').quality).toBe('excellent');
    expect(scoreAlternative('luggage', 'language').quality).toBe('retry');
  });

  it('umbrales en frases largas: 9/10 excellent, 6/10 good, 5/10 retry', () => {
    const target = 'one two three four five six seven eight nine ten';
    expect(
      scoreAlternative(target, 'one two three four five six seven eight nine'),
    ).toMatchObject({ score: 0.9, quality: 'excellent' });
    expect(
      scoreAlternative(target, 'one two three four five six'),
    ).toMatchObject({ score: 0.6, quality: 'good' });
    expect(scoreAlternative(target, 'one two three four five')).toMatchObject({
      score: 0.5,
      quality: 'retry',
    });
  });
});

describe('scorePronunciation', () => {
  it('se queda con la mejor alternativa', () => {
    const result = scorePronunciation('I need to book a room', [
      'I need to look a room',
      'I need to book a room',
      'eye need to book a room',
    ]);
    expect(result.score).toBe(1);
    expect(result.transcript).toBe('I need to book a room');
  });

  it('en empate, la primera alternativa', () => {
    const result = scorePronunciation('good morning', [
      'good evening',
      'bad morning',
    ]);
    expect(result.score).toBe(0.5);
    expect(result.transcript).toBe('good evening');
  });

  it('sin alternativas da 0 con transcript vacío', () => {
    expect(scorePronunciation('hello', [])).toEqual({
      score: 0,
      quality: 'retry',
      words: [{ word: 'hello', matched: false }],
      transcript: '',
    });
  });
});

describe('ejemplos de la spec', () => {
  it.each([
    ["I'm a QA engineer.", ['i am a qa engineer'], 1, 'excellent'],
    [
      'Could you tell me about yourself?',
      ['could you tell me about your self'],
      0.83,
      'good',
    ],
    ['I have 3 meetings today.', ['i have three meeting today'], 0.8, 'good'],
    ['keyboard', ['key board'], 0, 'retry'],
    ['Where is the train station?', ['where is the station'], 0.8, 'good'],
    ['Nice to meet you.', ['nice to meet you', 'nice to meet'], 1, 'excellent'],
    ['The deadline is tomorrow.', ['the line is tomorrow'], 0.75, 'good'],
  ] as const)('%s', (target, alternatives, score, quality) => {
    expect(scorePronunciation(target, alternatives)).toMatchObject({
      score,
      quality,
      transcript: alternatives[0],
    });
  });

  it('colorea las palabras originales del objetivo', () => {
    expect(
      scorePronunciation('The deadline is tomorrow.', ['the line is tomorrow'])
        .words,
    ).toEqual([
      { word: 'The', matched: true },
      { word: 'deadline', matched: false },
      { word: 'is', matched: true },
      { word: 'tomorrow.', matched: true },
    ]);
    expect(
      scorePronunciation('Are you there?', ['are you there']).words.at(-1),
    ).toEqual({ word: 'there?', matched: true });
  });

  it('redondea el puntaje a 2 decimales', () => {
    expect(scoreAlternative('a b c', 'a b').score).toBe(0.67);
    expect(scoreAlternative('a b c', 'a').score).toBe(0.33);
  });
});
