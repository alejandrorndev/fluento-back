import { jest } from '@jest/globals';
import type { DataSource, EntityManager } from 'typeorm';
import { FakeClock } from '../common/clock/testing/fake-clock.js';
import type { ProgressUpdateDto } from '../progress-award/dto/progress-update.dto.js';
import type { ProgressAwardService } from '../progress-award/progress-award.service.js';
import type { CefrLevel } from '../common/cefr-level.js';
import { User } from '../users/user.entity.js';
import { GrammarAttempt } from './grammar-attempt.entity.js';
import { GrammarLesson } from './grammar-lesson.entity.js';
import { GrammarService } from './grammar.service.js';
import type {
  AttemptChoiceExercise,
  AttemptExercise,
  AttemptOrderExercise,
  GrammarExerciseContent,
} from './grammar.types.js';

const USER = {
  id: 'user-1',
  timezone: 'America/Bogota',
  cefrLevel: 'A1',
} as User;
const TRANSLATION = 'Ellos están en la oficina.';

const CONTENT: GrammarExerciseContent[] = [
  {
    type: 'choice',
    promptEn: 'They ___ at the office.',
    options: ['is', 'are', 'am', 'be'],
    answer: 'are',
    explanationEs: 'Con they se usa are.',
    translationEs: TRANSLATION,
  },
  {
    type: 'order',
    promptEs: 'Ordena: Ella está cansada.',
    words: ['tired', 'is', 'she'],
    answer: 'She is tired.',
    alsoAccepted: [],
    explanationEs: null,
  },
];

function lesson(): GrammarLesson {
  return {
    id: 'lesson-1',
    slug: 'verb-to-be',
    order: 1,
    title: 'El verbo to be',
    cefrLevel: 'A1',
    summaryEs: 'Quién eres.',
    content: { explanationEs: ['Uno.', 'Dos.'], table: null, examples: [] },
    exercises: CONTENT,
  } as unknown as GrammarLesson;
}

function choiceExercise(
  over: Partial<AttemptChoiceExercise> = {},
): AttemptChoiceExercise {
  return {
    exerciseId: 'ex-choice',
    type: 'choice',
    promptEn: 'They ___ at the office.',
    options: [
      { optionId: 'opt-is', text: 'is' },
      { optionId: 'opt-are', text: 'are' },
      { optionId: 'opt-am', text: 'am' },
      { optionId: 'opt-be', text: 'be' },
    ],
    answer: 'are',
    explanationEs: 'Con they se usa are.',
    translationEs: TRANSLATION,
    outcome: null,
    ...over,
  };
}

function orderExercise(): AttemptOrderExercise {
  return {
    exerciseId: 'ex-order',
    type: 'order',
    promptEs: 'Ordena: Ella está cansada.',
    words: [
      { wordId: 'w-is', text: 'is' },
      { wordId: 'w-she', text: 'she' },
      { wordId: 'w-tired', text: 'tired' },
    ],
    answer: 'She is tired.',
    alsoAccepted: [],
    explanationEs: null,
    outcome: null,
  };
}

/** Intento guardado antes de `translationEs`: su JSON no trae el campo. */
function legacyChoiceExercise(): AttemptExercise {
  const { translationEs: _omitted, ...legacy } = choiceExercise();
  return legacy as unknown as AttemptExercise;
}

function attempt(exercises: AttemptExercise[]): GrammarAttempt {
  return {
    id: 'attempt-1',
    userId: USER.id,
    lessonId: 'lesson-1',
    lesson: lesson(),
    exercises,
    status: 'open',
    score: null,
    total: exercises.length,
    pointsAwarded: 0,
    startedAt: new Date(),
    submittedAt: null,
  } as GrammarAttempt;
}

function progressDto(points: number): ProgressUpdateDto {
  return {
    pointsAwarded: points,
    dailyBonus: 0,
    totalPoints: 100 + points,
    gameLevel: 2,
    currentStreak: 3,
    streakExtended: false,
    newAchievements: [],
  };
}

