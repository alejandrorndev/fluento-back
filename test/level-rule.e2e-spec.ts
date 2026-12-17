import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import type { CefrLevel } from '../src/common/cefr-level.js';
import { CLOCK } from '../src/common/clock/clock.js';
import { FakeClock } from '../src/common/clock/testing/fake-clock.js';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import type { WordPageDto } from '../src/content/dto/word.dto.js';
import type { DialogueSummaryDto } from '../src/dialogues/dto/dialogues.dto.js';
import type { DashboardDto } from '../src/progress/dto/dashboard.dto.js';
import { runSeed } from '../src/seed/run-seed.js';
import type { StudySessionDto } from '../src/study/dto/study-session.dto.js';
import type { Random } from '../src/study/exercise.rules.js';
import { RANDOM } from '../src/study/random.js';
import { setUserLevel } from './level-helpers.js';
import { createTestApp } from './setup-e2e.js';

const CONTENT = join(import.meta.dirname, 'fixtures', 'content');
const DIALOGUES = join(import.meta.dirname, 'fixtures', 'dialogues');
/** 2026-12-10 10:00 en Bogotá. */
const START = new Date('2026-12-10T15:00:00Z');
const TODAY = '2026-12-10';
const IDENTITY: Random = () => 0.999999;
/** Diálogo B1 de los fixtures. */
const STANDUP = 'daily-standup';
/** Palabras B1 extra para ver el regreso escalonado (más de 10 por día). */
const EXTRA_B1 = Array.from(
  { length: 11 },
  (_, i) => `returning ${String(i + 1).padStart(2, '0')}`,
);

/**
 * La regla de nivel de la fase 7, de punta a punta: ventana (available /
 * challenge / locked), estudio y extra, contenido bloqueado, pausa al bajar y
 * regreso escalonado al subir, y el reto empezado en el repaso.
 *
 * Fixtures de palabras: A2 late, luggage · B1 agenda, book, delay, postpone ·
 * B2 follow up. Esta suite añade dos A1 (hello, goodbye) y 11 B1 extra.
 */
