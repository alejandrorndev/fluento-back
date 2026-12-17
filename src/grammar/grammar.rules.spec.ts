import type { CefrLevel } from '../common/cefr-level.js';
import type { Random } from '../study/exercise.rules.js';
import {
  answerPoints,
  buildAttemptExercises,
  finishBonus,
  gradeAnswer,
  gradeAttempt,
  grammarPoints,
  isOrderCorrect,
  isPassed,
  lacksTranslations,
  lessonStatuses,
  normalizeSentence,
  sameWords,
  sentenceWords,
  withLessonTranslations,
} from './grammar.rules.js';
import type {
  AttemptChoiceExercise,
  AttemptExercise,
  AttemptOrderExercise,
  GrammarChoiceContent,
  GrammarOrderContent,
} from './grammar.types.js';

/** Con este azar, `shuffle` no cambia el orden. */
const IDENTITY: Random = () => 0.999999;

function ids(): () => string {
  let next = 0;
  return () => `id-${++next}`;
}

const choice: GrammarChoiceContent = {
  type: 'choice',
  promptEn: 'They ___ at the office.',
  options: ['is', 'are', 'am', 'be'],
  answer: 'are',
  explanationEs: 'Con they se usa are.',
  translationEs: 'Ellos están en la oficina.',
};

const order: GrammarOrderContent = {
  type: 'order',
  promptEs: 'Ordena: Aprobarás si estudias.',
  words: ['study', 'pass', 'if', 'will', 'you', 'you'],
  answer: 'you will pass if you study',
  alsoAccepted: ['if you study you will pass'],
  explanationEs: null,
};

describe('normalizeSentence', () => {
  it('pasa a minúsculas, colapsa espacios y quita la puntuación final', () => {
    expect(normalizeSentence('  She   is  Tired?! ')).toBe('she is tired');
    expect(normalizeSentence('I am here.')).toBe('i am here');
  });

  it('conserva la puntuación interna', () => {
    expect(normalizeSentence("I'll stay, OK.")).toBe("i'll stay, ok");
  });

  it('sentenceWords separa por espacios; vacía si no hay texto', () => {
    expect(sentenceWords('She is tired.')).toEqual(['she', 'is', 'tired']);
    expect(sentenceWords('  .')).toEqual([]);
  });
});

describe('sameWords', () => {
  it('compara multiconjuntos sin mirar mayúsculas', () => {
    expect(sameWords(['You', 'you', 'pass'], ['pass', 'you', 'YOU'])).toBe(
      true,
    );
    expect(sameWords(['you', 'pass'], ['you', 'you'])).toBe(false);
    expect(sameWords(['a'], ['a', 'a'])).toBe(false);
  });
});

describe('isOrderCorrect', () => {
  it('acepta la respuesta y los otros órdenes, normalizados', () => {
    expect(isOrderCorrect('You will pass if you study.', order)).toBe(true);
    expect(isOrderCorrect('if  you study you will PASS', order)).toBe(true);
    expect(isOrderCorrect('you will study if you pass', order)).toBe(false);
  });
});