/** `current`: el intento que devuelve `findOne` (null: no hay abierto). */
function setup(current: GrammarAttempt | null) {
  const save = jest.fn(<T>(entity: T) => Promise.resolve(entity));
  const findOne = jest.fn((entity: unknown, _options?: unknown) =>
    Promise.resolve(entity === GrammarLesson ? lesson() : current),
  );
  const manager = {
    find: jest.fn((entity: unknown) =>
      Promise.resolve(entity === GrammarLesson ? [lesson()] : []),
    ),
    findBy: jest.fn(() => Promise.resolve([])),
    findOne,
    create: jest.fn((_entity: unknown, data: object) => ({
      id: 'attempt-new',
      ...data,
    })),
    save,
  } as unknown as EntityManager;
  const dataSource = {
    manager,
    transaction: (fn: (m: EntityManager) => unknown) => fn(manager),
  } as unknown as DataSource;
  const progressAward = {
    award: jest.fn((_m: EntityManager, _u: User, points: number) =>
      Promise.resolve(progressDto(points)),
    ),
  } as unknown as ProgressAwardService;
  const service = new GrammarService(
    dataSource,
    progressAward,
    new FakeClock(),
    () => 0.5,
  );
  return { service, manager, save, findOne };
}

describe('GrammarService: translationEs', () => {
  it('al crear un intento copia translationEs al ejercicio choice guardado', async () => {
    const { service, save } = setup(null);

    const { attempt: dto, created } = await service.startAttempt(
      USER,
      'verb-to-be',
    );

    expect(created).toBe(true);
    const saved = save.mock.calls[0][0] as GrammarAttempt;
    expect(saved.exercises[0]).toMatchObject({
      type: 'choice',
      translationEs: TRANSLATION,
    });
    expect(saved.exercises[1]).not.toHaveProperty('translationEs');
    // El intento recién creado no la expone.
    expect(JSON.stringify(dto)).not.toContain(TRANSLATION);
    expect(dto.exercises[0]).not.toHaveProperty('translationEs');
  });

  it('el intento en curso no muestra la traducción de los ejercicios sin responder', async () => {
    const { service } = setup(attempt([choiceExercise(), orderExercise()]));

    const dto = await service.getAttempt(USER, 'attempt-1');

    expect(JSON.stringify(dto)).not.toContain(TRANSLATION);
    expect(dto.exercises[0]).not.toHaveProperty('translationEs');
    expect(dto.results).toEqual([]);
  });

  it('al responder bien, el resultado trae translationEs', async () => {
    const { service } = setup(attempt([choiceExercise(), orderExercise()]));

    const response = await service.answer(USER, 'attempt-1', {
      exerciseId: 'ex-choice',
      optionId: 'opt-are',
    });

    expect(response.result).toMatchObject({
      correct: true,
      translationEs: TRANSLATION,
    });
  });

  it('al responder mal, el resultado también trae translationEs', async () => {
    const { service } = setup(attempt([choiceExercise(), orderExercise()]));

    const response = await service.answer(USER, 'attempt-1', {
      exerciseId: 'ex-choice',
      optionId: 'opt-is',
    });

    expect(response.result).toMatchObject({
      correct: false,
      answerGiven: 'is',
      translationEs: TRANSLATION,
    });
  });

  it('en order translationEs es null', async () => {
    const { service } = setup(attempt([choiceExercise(), orderExercise()]));

    const response = await service.answer(USER, 'attempt-1', {
      exerciseId: 'ex-order',
      wordIds: ['w-she', 'w-is', 'w-tired'],
    });

    expect(response.result).toMatchObject({
      type: 'order',
      correct: true,
      translationEs: null,
    });
  });

  it('en un intento antiguo sin el campo, el resultado toma la traducción de la lección y queda guardada', async () => {
    const { service, findOne, save } = setup(
      attempt([legacyChoiceExercise(), orderExercise()]),
    );

    const response = await service.answer(USER, 'attempt-1', {
      exerciseId: 'ex-choice',
      optionId: 'opt-are',
    });

    expect(response.result.translationEs).toBe(TRANSLATION);
    expect(findOne).toHaveBeenCalledWith(
      GrammarLesson,
      expect.objectContaining({ where: { id: 'lesson-1' } }),
    );
    const saved = save.mock.calls[0][0] as GrammarAttempt;
    expect(saved.exercises[0]).toMatchObject({ translationEs: TRANSLATION });
    expect(saved.exercises[1]).not.toHaveProperty('translationEs');
  });

  it('en un intento antiguo cuya frase cambió en la lección, translationEs es null', async () => {
    const legacy = {
      ...legacyChoiceExercise(),
      promptEn: 'They ___ at home.',
    } as AttemptExercise;
    const { service } = setup(attempt([legacy]));

    const response = await service.answer(USER, 'attempt-1', {
      exerciseId: 'ex-choice',
      optionId: 'opt-are',
    });

    expect(response.result.translationEs).toBeNull();
  });

  it('un intento que ya trae las traducciones no consulta la lección', async () => {
    const { service, findOne } = setup(
      attempt([choiceExercise(), orderExercise()]),
    );

    await service.answer(USER, 'attempt-1', {
      exerciseId: 'ex-choice',
      optionId: 'opt-are',
    });

    expect(findOne).toHaveBeenCalledTimes(1);
    expect(findOne).not.toHaveBeenCalledWith(GrammarLesson, expect.anything());
  });

  it('al continuar un intento antiguo, lo respondido trae la traducción de la lección y lo pendiente no', async () => {
    const answered = {
      ...legacyChoiceExercise(),
      outcome: { answerGiven: 'is', correct: false },
    } as AttemptExercise;
    const pending = {
      ...legacyChoiceExercise(),
      exerciseId: 'ex-choice-2',
    };
    const { service, save } = setup(attempt([answered, pending]));

    const dto = await service.getAttempt(USER, 'attempt-1');

    expect(dto.results).toEqual([
      expect.objectContaining({
        exerciseId: 'ex-choice',
        translationEs: TRANSLATION,
      }),
    ]);
    expect(dto.exercises[1]).not.toHaveProperty('translationEs');
    expect(JSON.stringify(dto.exercises)).not.toContain(TRANSLATION);
    // Leer no guarda nada.
    expect(save).not.toHaveBeenCalled();
  });

  it('al reanudar con startAttempt un intento antiguo, lo respondido trae la traducción', async () => {
    const answered = {
      ...legacyChoiceExercise(),
      outcome: { answerGiven: 'are', correct: true },
    } as AttemptExercise;
    const { service } = setup(attempt([answered, orderExercise()]));

    const { attempt: dto, created } = await service.startAttempt(
      USER,
      'verb-to-be',
    );

    expect(created).toBe(false);
    expect(dto.results[0]).toMatchObject({ translationEs: TRANSLATION });
  });

  it('al continuar, solo los ejercicios ya respondidos traen la traducción', async () => {
    const { service } = setup(
      attempt([
        choiceExercise({ outcome: { answerGiven: 'are', correct: true } }),
        choiceExercise({
          exerciseId: 'ex-choice-2',
          translationEs: 'Otra traducción.',
        }),
      ]),
    );

    const dto = await service.getAttempt(USER, 'attempt-1');

    expect(dto.results).toEqual([
      expect.objectContaining({
        exerciseId: 'ex-choice',
        translationEs: TRANSLATION,
      }),
    ]);
    expect(JSON.stringify(dto)).not.toContain('Otra traducción.');
  });

  it('al terminar, cada resultado choice trae su traducción (también en un intento antiguo)', async () => {
    const { service, manager } = setup(
      attempt([
        choiceExercise({ outcome: { answerGiven: 'is', correct: false } }),
        { ...orderExercise(), outcome: { answerGiven: 'x', correct: false } },
        // Intento antiguo: la toma de la lección.
        {
          ...legacyChoiceExercise(),
          exerciseId: 'ex-legacy',
          outcome: { answerGiven: 'are', correct: true },
        },
      ]),
    );
    (manager as unknown as { createQueryBuilder: unknown }).createQueryBuilder =
      () => {
        const chain = {
          insert: () => chain,
          into: () => chain,
          values: () => chain,
          orIgnore: () => chain,
          execute: () => Promise.resolve({}),
        };
        return chain;
      };
    (manager as unknown as { findOneOrFail: unknown }).findOneOrFail = () =>
      Promise.resolve({ attempts: 0, bestScore: 0, passedAt: null });

    const result = await service.submit(USER, 'attempt-1');

    expect(result.results.map((r) => r.translationEs)).toEqual([
      TRANSLATION,
      null,
      TRANSLATION,
    ]);
  });
});