describe('Regla de nivel (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let userId: string;
  const clock = new FakeClock(START);

  const http = () => request(app.getHttpServer());
  const setLevel = (level: CefrLevel) =>
    setUserLevel(dataSource, userId, level);
  const patchLevel = (cefrLevel: CefrLevel) =>
    http().patch('/api/v1/me').send({ cefrLevel }).expect(200);
  const startStudy = async (body?: object): Promise<StudySessionDto> => {
    const req = http().post('/api/v1/study-sessions');
    return (await (body ? req.send(body) : req).expect(201))
      .body as StudySessionDto;
  };
  const words = async (query: object = {}): Promise<WordPageDto> =>
    (
      await http()
        .get('/api/v1/words')
        .query({ pageSize: 100, ...query })
        .expect(200)
    ).body as WordPageDto;
  const terms = (page: WordPageDto) => page.items.map((item) => item.term);
  const dashboard = async (): Promise<DashboardDto> =>
    (await http().get('/api/v1/dashboard').expect(200)).body as DashboardDto;
  const dialogues = async (): Promise<DialogueSummaryDto[]> =>
    (await http().get('/api/v1/dialogues').expect(200))
      .body as DialogueSummaryDto[];
  /** Empieza una palabra del seed con su caja y su próximo repaso. */
  const startWord = (term: string, box: number, nextReviewOn: string) =>
    dataSource.query(
      `INSERT INTO user_words (user_id, word_id, box, next_review_on,
         first_seen_on, last_reviewed_at)
       SELECT $1, id, $3, $4, '2026-11-01', now() FROM words
       WHERE term = $2 AND source = 'seed'`,
      [userId, term, box, nextReviewOn],
    );
  const wordRow = async (term: string) => {
    const [row] = await dataSource.query<{ box: number; next: string }[]>(
      `SELECT uw.box, uw.next_review_on::text AS next
       FROM user_words uw JOIN words w ON w.id = uw.word_id
       WHERE uw.user_id = $1 AND w.term = $2`,
      [userId, term],
    );
    return row;
  };
  const levelsOf = (session: StudySessionDto) => [
    ...new Set(session.exercises.map((e) => e.word.cefrLevel)),
  ];

  beforeAll(async () => {
    app = await createTestApp((builder) =>
      builder
        .overrideProvider(CLOCK)
        .useValue(clock)
        .overrideProvider(RANDOM)
        .useValue(IDENTITY),
    );
    dataSource = app.get(DataSource);
    userId = app.get<AppConfigType>(appConfig.KEY).defaultUserId;
    await dataSource.query('TRUNCATE words, topics, users CASCADE');
    await dataSource.query('TRUNCATE dialogues CASCADE');
    await runSeed(dataSource, {
      contentDir: CONTENT,
      dialoguesDir: DIALOGUES,
      defaultUserId: userId,
    });
    const extra: [string, CefrLevel][] = [
      ['hello', 'A1'],
      ['goodbye', 'A1'],
      ...EXTRA_B1.map((term): [string, CefrLevel] => [term, 'B1']),
    ];
    for (const [term, level] of extra) {
      await dataSource.query(
        `INSERT INTO words (term, meaning_es, example_en, example_es,
           part_of_speech, cefr_level, topic_id, source)
         SELECT $1, 'significado', $2, 'Ejemplo.', 'noun', $3, id, 'seed'
         FROM topics WHERE slug = 'meetings'`,
        [term, `I say {{${term}}} every day.`, level],
      );
    }
  });

  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE attempts, study_sessions, user_words, dialogue_runs, user_dialogues, user_achievements',
    );
    await dataSource.query('UPDATE users SET new_words_per_day = 10');
    clock.set(START);
  });

  afterAll(async () => {
    await dataSource.query('TRUNCATE words, topics, users CASCADE');
    await dataSource.query('TRUNCATE dialogues CASCADE');
    await app.close();
  });

  it('un A1 no recibe palabras A2 ni superiores en el estudio diario', async () => {
    await setLevel('A1');
    const session = await startStudy();
    expect(session.exercises.length).toBeGreaterThan(0);
    expect(levelsOf(session)).toEqual(['A1']);
  });

  it('un A1 no recibe palabras A2 ni superiores en una sesión extra', async () => {
    await setLevel('A1');
    const session = await startStudy({ mode: 'extra' });
    expect(session.exercises.length).toBeGreaterThan(0);
    expect(levelsOf(session)).toEqual(['A1']);
  });

  it('un diálogo B1 para un A1: locked en la lista y 403 con requiredLevel A2 al empezar', async () => {
    await setLevel('A1');
    const standup = (await dialogues()).find((d) => d.slug === STANDUP)!;
    expect(standup.levelState).toBe('locked');

    const response = await http()
      .post(`/api/v1/dialogues/${STANDUP}/runs`)
      .expect(403);
    expect(response.body).toMatchObject({
      statusCode: 403,
      code: 'CONTENT_LEVEL_LOCKED',
      details: { requiredLevel: 'A2' },
    });

    // Con el nivel indicado pasa a reto y ya se puede empezar.
    await setLevel('A2');
    await http().post(`/api/v1/dialogues/${STANDUP}/runs`).expect(201);
  });

  it('un A2 ve el contenido B1 como challenge (diálogos y palabras)', async () => {
    await setLevel('A2');
    const standup = (await dialogues()).find((d) => d.slug === STANDUP)!;
    expect(standup.levelState).toBe('challenge');

    const byTerm = new Map(
      (await words()).items.map((item) => [item.term, item.levelState]),
    );
    expect(byTerm.get('hello')).toBe('available');
    expect(byTerm.get('late')).toBe('available');
    expect(byTerm.get('agenda')).toBe('challenge');
    expect(byTerm.get('follow up')).toBe('locked');
  });

  it('bajar pausa lo empezado dos niveles por encima; subir lo devuelve escalonado y baja una caja a lo muy atrasado', async () => {
    await setLevel('B1');
    // B1: 20 días de retraso en caja 3 (> 2 × 4 días): vuelve con caja 2.
    await startWord('agenda', 3, '2026-11-20');
    // B1 extra, todas vencidas (de la más atrasada a la menos).
    for (const [index, term] of EXTRA_B1.entries()) {
      await startWord(term, 1, `2026-12-0${(index % 9) + 1}`);
    }
    // B2: sigue en pausa en A2 (dos niveles por encima).
    await startWord('follow up', 3, '2026-11-20');
    // A2: disponible en todo momento para A1 y A2 (reto o disponible).
    await startWord('late', 2, '2026-12-09');

    await patchLevel('A1');
    // En A1 pausan B1 y B2 (empezadas); A2 (reto) sigue en el repaso.
    const pausedA1 = await words({ scope: 'paused' });
    expect(pausedA1.total).toBe(EXTRA_B1.length + 2);
    expect(terms(pausedA1)).not.toContain('late');
    expect((await dashboard()).today.pausedWords).toBe(pausedA1.total);
    // Bajar no toca user_words.
    await expect(wordRow('agenda')).resolves.toEqual({
      box: 3,
      next: '2026-11-20',
    });

    await patchLevel('A2');
    // Vuelve B1 (el nuevo reto); B2 sigue en pausa.
    const pausedA2 = await words({ scope: 'paused' });
    expect(terms(pausedA2)).toEqual(['follow up']);
    expect((await dashboard()).today.pausedWords).toBe(1);
    await expect(wordRow('follow up')).resolves.toEqual({
      box: 3,
      next: '2026-11-20',
    });
    // `late` era reto de A1 y ya se repasaba: no se reprograma.
    await expect(wordRow('late')).resolves.toEqual({
      box: 2,
      next: '2026-12-09',
    });
    // 12 palabras B1 vuelven: 10 hoy (las más atrasadas) y 2 mañana.
    await expect(wordRow('agenda')).resolves.toEqual({ box: 2, next: TODAY });
    const returning = await dataSource.query<{ next: string; n: number }[]>(
      `SELECT uw.next_review_on::text AS next, count(*)::int AS n
       FROM user_words uw JOIN words w ON w.id = uw.word_id
       WHERE uw.user_id = $1 AND w.cefr_level = 'B1'
       GROUP BY uw.next_review_on ORDER BY uw.next_review_on`,
      [userId],
    );
    expect(returning).toEqual([
      { next: TODAY, n: 10 },
      { next: '2026-12-11', n: 2 },
    ]);
  });

  it('una palabra empezada del nivel reto vuelve en el repaso (no está en pausa)', async () => {
    await setLevel('A1');
    await dataSource.query('UPDATE users SET new_words_per_day = 0');
    // `late` (A2) es del nivel reto de un A1 y ya está empezada.
    await startWord('late', 2, TODAY);

    const session = await startStudy();
    const late = session.exercises.filter((e) => e.word.cefrLevel === 'A2');
    expect(late.length).toBeGreaterThan(0);
    expect(late.every((e) => !e.isNew)).toBe(true);
    expect(terms(await words({ scope: 'paused' }))).toEqual([]);
    expect((await dashboard()).today.pausedWords).toBe(0);
  });
});