describe('buildAttemptExercises', () => {
  it('asigna ids opacos, guarda la respuesta y empieza sin resultado', () => {
    const [c, o] = buildAttemptExercises([choice, order], IDENTITY, ids());
    expect(c).toEqual({
      exerciseId: 'id-1',
      type: 'choice',
      promptEn: choice.promptEn,
      options: [
        { optionId: 'id-2', text: 'is' },
        { optionId: 'id-3', text: 'are' },
        { optionId: 'id-4', text: 'am' },
        { optionId: 'id-5', text: 'be' },
      ],
      answer: 'are',
      explanationEs: 'Con they se usa are.',
      translationEs: 'Ellos están en la oficina.',
      outcome: null,
    });
    expect(o).toMatchObject({
      exerciseId: 'id-6',
      type: 'order',
      answer: order.answer,
      alsoAccepted: ['if you study you will pass'],
      explanationEs: null,
      outcome: null,
    });
    expect((o as AttemptOrderExercise).words.map((w) => w.text)).toEqual([
      'study',
      'pass',
      'if',
      'will',
      'you',
      'you',
    ]);
  });

  it('baraja las opciones con el azar dado', () => {
    const [c] = buildAttemptExercises([choice], () => 0, ids());
    expect((c as AttemptChoiceExercise).options.map((o) => o.text)).toEqual([
      'are',
      'am',
      'be',
      'is',
    ]);
  });

  it('vuelve a barajar un order que salió ya resuelto', () => {
    const solved: GrammarOrderContent = {
      ...order,
      words: ['you', 'will', 'pass', 'if', 'you', 'study'],
    };
    // Primero identidad (sale resuelto) y después siempre 0.
    let calls = 0;
    const random: Random = () => (calls++ < 5 ? 0.999999 : 0);
    const [o] = buildAttemptExercises([solved], random, ids());
    const sentence = (o as AttemptOrderExercise).words
      .map((w) => w.text)
      .join(' ');
    expect(sentence).toBe('will pass if you study you');
    expect(isOrderCorrect(sentence, order)).toBe(false);
  });
});

describe('withLessonTranslations', () => {
  /** Ejercicios de un intento creado antes de `translationEs`. */
  function legacyAttempt(): AttemptExercise[] {
    return buildAttemptExercises([choice, order], IDENTITY, ids()).map(
      (exercise) => {
        if (exercise.type !== 'choice') return exercise;
        const { translationEs: _omitted, ...legacy } = exercise;
        return legacy as unknown as AttemptExercise;
      },
    );
  }

  it('toma la traducción del choice de la lección con igual promptEn y answer', () => {
    const exercises = legacyAttempt();
    expect(lacksTranslations(exercises)).toBe(true);

    const filled = withLessonTranslations(exercises, [order, choice]);

    expect(filled[0]).toEqual({
      ...exercises[0],
      translationEs: 'Ellos están en la oficina.',
    });
    expect(lacksTranslations(filled)).toBe(false);
    // No muta la entrada.
    expect(exercises[0]).not.toHaveProperty('translationEs');
  });

  it('si la lección cambió la frase o la respuesta, queda null', () => {
    const exercises = legacyAttempt();

    const otherPrompt = withLessonTranslations(exercises, [
      { ...choice, promptEn: 'They ___ in the office.' },
    ]);
    const otherAnswer = withLessonTranslations(exercises, [
      { ...choice, answer: 'is' },
    ]);
    const noLesson = withLessonTranslations(exercises, []);

    expect(otherPrompt[0]).toMatchObject({
      type: 'choice',
      translationEs: null,
    });
    expect(otherAnswer[0]).toMatchObject({
      type: 'choice',
      translationEs: null,
    });
    expect(noLesson[0]).toMatchObject({ type: 'choice', translationEs: null });
  });

  it('deja el order intacto', () => {
    const exercises = legacyAttempt();

    const filled = withLessonTranslations(exercises, [choice, order]);

    expect(filled[1]).toBe(exercises[1]);
    expect(filled[1]).not.toHaveProperty('translationEs');
  });

  it('no pisa una traducción ya guardada', () => {
    const exercises = buildAttemptExercises([choice], IDENTITY, ids());
    const saved = { ...exercises[0], translationEs: 'Guardada.' };

    const filled = withLessonTranslations([saved], [choice]);

    expect(filled[0]).toBe(saved);
    expect(filled[0]).toMatchObject({ translationEs: 'Guardada.' });
  });

  it('conserva el resto del ejercicio, incluido lo respondido', () => {
    const [legacy] = legacyAttempt();
    const answered = {
      ...legacy,
      outcome: { answerGiven: 'is', correct: false },
    } as AttemptExercise;

    const [filled] = withLessonTranslations([answered], [choice]);

    expect(filled).toEqual({
      ...answered,
      translationEs: 'Ellos están en la oficina.',
    });
  });
});

