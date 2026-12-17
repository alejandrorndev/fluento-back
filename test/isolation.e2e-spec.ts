import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { CLOCK } from '../src/common/clock/clock.js';
import { FakeClock } from '../src/common/clock/testing/fake-clock.js';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import type {
  DialogueNodeDto,
  DialogueRunDto,
} from '../src/dialogues/dto/dialogues.dto.js';
import type {
  GrammarAttemptDto,
  GrammarExerciseDto,
} from '../src/grammar/dto/grammar.dto.js';
import type { ListeningSessionDto } from '../src/listening/dto/listening.dto.js';
import type { PronunciationSessionDto } from '../src/pronunciation/dto/pronunciation.dto.js';
import { runSeed } from '../src/seed/run-seed.js';
import type { StoryRunDto } from '../src/stories/dto/stories.dto.js';
import type { StudySessionDto } from '../src/study/dto/study-session.dto.js';
import type { Random } from '../src/study/exercise.rules.js';
import { RANDOM } from '../src/study/random.js';
import type { SurvivalRunDto } from '../src/survival/dto/survival.dto.js';
import { setUserLevel } from './level-helpers.js';
import { createTestApp, sessionCookie } from './setup-e2e.js';

const CONTENT = join(import.meta.dirname, 'fixtures', 'content');
const GRAMMAR = join(import.meta.dirname, 'fixtures', 'grammar');
const DIALOGUES = join(import.meta.dirname, 'fixtures', 'dialogues');
const STORIES = join(import.meta.dirname, 'fixtures', 'stories');
/** 2026-12-10 10:00 en Bogotá (UTC-5). */
const START = new Date('2026-12-10T15:00:00Z');
const IDENTITY: Random = () => 0.999999;
/** Palabras B1 extra: Escuchar pide 10 y Supervivencia, 20 empezadas. */
const EXTRA_WORDS = 20;

type Exercise = StudySessionDto['exercises'][number];

/** Una respuesta válida (no necesariamente correcta) a un ejercicio. */
function answerFor(exercise: Exercise | null): {
  exerciseId: string;
  answer: string;
} {
  if (!exercise) throw new Error('No hay ejercicio vigente');
  return {
    exerciseId: exercise.exerciseId,
    answer: exercise.type === 'choice' ? exercise.options[0].id : 'nada',
  };
}

/** Una respuesta válida a un ejercicio de gramática. */
function grammarAnswer(exercise: GrammarExerciseDto) {
  return exercise.type === 'choice'
    ? { exerciseId: exercise.exerciseId, optionId: exercise.options[0].id }
    : {
        exerciseId: exercise.exerciseId,
        wordIds: exercise.words.map((w) => w.id),
      };
}

function firstChoice(node: DialogueNodeDto): string {
  const choice = node.choices[0];
  if (!choice) throw new Error(`El nodo ${node.nodeId} no tiene opciones`);
  return choice.id;
}

/** Un usuario autenticado por su cookie de sesión. */
interface Actor {
  id: string;
  name: string;
  cookie: string;
  recoveryCode: string;
}

/** Lo que A deja creado en cada módulo. */
interface AState {
  study: StudySessionDto;
  survival: SurvivalRunDto;
  myWordId: string;
  grammar: GrammarAttemptDto;
  dialogue: DialogueRunDto;
  story: StoryRunDto;
  listening: ListeningSessionDto;
  pronunciation: PronunciationSessionDto;
}