// ---------------------------------------------------------------------------
// Camino según el nivel (fase 7)
// ---------------------------------------------------------------------------

/** Lección `slug` de nivel `level` en la posición `order`. */
function levelLesson(slug: string, level: CefrLevel, order: number) {
  return {
    ...lesson(),
    id: slug,
    slug,
    order,
    title: `Lección ${slug}`,
    cefrLevel: level,
  };
}

const PATH = [
  levelLesson('a1-1', 'A1', 1),
  levelLesson('a1-2', 'A1', 2),
  levelLesson('a2-1', 'A2', 3),
  levelLesson('b1-1', 'B1', 4),
];

function userAt(level: CefrLevel): User {
  return { ...USER, cefrLevel: level };
}

/**
 * Servicio con el camino `PATH`, las lecciones aprobadas `passed` y, si se
 * da, un intento abierto `open` (el que devuelve `findOne`).
 */
function levelSetup(passed: string[], open: GrammarAttempt | null = null) {
  const progress = passed.map((lessonId) => ({
    lessonId,
    bestScore: 2,
    passedAt: new Date(),
  }));
  const findOneOrFail = jest.fn((entity: unknown, _options?: unknown) =>
    Promise.resolve(
      entity === User
        ? { id: USER.id, cefrLevel: 'A2' }
        : { attempts: 0, bestScore: 0, passedAt: null },
    ),
  );
  const manager = {
    find: jest.fn((entity: unknown) =>
      Promise.resolve(entity === GrammarLesson ? PATH : []),
    ),
    findBy: jest.fn(() => Promise.resolve(progress)),
    findOne: jest.fn(() => Promise.resolve(open)),
    findOneOrFail,
    create: jest.fn((_entity: unknown, data: object) => ({
      id: 'attempt-new',
      ...data,
    })),
    save: jest.fn(<T>(entity: T) => Promise.resolve(entity)),
    createQueryBuilder: () => {
      const chain = {
        insert: () => chain,
        into: () => chain,
        values: () => chain,
        orIgnore: () => chain,
        execute: () => Promise.resolve({}),
      };
      return chain;
    },
  } as unknown as EntityManager;
  const dataSource = {
    manager,
    transaction: (fn: (m: EntityManager) => unknown) => fn(manager),
  } as unknown as DataSource;
  const progressAward = {
    award: jest.fn((_m: EntityManager, _u: User, points: number) =>
      Promise.resolve(progressDto(points)),
    ),
  } as unknown as ProgressAwardService;
  const service = new GrammarService(
    dataSource,
    progressAward,
    new FakeClock(),
    () => 0.5,
  );
  return { service, manager, progress, findOneOrFail };
}