describe('gradeAttempt', () => {
  const [c, o] = buildAttemptExercises([choice, order], IDENTITY, ids()) as [
    AttemptChoiceExercise,
    AttemptOrderExercise,
  ];
  const optionId = (text: string) =>
    c.options.find((option) => option.text === text)!.optionId;
  /** Ids de las fichas para armar `sentence` (las repetidas, en orden). */
  const wordIdsFor = (sentence: string) => {
    const left = [...o.words];
    return sentence.split(' ').map((text) => {
      const index = left.findIndex((w) => w.text === text);
      return left.splice(index, 1)[0].wordId;
    });
  };

  it('corrige choice y order, en el orden de los ejercicios', () => {
    const result = gradeAttempt(
      [c, o],
      [
        {
          exerciseId: o.exerciseId,
          wordIds: wordIdsFor('if you study you will pass'),
        },
        { exerciseId: c.exerciseId, optionId: optionId('is') },
      ],
    );
    expect(result).toEqual({
      ok: true,
      outcomes: [
        { answerGiven: 'is', correct: false },
        { answerGiven: 'if you study you will pass', correct: true },
      ],
    });
  });

  it('un order mal armado es incorrecto', () => {
    const result = gradeAttempt(
      [c, o],
      [
        { exerciseId: c.exerciseId, optionId: optionId('are') },
        {
          exerciseId: o.exerciseId,
          wordIds: wordIdsFor('you will study if you pass'),
        },
      ],
    );
    expect(result).toEqual({
      ok: true,
      outcomes: [
        { answerGiven: 'are', correct: true },
        { answerGiven: 'you will study if you pass', correct: false },
      ],
    });
  });

  it('rechaza respuestas que faltan, sobran o no son del intento', () => {
    const result = gradeAttempt(
      [c, o],
      [
        { exerciseId: c.exerciseId, optionId: optionId('are') },
        { exerciseId: c.exerciseId, optionId: optionId('is') },
        { exerciseId: 'otro', optionId: optionId('is') },
      ],
    );
    expect(result).toEqual({
      ok: false,
      problems: [
        {
          field: 'answers[1].exerciseId',
          message: 'el ejercicio ya tiene una respuesta',
        },
        {
          field: 'answers[2].exerciseId',
          message: 'no es un ejercicio del intento',
        },
        {
          field: 'answers',
          message: `falta la respuesta del ejercicio 2 (${o.exerciseId})`,
        },
      ],
    });
  });

  it('rechaza campos que no corresponden al tipo o ids ajenos', () => {
    const result = gradeAttempt(
      [c, o],
      [
        { exerciseId: c.exerciseId, optionId: 'nope', wordIds: [] },
        { exerciseId: o.exerciseId, optionId: optionId('is') },
      ],
    );
    expect(result.ok).toBe(false);
    expect(!result.ok && result.problems.map((p) => p.field)).toEqual([
      'answers[0].wordIds',
      'answers[0].optionId',
      'answers[1].optionId',
      'answers[1].wordIds',
    ]);
  });

  it('un order debe usar cada ficha exactamente una vez', () => {
    const all = o.words.map((w) => w.wordId);
    for (const wordIds of [
      all.slice(1),
      [...all.slice(1), all[1]],
      [...all.slice(1), 'ajeno'],
    ]) {
      const result = gradeAttempt([o], [{ exerciseId: o.exerciseId, wordIds }]);
      expect(result).toEqual({
        ok: false,
        problems: [
          {
            field: 'answers[0].wordIds',
            message: 'debe usar cada palabra del ejercicio exactamente una vez',
          },
        ],
      });
    }
  });

  it('choice sin optionId es un problema', () => {
    expect(gradeAttempt([c], [{ exerciseId: c.exerciseId }])).toEqual({
      ok: false,
      problems: [
        {
          field: 'answers[0].optionId',
          message: 'es obligatorio en un ejercicio choice',
        },
      ],
    });
  });
});