describe('Aislamiento entre usuarios (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  const clock = new FakeClock(START);
  let a: Actor;
  let b: Actor;
  let state: AState;

  const http = () => request(app.getHttpServer());
  const as = (actor: Actor) => ({
    get: (path: string) =>
      http().get(`/api/v1${path}`).set('Cookie', actor.cookie),
    post: (path: string, body: object = {}) =>
      http().post(`/api/v1${path}`).set('Cookie', actor.cookie).send(body),
    patch: (path: string, body: object) =>
      http().patch(`/api/v1${path}`).set('Cookie', actor.cookie).send(body),
    delete: (path: string) =>
      http().delete(`/api/v1${path}`).set('Cookie', actor.cookie),
  });

  async function createGuest(name: string): Promise<Actor> {
    const response = await http()
      .post('/api/v1/auth/guest')
      .send({ name })
      .expect(201);
    const cookie = sessionCookie(response);
    const [{ id }] = await dataSource.query<{ id: string }[]>(
      'SELECT id FROM users WHERE name = $1',
      [name],
    );
    const body = response.body as { recoveryCode: string };
    return { id, name, cookie, recoveryCode: body.recoveryCode };
  }

  /** Todo lo que un usuario ve de sí mismo en listas, panel y estado. */
  async function snapshot(actor: Actor): Promise<Record<string, unknown>> {
    const paths = [
      '/me',
      '/me/stats',
      '/dashboard',
      '/achievements',
      '/my-words',
      '/words',
      '/topics',
      '/survival',
      '/grammar/lessons',
      '/dialogues',
      '/stories',
    ];
    const result: Record<string, unknown> = {};
    for (const path of paths) {
      result[path] = (await as(actor).get(path).expect(200)).body as unknown;
    }
    return result;
  }

  /** Lo que A ve de cada recurso suyo, por id. */
  async function aResources(): Promise<Record<string, unknown>> {
    const paths = [
      `/study-sessions/${state.study.id}`,
      `/survival-runs/${state.survival.id}`,
      `/dialogue-runs/${state.dialogue.id}`,
      `/story-runs/${state.story.id}`,
      `/listening/sessions/${state.listening.id}`,
      `/pronunciation/sessions/${state.pronunciation.id}`,
    ];
    const result: Record<string, unknown> = {};
    for (const path of paths) {
      result[path] = (await as(a).get(path).expect(200)).body as unknown;
    }
    return result;
  }

  const statsRow = (userId: string) =>
    dataSource.query<unknown[]>(
      `SELECT total_points, game_level, current_streak, longest_streak,
         last_study_on::text AS last_study_on
       FROM user_stats WHERE user_id = $1`,
      [userId],
    );
  const achievementRows = (userId: string) =>
    dataSource.query<unknown[]>(
      `SELECT code, unlocked_at FROM user_achievements
       WHERE user_id = $1 ORDER BY code`,
      [userId],
    );

  /** A crea estado en cada módulo. */
  async function aCreatesState(): Promise<AState> {
    const api = as(a);

    // Estudio: una sesión con una respuesta; queda abierta.
    const study = (await api.post('/study-sessions').expect(201))
      .body as StudySessionDto;
    await api
      .post(
        `/study-sessions/${study.id}/answers`,
        answerFor(study.exercises[0]),
      )
      .expect(201);

    // Supervivencia: A tiene 20 palabras empezadas (las extra).
    await dataSource.query(
      `INSERT INTO user_words (user_id, word_id, box, next_review_on,
         correct_count, wrong_count, first_seen_on, last_reviewed_at)
       SELECT $1, id, 1, '2026-12-11', 1, 0, '2026-12-01',
         '2026-12-05T15:00:00Z'
       FROM words WHERE term LIKE 'extra%'
       ON CONFLICT (user_id, word_id) DO NOTHING`,
      [a.id],
    );
    const survival = (await api.post('/survival-runs').expect(201))
      .body as SurvivalRunDto;
    await api
      .post(
        `/survival-runs/${survival.id}/answers`,
        answerFor(survival.exercise),
      )
      .expect(200);

    // Mis palabras.
    const myWord = (
      await api
        .post('/my-words', {
          term: 'kettle',
          meaningEs: 'tetera',
          partOfSpeech: 'noun',
        })
        .expect(201)
    ).body as { id: string };

    // Gramática: un intento enviado y otro abierto.
    const lesson = '/grammar/lessons/be-basics/attempts';
    const submitted = (await api.post(lesson).expect(201))
      .body as GrammarAttemptDto;
    await api
      .post(`/grammar/attempts/${submitted.id}/submit`, {
        answers: submitted.exercises.map(grammarAnswer),
      })
      .expect(200);
    const grammar = (await api.post(lesson).expect(201))
      .body as GrammarAttemptDto;

    // Diálogo: una partida con un turno.
    const dialogue = (
      await api.post('/dialogues/coffee-order/runs').expect(201)
    ).body as DialogueRunDto;
    await api
      .post(`/dialogue-runs/${dialogue.id}/choices`, {
        choiceId: firstChoice(dialogue.node),
      })
      .expect(200);

    // Historia: una partida abierta.
    const story = (await api.post('/stories/lost-keys/runs').expect(201))
      .body as StoryRunDto;

    // Escuchar: una sesión con una respuesta.
    const listening = (await api.post('/listening/sessions').expect(201))
      .body as ListeningSessionDto;
    const item = listening.items[0];
    await api
      .post(
        `/listening/sessions/${listening.id}/answers`,
        item.type === 'choose'
          ? { itemId: item.itemId, optionId: item.options[0].id }
          : { itemId: item.itemId, text: 'nada' },
      )
      .expect(200);

    // Pronunciar: una sesión con un intento.
    const pronunciation = (
      await api.post('/pronunciation/sessions').expect(201)
    ).body as PronunciationSessionDto;
    const first = pronunciation.items[0];
    await api
      .post(`/pronunciation/sessions/${pronunciation.id}/attempts`, {
        itemId: first.itemId,
        alternatives: [first.textEn],
      })
      .expect(200);

    // Código de recuperación: A lo regenera.
    const regenerated = (await api.post('/me/recovery-code').expect(201))
      .body as { recoveryCode: string };
    a = { ...a, recoveryCode: regenerated.recoveryCode };

    return {
      study: (await api.get(`/study-sessions/${study.id}`).expect(200))
        .body as StudySessionDto,
      survival: (await api.get(`/survival-runs/${survival.id}`).expect(200))
        .body as SurvivalRunDto,
      myWordId: myWord.id,
      grammar,
      dialogue: (await api.get(`/dialogue-runs/${dialogue.id}`).expect(200))
        .body as DialogueRunDto,
      story,
      listening,
      pronunciation,
    };
  }

  let bBefore: Record<string, unknown>;
  let originalBCode: string;

  beforeAll(async () => {
    app = await createTestApp({
      auth: 'real',
      configure: (builder) =>
        builder
          .overrideProvider(CLOCK)
          .useValue(clock)
          .overrideProvider(RANDOM)
          .useValue(IDENTITY),
    });
    dataSource = app.get(DataSource);
    await dataSource.query('TRUNCATE words, topics, users CASCADE');
    await dataSource.query('TRUNCATE grammar_lessons CASCADE');
    await dataSource.query('TRUNCATE dialogues CASCADE');
    await dataSource.query('TRUNCATE stories CASCADE');
    await runSeed(dataSource, {
      contentDir: CONTENT,
      grammarDir: GRAMMAR,
      dialoguesDir: DIALOGUES,
      storiesDir: STORIES,
      defaultUserId: app.get<AppConfigType>(appConfig.KEY).defaultUserId,
    });
    const [{ id: topicId }] = await dataSource.query<{ id: string }[]>(
      'SELECT id FROM topics ORDER BY slug LIMIT 1',
    );
    for (let i = 1; i <= EXTRA_WORDS; i++) {
      await dataSource.query(
        `INSERT INTO words (term, meaning_es, example_en, example_es,
           part_of_speech, cefr_level, topic_id, source)
         VALUES ($1, $2, $3, $4, 'noun', 'B1', $5, 'seed')`,
        [
          `extra${i}`,
          `significado ${i}`,
          `I wrote {{extra${i}}} on the board.`,
          `Escribí extra${i} en el tablero.`,
          topicId,
        ],
      );
    }

    a = await createGuest('Ana');
    b = await createGuest('Beto');
    // Los invitados empiezan en A1 y los fixtures de palabras no tienen A1:
    // B2 deja disponible todo el contenido de los fixtures.
    await setUserLevel(dataSource, a.id, 'B2');
    await setUserLevel(dataSource, b.id, 'B2');
    originalBCode = b.recoveryCode;
    bBefore = await snapshot(b);
    state = await aCreatesState();
  });

  afterAll(async () => {
    await dataSource.query('TRUNCATE users CASCADE');
    await app.close();
  });

  it('A sí ve lo que creó (control)', async () => {
    const api = as(a);
    const myWords = (await api.get('/my-words').expect(200)).body as {
      items: { id: string }[];
    };
    expect(myWords.items.map((w) => w.id)).toContain(state.myWordId);
    const dashboard = (await api.get('/dashboard').expect(200)).body as {
      today: { openSessionId: string | null };
      vocabulary: { started: number };
    };
    expect(dashboard.today.openSessionId).toBe(state.study.id);
    expect(dashboard.vocabulary.started).toBeGreaterThanOrEqual(EXTRA_WORDS);
    const survival = (await api.get('/survival').expect(200)).body as {
      openRunId: string | null;
    };
    expect(survival.openRunId).toBe(state.survival.id);
  });

  it('B no ve nada de A en listas, panel, estadísticas ni logros', async () => {
    await expect(snapshot(b)).resolves.toEqual(bBefore);
    const myWords = (await as(b).get('/my-words').expect(200)).body as {
      items: unknown[];
    };
    expect(myWords.items).toEqual([]);
    const words = JSON.stringify((await as(b).get('/words').expect(200)).body);
    expect(words).not.toContain('kettle');
  });

  describe('B recibe 404 con los ids de A', () => {
    let aBefore: Record<string, unknown>;

    beforeAll(async () => {
      aBefore = await aResources();
    });

    afterAll(async () => {
      // Nada de lo que intentó B cambió los recursos de A.
      await expect(aResources()).resolves.toEqual(aBefore);
      const myWords = (await as(a).get('/my-words').expect(200)).body as {
        items: { id: string }[];
      };
      expect(myWords.items.map((w) => w.id)).toContain(state.myWordId);
    });

    it.each<[string, () => request.Test]>([
      [
        'GET de la sesión de estudio',
        () => as(b).get(`/study-sessions/${state.study.id}`),
      ],
      [
        'responder la sesión de estudio',
        () =>
          as(b).post(
            `/study-sessions/${state.study.id}/answers`,
            answerFor(state.study.exercises[1]),
          ),
      ],
      [
        'completar la sesión de estudio',
        () => as(b).post(`/study-sessions/${state.study.id}/complete`),
      ],
      [
        'GET de la partida de supervivencia',
        () => as(b).get(`/survival-runs/${state.survival.id}`),
      ],
      [
        'responder la partida de supervivencia',
        () =>
          as(b).post(
            `/survival-runs/${state.survival.id}/answers`,
            answerFor(state.survival.exercise),
          ),
      ],
      [
        'abandonar la partida de supervivencia',
        () => as(b).post(`/survival-runs/${state.survival.id}/abandon`),
      ],
      [
        'editar una palabra propia',
        () => as(b).patch(`/my-words/${state.myWordId}`, { meaningEs: 'otra' }),
      ],
      [
        'borrar una palabra propia',
        () => as(b).delete(`/my-words/${state.myWordId}`),
      ],
      [
        'enviar el intento de gramática',
        () =>
          as(b).post(`/grammar/attempts/${state.grammar.id}/submit`, {
            answers: state.grammar.exercises.map(grammarAnswer),
          }),
      ],
      [
        'GET de la partida de diálogo',
        () => as(b).get(`/dialogue-runs/${state.dialogue.id}`),
      ],
      [
        'elegir en la partida de diálogo',
        () =>
          as(b).post(`/dialogue-runs/${state.dialogue.id}/choices`, {
            choiceId: firstChoice(state.dialogue.node),
          }),
      ],
      [
        'abandonar la partida de diálogo',
        () => as(b).post(`/dialogue-runs/${state.dialogue.id}/abandon`),
      ],
      [
        'GET de la partida de historia',
        () => as(b).get(`/story-runs/${state.story.id}`),
      ],
      [
        'responder en la partida de historia',
        () =>
          as(b).post(`/story-runs/${state.story.id}/answer`, {
            optionId:
              state.story.node.question?.options[0].id ??
              state.story.node.decision?.options[0].id,
          }),
      ],
      [
        'decidir en la partida de historia',
        () =>
          as(b).post(`/story-runs/${state.story.id}/decide`, {
            optionId:
              state.story.node.decision?.options[0].id ??
              state.story.node.question?.options[0].id,
          }),
      ],
      [
        'abandonar la partida de historia',
        () => as(b).post(`/story-runs/${state.story.id}/abandon`),
      ],
      [
        'GET de la sesión de Escuchar',
        () => as(b).get(`/listening/sessions/${state.listening.id}`),
      ],
      [
        'responder la sesión de Escuchar',
        () => {
          const item = state.listening.items[1];
          return as(b).post(
            `/listening/sessions/${state.listening.id}/answers`,
            item.type === 'choose'
              ? { itemId: item.itemId, optionId: item.options[0].id }
              : { itemId: item.itemId, text: 'nada' },
          );
        },
      ],
      [
        'completar la sesión de Escuchar',
        () => as(b).post(`/listening/sessions/${state.listening.id}/complete`),
      ],
      [
        'GET de la sesión de Pronunciar',
        () => as(b).get(`/pronunciation/sessions/${state.pronunciation.id}`),
      ],
      [
        'intentar en la sesión de Pronunciar',
        () => {
          const item = state.pronunciation.items[1];
          return as(b).post(
            `/pronunciation/sessions/${state.pronunciation.id}/attempts`,
            { itemId: item.itemId, alternatives: [item.textEn] },
          );
        },
      ],
      [
        'saltar un ítem de la sesión de Pronunciar',
        () =>
          as(b).post(
            `/pronunciation/sessions/${state.pronunciation.id}/items/${state.pronunciation.items[1].itemId}/skip`,
          ),
      ],
      [
        'completar la sesión de Pronunciar',
        () =>
          as(b).post(
            `/pronunciation/sessions/${state.pronunciation.id}/complete`,
          ),
      ],
    ])('%s', async (_, send) => {
      const response = await send().expect(404);
      expect(response.body).toMatchObject({ statusCode: 404 });
    });
  });

  it('regenerar el código de A no toca el de B; el viejo de A ya no sirve', async () => {
    await expect(
      dataSource.query<{ n: number }[]>(
        'SELECT count(*)::int AS n FROM users WHERE recovery_code_hash IS NOT NULL',
      ),
    ).resolves.toEqual([{ n: 2 }]);

    const recovered = await http()
      .post('/api/v1/auth/recover')
      .send({ code: originalBCode })
      .expect(200);
    expect(recovered.body).toMatchObject({ user: { name: 'Beto' } });

    const recoveredA = await http()
      .post('/api/v1/auth/recover')
      .send({ code: a.recoveryCode })
      .expect(200);
    expect(recoveredA.body).toMatchObject({ user: { name: 'Ana' } });
  });

  it('lo que hace B no cambia los puntos, la racha ni los logros de A', async () => {
    const aStats = await statsRow(a.id);
    const aAchievements = await achievementRows(a.id);
    const aView = {
      stats: (await as(a).get('/me/stats').expect(200)).body as unknown,
      achievements: (await as(a).get('/achievements').expect(200))
        .body as unknown,
    };

    // B estudia y completa su propia sesión, y abre otras actividades.
    const api = as(b);
    let session = (await api.post('/study-sessions').expect(201))
      .body as StudySessionDto;
    // Responde hasta agotar la sesión (los fallos agregan reintentos).
    for (;;) {
      const next = session.exercises.find((e) => !e.answered);
      if (!next) break;
      await api
        .post(`/study-sessions/${session.id}/answers`, answerFor(next))
        .expect(201);
      session = (await api.get(`/study-sessions/${session.id}`).expect(200))
        .body as StudySessionDto;
    }
    await api.post(`/study-sessions/${session.id}/complete`).expect(200);
    const run = (await api.post('/dialogues/coffee-order/runs').expect(201))
      .body as DialogueRunDto;
    await api
      .post(`/dialogue-runs/${run.id}/choices`, {
        choiceId: firstChoice(run.node),
      })
      .expect(200);
    await api
      .post('/my-words', {
        term: 'spoon',
        meaningEs: 'cuchara',
        partOfSpeech: 'noun',
      })
      .expect(201);

    // B sí ganó algo.
    await expect(achievementRows(b.id)).resolves.not.toEqual([]);

    await expect(statsRow(a.id)).resolves.toEqual(aStats);
    await expect(achievementRows(a.id)).resolves.toEqual(aAchievements);
    await expect(
      Promise.all([
        as(a).get('/me/stats').expect(200),
        as(a).get('/achievements').expect(200),
      ]).then(([stats, achievements]) => ({
        stats: stats.body as unknown,
        achievements: achievements.body as unknown,
      })),
    ).resolves.toEqual(aView);
    const aWords = (await as(a).get('/my-words').expect(200)).body as {
      items: { term: string }[];
    };
    expect(aWords.items.map((w) => w.term)).toEqual(['kettle']);
  });
});