describe('GrammarService: camino según el nivel', () => {
  it('list trae levelState y review de cada lección', async () => {
    const { service } = levelSetup([]);
    const list = await service.list(userAt('A2'));
    expect(
      list.map(({ slug, status, levelState, review }) => ({
        slug,
        status,
        levelState,
        review,
      })),
    ).toEqual([
      {
        slug: 'a1-1',
        status: 'available',
        levelState: 'available',
        review: true,
      },
      {
        slug: 'a1-2',
        status: 'available',
        levelState: 'available',
        review: true,
      },
      {
        slug: 'a2-1',
        status: 'available',
        levelState: 'available',
        review: false,
      },
      {
        slug: 'b1-1',
        status: 'locked',
        levelState: 'challenge',
        review: false,
      },
    ]);
  });

  it('summary: nextLesson es la primera abierta de su camino, sin el repaso', async () => {
    const { service } = levelSetup([]);
    const summary = await service.summary(userAt('A2'));
    expect(summary.nextLesson?.slug).toBe('a2-1');
    expect(summary.total).toBe(4);
  });

  it('summary con solo el id lee el nivel del usuario', async () => {
    const { service, findOneOrFail } = levelSetup([]);
    const summary = await service.summary(USER.id);
    expect(findOneOrFail).toHaveBeenCalledWith(
      User,
      expect.objectContaining({ where: { id: USER.id } }),
    );
    expect(summary.nextLesson?.slug).toBe('a2-1');
  });

  it('summary: si solo queda repaso, nextLesson es null', async () => {
    const { service } = levelSetup(['b1-1']);
    const summary = await service.summary(userAt('B2'));
    expect(summary.nextLesson).toBeNull();
    expect(summary.passed).toBe(1);
  });

  it('detail de una lección bloqueada por nivel responde con levelState locked (D7)', async () => {
    const { service } = levelSetup([]);
    await expect(service.detail(userAt('A1'), 'b1-1')).resolves.toMatchObject({
      slug: 'b1-1',
      status: 'locked',
      levelState: 'locked',
    });
  });

  it('startAttempt de una lección bloqueada por nivel da CONTENT_LEVEL_LOCKED con requiredLevel', async () => {
    const { service } = levelSetup([]);
    await expect(
      service.startAttempt(userAt('A1'), 'b1-1'),
    ).rejects.toMatchObject({
      code: 'CONTENT_LEVEL_LOCKED',
      details: { requiredLevel: 'A2' },
    });
  });

  it('detail de una lección del camino sin la anterior aprobada da GRAMMAR_LESSON_LOCKED', async () => {
    const { service } = levelSetup([]);
    await expect(service.detail(userAt('A1'), 'a1-2')).rejects.toMatchObject({
      code: 'GRAMMAR_LESSON_LOCKED',
    });
  });

  it('una lección de repaso se abre sin aprobar las anteriores', async () => {
    const { service } = levelSetup([]);
    const dto = await service.detail(userAt('B1'), 'a2-1');
    expect(dto).toMatchObject({ status: 'available', review: true });
  });

  it('startAttempt devuelve el intento abierto aunque la lección quedó bloqueada por nivel (D7)', async () => {
    const open = { ...attempt([choiceExercise()]), lessonId: 'b1-1' };
    const { service } = levelSetup([], open);
    const result = await service.startAttempt(userAt('A1'), 'b1-1');
    expect(result).toMatchObject({ created: false });
    expect(result.attempt.id).toBe('attempt-1');
  });

  it('startAttempt no crea un intento nuevo de una lección bloqueada por nivel', async () => {
    const { service } = levelSetup([]);
    await expect(
      service.startAttempt(userAt('A1'), 'b1-1'),
    ).rejects.toMatchObject({ code: 'CONTENT_LEVEL_LOCKED' });
  });

  it('terminar un intento abierto de una lección bloqueada por nivel funciona (D7)', async () => {
    const answered = choiceExercise({
      outcome: { answerGiven: 'are', correct: true },
    });
    const open = { ...attempt([answered]), lessonId: 'b1-1' };
    const { service } = levelSetup([], open);
    const result = await service.submit(userAt('A1'), 'attempt-1');
    expect(result).toMatchObject({ passed: true, unlockedLesson: null });
  });

  it('al aprobar la última de su nivel, unlockedLesson es la primera del reto', async () => {
    const answered = choiceExercise({
      outcome: { answerGiven: 'are', correct: true },
    });
    const open = { ...attempt([answered]), lessonId: 'a1-2' };
    const { service, progress } = levelSetup(['a1-1'], open);
    const save = jest.fn(<T>(entity: T) => {
      // La aprobación queda guardada antes de calcular el camino nuevo.
      const row = entity as { passedAt?: Date | null };
      if (row.passedAt) {
        progress.push({
          lessonId: 'a1-2',
          bestScore: 1,
          passedAt: row.passedAt,
        });
      }
      return Promise.resolve(entity);
    });
    (
      service as unknown as { dataSource: { manager: { save: unknown } } }
    ).dataSource.manager.save = save;
    const result = await service.submit(userAt('A1'), 'attempt-1');
    expect(result.unlockedLesson).toEqual({
      slug: 'a2-1',
      title: 'Lección a2-1',
    });
  });

  it('aprobar una lección de repaso no abre ninguna', async () => {
    const answered = choiceExercise({
      outcome: { answerGiven: 'are', correct: true },
    });
    const open = { ...attempt([answered]), lessonId: 'a1-1' };
    const { service } = levelSetup([], open);
    const result = await service.submit(userAt('B1'), 'attempt-1');
    expect(result).toMatchObject({ firstPass: true, unlockedLesson: null });
  });
});