describe('gradeAnswer', () => {
  const [c, o] = buildAttemptExercises([choice, order], IDENTITY, ids()) as [
    AttemptChoiceExercise,
    AttemptOrderExercise,
  ];
  const optionId = (text: string) =>
    c.options.find((option) => option.text === text)!.optionId;
  const wordIdsFor = (sentence: string) => {
    const left = [...o.words];
    return sentence.split(' ').map((text) => {
      const index = left.findIndex((w) => w.text === text);
      return left.splice(index, 1)[0].wordId;
    });
  };

  it('corrige un choice: acierto y fallo', () => {
    expect(
      gradeAnswer(c, { exerciseId: c.exerciseId, optionId: optionId('are') }),
    ).toEqual({ ok: true, outcome: { answerGiven: 'are', correct: true } });
    expect(
      gradeAnswer(c, { exerciseId: c.exerciseId, optionId: optionId('is') }),
    ).toEqual({ ok: true, outcome: { answerGiven: 'is', correct: false } });
  });

  it('corrige un order, con otro orden aceptado', () => {
    expect(
      gradeAnswer(o, {
        exerciseId: o.exerciseId,
        wordIds: wordIdsFor('if you study you will pass'),
      }),
    ).toEqual({
      ok: true,
      outcome: { answerGiven: 'if you study you will pass', correct: true },
    });
    expect(
      gradeAnswer(o, {
        exerciseId: o.exerciseId,
        wordIds: o.words.map((w) => w.wordId),
      }),
    ).toMatchObject({ ok: true, outcome: { correct: false } });
  });

  it('sin prefijo, los campos son `optionId` y `wordIds`', () => {
    expect(gradeAnswer(c, { exerciseId: c.exerciseId })).toEqual({
      ok: false,
      problems: [
        { field: 'optionId', message: 'es obligatorio en un ejercicio choice' },
      ],
    });
    expect(
      gradeAnswer(c, { exerciseId: c.exerciseId, optionId: 'nope' }),
    ).toMatchObject({ ok: false, problems: [{ field: 'optionId' }] });
    expect(
      gradeAnswer(c, {
        exerciseId: c.exerciseId,
        optionId: optionId('are'),
        wordIds: [],
      }),
    ).toMatchObject({ ok: false, problems: [{ field: 'wordIds' }] });
    expect(
      gradeAnswer(o, {
        exerciseId: o.exerciseId,
        wordIds: o.words.slice(1).map((w) => w.wordId),
      }),
    ).toMatchObject({ ok: false, problems: [{ field: 'wordIds' }] });
    expect(
      gradeAnswer(
        o,
        {
          exerciseId: o.exerciseId,
          optionId: optionId('are'),
          wordIds: o.words.map((w) => w.wordId),
        },
        'answers[3].',
      ),
    ).toMatchObject({
      ok: false,
      problems: [{ field: 'answers[3].optionId' }],
    });
    expect(gradeAnswer(o, { exerciseId: o.exerciseId })).toMatchObject({
      ok: false,
      problems: [{ field: 'wordIds' }],
    });
  });
});

describe('answerPoints y finishBonus', () => {
  it('5 por acierto al responder; 20 de bono solo en la primera aprobación', () => {
    expect(answerPoints(true)).toBe(5);
    expect(answerPoints(false)).toBe(0);
    expect(finishBonus(true)).toBe(20);
    expect(finishBonus(false)).toBe(0);
  });
});

describe('isPassed y grammarPoints', () => {
  it('aprueba con 70 % o más', () => {
    expect(isPassed(7, 10)).toBe(true);
    expect(isPassed(6, 10)).toBe(false);
    expect(isPassed(10, 10)).toBe(true);
    expect(isPassed(0, 0)).toBe(false);
  });

  it('5 por acierto y 20 de bono la primera vez', () => {
    expect(grammarPoints(8, true)).toBe(60);
    expect(grammarPoints(8, false)).toBe(40);
    expect(grammarPoints(0, false)).toBe(0);
  });
});

describe('lessonStatuses', () => {
  // Como el contenido real: dos lecciones por nivel (A1, A2, B1), sin B2.
  const lessons = [
    { id: 'a1-1', cefrLevel: 'A1' as const },
    { id: 'a1-2', cefrLevel: 'A1' as const },
    { id: 'a2-1', cefrLevel: 'A2' as const },
    { id: 'a2-2', cefrLevel: 'A2' as const },
    { id: 'b1-1', cefrLevel: 'B1' as const },
    { id: 'b1-2', cefrLevel: 'B1' as const },
  ];
  const statuses = (passed: string[], level: CefrLevel) =>
    lessonStatuses(lessons, new Set(passed), level).map((s) => s.status);

  it('A1: camino secuencial por A1 y el reto A2; B1 bloqueado por nivel', () => {
    expect(lessonStatuses(lessons, new Set(), 'A1')).toEqual([
      { status: 'available', levelState: 'available', review: false },
      { status: 'locked', levelState: 'available', review: false },
      { status: 'locked', levelState: 'challenge', review: false },
      { status: 'locked', levelState: 'challenge', review: false },
      { status: 'locked', levelState: 'locked', review: false },
      { status: 'locked', levelState: 'locked', review: false },
    ]);
  });

  it('A1: aprobar abre la siguiente; la primera del reto exige la última de su nivel', () => {
    expect(statuses(['a1-1'], 'A1')).toEqual([
      'passed',
      'available',
      'locked',
      'locked',
      'locked',
      'locked',
    ]);
    expect(statuses(['a1-1', 'a1-2'], 'A1')).toEqual([
      'passed',
      'passed',
      'available',
      'locked',
      'locked',
      'locked',
    ]);
  });

  it('el reto sigue secuencial y nunca abre el nivel bloqueado', () => {
    expect(statuses(['a1-1', 'a1-2', 'a2-1', 'a2-2'], 'A1')).toEqual([
      'passed',
      'passed',
      'passed',
      'passed',
      'locked',
      'locked',
    ]);
  });

  it('B1: A1 y A2 son repaso, abiertos sin orden; el camino empieza en B1', () => {
    const states = lessonStatuses(lessons, new Set(['a2-2']), 'B1');
    expect(states.slice(0, 4)).toEqual([
      { status: 'available', levelState: 'available', review: true },
      { status: 'available', levelState: 'available', review: true },
      { status: 'available', levelState: 'available', review: true },
      { status: 'passed', levelState: 'available', review: true },
    ]);
    expect(states.slice(4)).toEqual([
      { status: 'available', levelState: 'available', review: false },
      { status: 'locked', levelState: 'available', review: false },
    ]);
  });

  it('A2: A1 es repaso; B1 (reto) exige aprobar la última de A2', () => {
    expect(statuses(['a2-1'], 'A2')).toEqual([
      'available',
      'available',
      'passed',
      'available',
      'locked',
      'locked',
    ]);
    expect(statuses(['a2-1', 'a2-2'], 'A2')).toEqual([
      'available',
      'available',
      'passed',
      'passed',
      'available',
      'locked',
    ]);
  });

  it('B2: todo es repaso (no hay lecciones B2)', () => {
    const states = lessonStatuses(lessons, new Set(['b1-1']), 'B2');
    expect(states.every((s) => s.review)).toBe(true);
    expect(states.map((s) => s.status)).toEqual([
      'available',
      'available',
      'available',
      'available',
      'passed',
      'available',
    ]);
  });

  it('sin lecciones de su nivel, la primera del reto queda abierta', () => {
    const noA2 = lessons.filter((lesson) => lesson.cefrLevel !== 'A2');
    expect(lessonStatuses(noA2, new Set(), 'A2')).toEqual([
      { status: 'available', levelState: 'available', review: true },
      { status: 'available', levelState: 'available', review: true },
      { status: 'available', levelState: 'challenge', review: false },
      { status: 'locked', levelState: 'challenge', review: false },
    ]);
  });

  it('una aprobada de nivel bloqueado (tras bajar de nivel) sigue locked', () => {
    expect(statuses(['b1-1'], 'A1')).toEqual([
      'available',
      'locked',
      'locked',
      'locked',
      'locked',
      'locked',
    ]);
  });

  it('sin lecciones, lista vacía', () => {
    expect(lessonStatuses([], new Set(), 'A1')).toEqual([]);
  });
});
