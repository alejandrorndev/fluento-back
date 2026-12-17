import { randomUUID } from 'node:crypto';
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
import { loadContentFiles } from '../src/content/seed/content-files.js';
import type {
  PlacementAnswerResultDto,
  PlacementAttemptDto,
  PlacementItemDto,
  PlacementResultDto,
  PlacementStatusDto,
} from '../src/placement/dto/placement.dto.js';
import { validatePlacementContent } from '../src/placement/seed/placement-validation.js';
import { runSeed } from '../src/seed/run-seed.js';
import { createTestApp, sessionCookie } from './setup-e2e.js';

const CONTENT = join(import.meta.dirname, 'fixtures', 'content');
const PLACEMENT = join(import.meta.dirname, 'fixtures', 'placement');
/** 2026-12-10 10:00 en Bogotá (UTC-5). */
const START = new Date('2026-12-10T15:00:00Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** Claves que no pueden aparecer en ninguna respuesta antes de `finish`. */
const LEAK = /"(answer|correct|level|key)"\s*:/;

type Body = Record<string, unknown>;

describe('Examen de nivel (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let userId: string;
  /** id de cada ítem de los fixtures → texto de su respuesta. */
  let answers: Map<string, string>;
  const clock = new FakeClock(START);
  /** Cuerpos JSON recibidos antes de terminar, para buscar fugas. */
  const seen: string[] = [];

  const http = () => request(app.getHttpServer());
  const record = <T>(body: T): T => {
    seen.push(JSON.stringify(body));
    return body;
  };
  const status = async (): Promise<PlacementStatusDto> =>
    (await http().get('/api/v1/placement/status').expect(200))
      .body as PlacementStatusDto;
  const start = (body: Body = { listening: true }) =>
    http().post('/api/v1/placement/attempts').send(body);
  const startOk = async (
    body: Body = { listening: true },
  ): Promise<PlacementAttemptDto> =>
    record((await start(body).expect(201)).body as PlacementAttemptDto);
  const getAttempt = (id: string) =>
    http().get(`/api/v1/placement/attempts/${id}`);
  const answer = (id: string, body: Body) =>
    http().post(`/api/v1/placement/attempts/${id}/answers`).send(body);
  const finish = (id: string) =>
    http().post(`/api/v1/placement/attempts/${id}/finish`);
  const apply = (id: string, accept: boolean) =>
    http().post(`/api/v1/placement/attempts/${id}/apply`).send({ accept });

  /** `true`: la correcta; `false`: una incorrecta; `null`: "No lo sé". */
  const optionFor = (
    item: PlacementItemDto,
    right: boolean | null,
  ): string | null => {
    if (right === null) return null;
    const text = answers.get(item.id)!;
    return item.options.find((o) => (o.text === text) === right)!.optionId;
  };
  const answerOk = async (
    id: string,
    item: PlacementItemDto,
    right: boolean | null,
  ): Promise<PlacementAnswerResultDto | null> => {
    const res = await answer(id, {
      itemId: item.id,
      optionId: optionFor(item, right),
    });
    expect([200, 204]).toContain(res.status);
    if (res.status === 204) {
      expect(res.text).toBe('');
      return null;
    }
    return record(res.body as PlacementAnswerResultDto);
  };
  /** Responde `items` en orden; devuelve la última respuesta. */
  const answerAll = async (
    id: string,
    items: PlacementItemDto[],
    right: (index: number) => boolean | null,
  ): Promise<PlacementAnswerResultDto | null> => {
    let last: PlacementAnswerResultDto | null = null;
    for (const [index, item] of items.entries()) {
      last = await answerOk(id, item, right(index));
      // Solo la última de la etapa 1 responde 200 (con la etapa 2).
      if (index < items.length - 1) expect(last).toBeNull();
    }
    return last;
  };
  /** Igual, pero la última debe cerrar la etapa 1 (200 con la etapa 2). */
  const closeStage1 = async (
    id: string,
    items: PlacementItemDto[],
    right: (index: number) => boolean | null,
  ): Promise<PlacementItemDto[]> => {
    const closing = await answerAll(id, items, right);
    expect(closing).toMatchObject({
      stage: 2,
      answeredCount: 12,
      totalItems: 24,
      readyToFinish: false,
    });
    expect(closing!.items).toHaveLength(12);
    return closing!.items!;
  };

  /**
   * Examen completo: los primeros `stage1Correct` de la etapa 1 bien (van de
   * A1 a B2) y la etapa 2 según `stage2`.
   */
  async function exam(
    stage1Correct: number,
    stage2: (index: number) => boolean | null = () => true,
    body: Body = { listening: true },
  ): Promise<{
    attempt: PlacementAttemptDto;
    stage2Items: PlacementItemDto[];
    result: PlacementResultDto;
  }> {
    const attempt = await startOk(body);
    const stage2Items = await closeStage1(
      attempt.id,
      attempt.items,
      (i) => i < stage1Correct,
    );
    // La última de la etapa 2 también es 204.
    await expect(
      answerAll(attempt.id, stage2Items, stage2),
    ).resolves.toBeNull();
    const ready = (await getAttempt(attempt.id).expect(200))
      .body as PlacementAttemptDto;
    expect(ready).toMatchObject({ answeredCount: 24, readyToFinish: true });
    const result = (await finish(attempt.id).expect(200))
      .body as PlacementResultDto;
    return { attempt, stage2Items, result };
  }

  const setLevel = (level: string) =>
    dataSource.query(
      `UPDATE users SET cefr_level = $2, level_chosen_at = now(), level_source = 'manual' WHERE id = $1`,
      [userId, level],
    );
  const userRow = async () => {
    const [row] = await dataSource.query<
      {
        cefr_level: string;
        level_source: string | null;
        level_chosen_at: Date | null;
      }[]
    >(
      'SELECT cefr_level, level_source, level_chosen_at FROM users WHERE id = $1',
      [userId],
    );
    return row;
  };

  beforeAll(async () => {
    app = await createTestApp((builder) =>
      builder.overrideProvider(CLOCK).useValue(clock),
    );
    dataSource = app.get(DataSource);
    userId = app.get<AppConfigType>(appConfig.KEY).defaultUserId;
    answers = new Map(
      validatePlacementContent(await loadContentFiles(PLACEMENT)).map((i) => [
        i.id,
        i.answer,
      ]),
    );
    await dataSource.query('TRUNCATE words, topics, users CASCADE');
    await dataSource.query('TRUNCATE placement_items CASCADE');
    await runSeed(dataSource, {
      contentDir: CONTENT,
      placementDir: PLACEMENT,
      defaultUserId: userId,
    });
  });

  beforeEach(async () => {
    await dataSource.query('TRUNCATE placement_attempts CASCADE');
    await setLevel('A1');
    clock.set(START);
  });

  afterAll(async () => {
    await dataSource.query('TRUNCATE words, topics, users CASCADE');
    await dataSource.query('TRUNCATE placement_items CASCADE');
    await app.close();
  });

  describe('seed', () => {
    it('carga el banco y retira (sin borrar) los ítems que ya no están', async () => {
      await dataSource.query(
        `INSERT INTO placement_items (id, level, skill, stage, block, form, prompt, options, answer, profile_ref)
         VALUES ('s1a-99', 'A1', 'grammar', 1, NULL, 'A', 'Old ___.', '["a","b","c","d"]', 'a', 'old')`,
      );
      const summary = await runSeed(dataSource, {
        contentDir: CONTENT,
        placementDir: PLACEMENT,
      });
      expect(summary).toMatchObject({
        placementItemsInFiles: 112,
        placementItemsInDatabase: 112,
      });
      await expect(
        dataSource.query(
          `SELECT active FROM placement_items WHERE id = 's1a-99'`,
        ),
      ).resolves.toEqual([{ active: false }]);
      // Idempotente: otra vez no cambia nada.
      const before = await dataSource.query<unknown[]>(
        'SELECT id, active, updated_at FROM placement_items ORDER BY id',
      );
      await runSeed(dataSource, {
        contentDir: CONTENT,
        placementDir: PLACEMENT,
      });
      await expect(
        dataSource.query(
          'SELECT id, active, updated_at FROM placement_items ORDER BY id',
        ),
      ).resolves.toEqual(before);
    });

    it('al actualizar un ítem que cambió también renueva su updated_at', async () => {
      const [{ id }] = await dataSource.query<{ id: string }[]>(
        'SELECT id FROM placement_items WHERE active ORDER BY id LIMIT 1',
      );
      await dataSource.query(
        `UPDATE placement_items SET prompt = 'Cambiado', updated_at = '2020-01-01T00:00:00Z'
         WHERE id = $1`,
        [id],
      );

      await runSeed(dataSource, {
        contentDir: CONTENT,
        placementDir: PLACEMENT,
      });

      const [row] = await dataSource.query<
        { prompt: string; updated_at: Date }[]
      >('SELECT prompt, updated_at FROM placement_items WHERE id = $1', [id]);
      expect(row.prompt).not.toBe('Cambiado');
      expect(row.updated_at.getTime()).toBeGreaterThan(
        new Date('2020-01-02T00:00:00Z').getTime(),
      );
    });
  });

  it('estado inicial: sin intento, sin resultado y puede empezar', async () => {
    await expect(status()).resolves.toEqual({
      openAttemptId: null,
      lastResult: null,
      canStartAt: null,
    });
  });

  it('empieza con la etapa 1: 12 preguntas de la forma A, sin respuestas', async () => {
    const attempt = await startOk({
      listening: true,
      selfAssessment: ['a1-introduce-myself'],
    });
    expect(attempt).toMatchObject({
      status: 'stage1',
      stage: 1,
      listeningIncluded: true,
      answeredItemIds: [],
      answeredCount: 0,
      totalItems: 24,
      readyToFinish: false,
      finishedAt: null,
      result: null,
      applied: null,
    });
    expect(attempt.items.map((i) => i.id)).toEqual(
      Array.from(
        { length: 12 },
        (_, i) => `s1a-${String(i + 1).padStart(2, '0')}`,
      ),
    );
    for (const item of attempt.items) {
      expect(Object.keys(item).sort()).toEqual(
        ['audioText', 'id', 'options', 'passage', 'prompt', 'skill'].sort(),
      );
      expect(item.options).toHaveLength(4);
    }
    const [row] = await dataSource.query<
      { form: string; self_assessment: string[] }[]
    >('SELECT form, self_assessment FROM placement_attempts WHERE id = $1', [
      attempt.id,
    ]);
    expect(row).toEqual({
      form: 'A',
      self_assessment: ['a1-introduce-myself'],
    });
    await expect(status()).resolves.toMatchObject({
      openAttemptId: attempt.id,
    });
  });

  describe('las tres rutas', () => {
    it('ruta baja (4 aciertos): etapa 2 de A1–A2 → A2, sugiere subir', async () => {
      const { stage2Items, result, attempt } = await exam(4);
      expect(stage2Items).toHaveLength(12);
      expect(stage2Items.every((i) => i.id.startsWith('s2la-'))).toBe(true);
      expect(result).toEqual({
        level: 'A2',
        label: 'A2',
        capped: false,
        perLevel: [
          { level: 'A1', correct: 9, asked: 9 },
          { level: 'A2', correct: 7, asked: 9 },
          { level: 'B1', correct: 0, asked: 3 },
          { level: 'B2', correct: 0, asked: 3 },
        ],
        perSkill: expect.any(Array) as unknown[],
        listeningIncluded: true,
        currentLevel: 'A1',
        suggestion: 'raise',
      });
      const [row] = await dataSource.query<{ route: string; status: string }[]>(
        'SELECT route, status FROM placement_attempts WHERE id = $1',
        [attempt.id],
      );
      expect(row).toEqual({ route: 'low', status: 'finished' });
    });

    it('ruta media (6 aciertos): etapa 2 de A2–B1 → B1', async () => {
      const { stage2Items, result } = await exam(6);
      expect(stage2Items.every((i) => i.id.startsWith('s2ma-'))).toBe(true);
      expect(result).toMatchObject({
        level: 'B1',
        label: 'B1',
        capped: false,
        perLevel: [
          { level: 'A1', correct: 3, asked: 3 },
          { level: 'A2', correct: 9, asked: 9 },
          { level: 'B1', correct: 6, asked: 9 },
          { level: 'B2', correct: 0, asked: 3 },
        ],
      });
    });

    it('ruta alta (12 aciertos): etapa 2 de B1–B2 → "B2 o superior"', async () => {
      const { stage2Items, result } = await exam(12);
      expect(stage2Items.every((i) => i.id.startsWith('s2ha-'))).toBe(true);
      expect(result).toMatchObject({
        level: 'B2',
        label: 'B2 o superior',
        capped: true,
      });
    });

    it('"No lo sé" cuenta como fallo y se guarda sin opción', async () => {
      const { attempt, result } = await exam(4, () => null);
      expect(result.level).toBe('A1');
      const [{ count }] = await dataSource.query<{ count: string }[]>(
        `SELECT count(*) FROM placement_responses
         WHERE attempt_id = $1 AND option_given IS NULL AND NOT correct`,
        [attempt.id],
      );
      expect(Number(count)).toBe(12);
    });

    it('sin voz: cambia la escucha por lectura y el resultado lo indica', async () => {
      const { attempt, stage2Items, result } = await exam(4, () => true, {
        listening: false,
      });
      const all = [...attempt.items, ...stage2Items];
      expect(all.some((i) => i.skill === 'listening')).toBe(false);
      expect(attempt.items.map((i) => i.id)).toContain('sub-s1a-03');
      expect(result.listeningIncluded).toBe(false);
      expect(result.perSkill.map((s) => s.skill)).not.toContain('listening');
    });

    it('no da puntos ni logros', async () => {
      await exam(12);
      await expect(
        dataSource.query(
          'SELECT total_points FROM user_stats WHERE user_id = $1',
          [userId],
        ),
      ).resolves.toEqual([{ total_points: 0 }]);
      await expect(
        dataSource.query('SELECT count(*)::int AS n FROM user_achievements'),
      ).resolves.toEqual([{ n: 0 }]);
    });
  });

  it('ninguna respuesta antes de finish expone answer, correct ni level', async () => {
    seen.length = 0;
    const attempt = await startOk();
    await answerAll(attempt.id, attempt.items.slice(0, 5), () => true);
    record((await getAttempt(attempt.id).expect(200)).body);
    record((await start().expect(200)).body);
    record(await status());
    const stage2Items = await closeStage1(
      attempt.id,
      attempt.items.slice(5),
      () => false,
    );
    record((await getAttempt(attempt.id).expect(200)).body);
    await answerAll(attempt.id, stage2Items, () => true);
    record((await getAttempt(attempt.id).expect(200)).body);
    expect(seen).toHaveLength(7);
    for (const body of seen) {
      expect(body).not.toMatch(LEAK);
    }
  });

  describe('retomar', () => {
    it('POST /attempts y GET /attempts/:id devuelven el abierto con lo respondido', async () => {
      const attempt = await startOk();
      await answerAll(attempt.id, attempt.items.slice(0, 3), () => true);

      const again = (await start({ listening: false }).expect(200))
        .body as PlacementAttemptDto;
      expect(again).toMatchObject({
        id: attempt.id,
        stage: 1,
        listeningIncluded: true,
        answeredItemIds: attempt.items.slice(0, 3).map((i) => i.id),
        answeredCount: 3,
      });
      expect(again.items).toEqual(attempt.items);

      const got = (await getAttempt(attempt.id).expect(200))
        .body as PlacementAttemptDto;
      expect(got).toEqual(again);
    });

    it('en la etapa 2 retoma con sus preguntas', async () => {
      const attempt = await startOk();
      const stage2Items = await closeStage1(
        attempt.id,
        attempt.items,
        () => false,
      );
      await answerOk(attempt.id, stage2Items[0], true);
      const got = (await getAttempt(attempt.id).expect(200))
        .body as PlacementAttemptDto;
      expect(got).toMatchObject({
        status: 'stage2',
        stage: 2,
        answeredItemIds: [stage2Items[0].id],
        answeredCount: 13,
        totalItems: 24,
      });
      expect(got.items).toEqual(stage2Items);
    });

    it('un intento terminado trae el resultado', async () => {
      const { attempt, result } = await exam(4);
      const got = (await getAttempt(attempt.id).expect(200))
        .body as PlacementAttemptDto;
      expect(got).toMatchObject({
        status: 'finished',
        stage: null,
        items: [],
        result,
        applied: null,
      });
      // finish otra vez devuelve lo mismo.
      await expect(
        finish(attempt.id)
          .expect(200)
          .then((r) => r.body as unknown),
      ).resolves.toEqual(result);
    });
  });

  describe('errores', () => {
    it('400, 404 y 409 de las respuestas', async () => {
      const attempt = await startOk();
      const [first] = attempt.items;
      await answerOk(attempt.id, first, true);

      const repeated = await answer(attempt.id, {
        itemId: first.id,
        optionId: null,
      }).expect(409);
      expect(repeated.body).toMatchObject({
        code: 'PLACEMENT_ALREADY_ANSWERED',
      });

      for (const itemId of ['s2la-01', 's1b-01', 'zz-99']) {
        const res = await answer(attempt.id, { itemId, optionId: null }).expect(
          400,
        );
        expect(res.body).toMatchObject({ code: 'PLACEMENT_ITEM_NOT_IN_STAGE' });
      }

      const badOption = await answer(attempt.id, {
        itemId: attempt.items[1].id,
        optionId: randomUUID(),
      }).expect(400);
      expect(badOption.body).toMatchObject({ code: 'VALIDATION_ERROR' });

      const missing = await answer(attempt.id, {
        itemId: attempt.items[1].id,
      }).expect(400);
      expect(missing.body).toMatchObject({ code: 'VALIDATION_ERROR' });

      const notFound = await answer(randomUUID(), {
        itemId: first.id,
        optionId: null,
      }).expect(404);
      expect(notFound.body).toMatchObject({
        code: 'PLACEMENT_ATTEMPT_NOT_FOUND',
      });
      await getAttempt('no-es-uuid').expect(400);
      const gone = await getAttempt(randomUUID()).expect(404);
      expect(gone.body).toMatchObject({ code: 'PLACEMENT_ATTEMPT_NOT_FOUND' });

      // Las respuestas inválidas no se guardaron.
      await expect(
        dataSource.query(
          'SELECT item_id FROM placement_responses WHERE attempt_id = $1',
          [attempt.id],
        ),
      ).resolves.toEqual([{ item_id: first.id }]);
    });

    it('finish incompleto y apply sin terminar dan 409', async () => {
      const attempt = await startOk();
      await answerAll(attempt.id, attempt.items.slice(0, 2), () => true);
      const incomplete = await finish(attempt.id).expect(409);
      expect(incomplete.body).toMatchObject({
        code: 'PLACEMENT_INCOMPLETE',
        details: { answered: 2, total: 24 },
      });
      const notFinished = await apply(attempt.id, true).expect(409);
      expect(notFinished.body).toMatchObject({ code: 'PLACEMENT_INCOMPLETE' });
      await http()
        .post('/api/v1/placement/attempts')
        .send({ listening: 'si' })
        .expect(400);
      await http()
        .post(`/api/v1/placement/attempts/${attempt.id}/apply`)
        .send({})
        .expect(400);
    });

    it('sin un sustituto activo, empezar sin escucha da 503 PLACEMENT_UNAVAILABLE y no crea el intento', async () => {
      await dataSource.query(
        `UPDATE placement_items SET active = false WHERE substitute_for = 's1a-03'`,
      );
      try {
        const res = await start({ listening: false }).expect(503);
        expect(res.body).toMatchObject({ code: 'PLACEMENT_UNAVAILABLE' });
        await expect(status()).resolves.toMatchObject({
          openAttemptId: null,
        });
      } finally {
        await dataSource.query(
          `UPDATE placement_items SET active = true WHERE substitute_for = 's1a-03'`,
        );
      }
    });

    it('sin ítems de la etapa 2, cerrar la etapa 1 da 503 y la respuesta no se guarda', async () => {
      const attempt = await startOk();
      await answerAll(attempt.id, attempt.items.slice(0, 11), () => true);
      await dataSource.query(
        `UPDATE placement_items SET active = false WHERE stage = 2 AND form = 'A'`,
      );
      try {
        const last = attempt.items[11];
        const res = await answer(attempt.id, {
          itemId: last.id,
          optionId: optionFor(last, true),
        }).expect(503);
        expect(res.body).toMatchObject({ code: 'PLACEMENT_UNAVAILABLE' });
        const resumed = (await getAttempt(attempt.id).expect(200))
          .body as PlacementAttemptDto;
        expect(resumed).toMatchObject({ stage: 1, answeredCount: 11 });
      } finally {
        await dataSource.query(
          `UPDATE placement_items SET active = true WHERE stage = 2 AND form = 'A'`,
        );
      }
    });

    it('responder un intento terminado da 404', async () => {
      const { attempt, stage2Items } = await exam(4);
      const res = await answer(attempt.id, {
        itemId: stage2Items[0].id,
        optionId: null,
      }).expect(404);
      expect(res.body).toMatchObject({ code: 'PLACEMENT_ATTEMPT_NOT_FOUND' });
    });
  });

  it('mide el tiempo de respuesta en el servidor, con tope de 10 minutos', async () => {
    const attempt = await startOk();
    clock.set(new Date(START.getTime() + 5000));
    await answerOk(attempt.id, attempt.items[0], true);
    clock.set(new Date(START.getTime() + 12000));
    await answerOk(attempt.id, attempt.items[1], true);
    clock.set(new Date(START.getTime() + 2 * HOUR));
    await answerOk(attempt.id, attempt.items[2], true);
    await expect(
      dataSource.query(
        'SELECT item_id, ms_to_answer FROM placement_responses WHERE attempt_id = $1 ORDER BY created_at',
        [attempt.id],
      ),
    ).resolves.toEqual([
      { item_id: attempt.items[0].id, ms_to_answer: 5000 },
      { item_id: attempt.items[1].id, ms_to_answer: 7000 },
      { item_id: attempt.items[2].id, ms_to_answer: 600000 },
    ]);
  });

  describe('cooldown y forma', () => {
    it('7 días desde el último terminado; luego alterna a la forma B', async () => {
      clock.set(START);
      await exam(4);
      const allowed = new Date(START.getTime() + 7 * DAY).toISOString();

      const blocked = await start().expect(409);
      expect(blocked.body).toMatchObject({
        code: 'PLACEMENT_COOLDOWN',
        details: { canStartAt: allowed },
      });
      const st = await status();
      expect(st).toMatchObject({ openAttemptId: null, canStartAt: allowed });
      expect(st.lastResult).toMatchObject({
        applied: null,
        finishedAt: START.toISOString(),
        result: { level: 'A2' },
      });

      clock.set(new Date(START.getTime() + 7 * DAY - 1));
      await start().expect(409);

      clock.set(new Date(START.getTime() + 7 * DAY));
      await expect(status()).resolves.toMatchObject({ canStartAt: null });
      const next = await startOk();
      expect(next.items.every((i) => i.id.startsWith('s1b-'))).toBe(true);
    });

    it('un intento abandonado no activa el cooldown pero sí cuenta para la forma', async () => {
      const first = await startOk();
      clock.set(new Date(START.getTime() + DAY + 1));
      const next = await startOk();
      expect(next.id).not.toBe(first.id);
      expect(next.items[0].id).toBe('s1b-01');
    });
  });

  describe('abandono a las 24 horas', () => {
    it('justo a las 24 horas sigue abierto; después se abandona', async () => {
      const attempt = await startOk();
      await answerOk(attempt.id, attempt.items[0], true);

      clock.set(new Date(START.getTime() + DAY));
      await expect(
        getAttempt(attempt.id).then((r) => r.body as PlacementAttemptDto),
      ).resolves.toMatchObject({ status: 'stage1' });

      clock.set(new Date(START.getTime() + DAY + 1));
      const abandoned = await answer(attempt.id, {
        itemId: attempt.items[1].id,
        optionId: null,
      }).expect(404);
      expect(abandoned.body).toMatchObject({
        code: 'PLACEMENT_ATTEMPT_NOT_FOUND',
      });
      const got = (await getAttempt(attempt.id).expect(200))
        .body as PlacementAttemptDto;
      expect(got).toMatchObject({
        status: 'abandoned',
        stage: null,
        items: [],
      });
      await expect(status()).resolves.toMatchObject({
        openAttemptId: null,
        canStartAt: null,
      });
      // Responder y terminar un abandonado responden lo mismo: 404 "ya no
      // está abierto".
      const fin = await finish(attempt.id).expect(404);
      expect(fin.body).toMatchObject({
        code: 'PLACEMENT_ATTEMPT_NOT_FOUND',
        message: (abandoned.body as { message: string }).message,
      });
      expect((fin.body as { message: string }).message).toContain(
        'ya no está abierto',
      );
      // Abandonar no lo termina: sin finished_at (no activa el cooldown).
      await expect(
        dataSource.query(
          'SELECT status, finished_at FROM placement_attempts WHERE id = $1',
          [attempt.id],
        ),
      ).resolves.toEqual([{ status: 'abandoned', finished_at: null }]);
      await startOk();
    });

    it('terminar un intento que vence en ese momento lo abandona y da el mismo 404', async () => {
      const attempt = await startOk();
      clock.set(new Date(START.getTime() + DAY + 1));
      const fin = await finish(attempt.id).expect(404);
      expect(fin.body).toMatchObject({ code: 'PLACEMENT_ATTEMPT_NOT_FOUND' });
      expect((fin.body as { message: string }).message).toContain(
        'ya no está abierto',
      );
      await expect(
        dataSource.query(
          'SELECT status, finished_at FROM placement_attempts WHERE id = $1',
          [attempt.id],
        ),
      ).resolves.toEqual([{ status: 'abandoned', finished_at: null }]);
      await expect(status()).resolves.toMatchObject({
        openAttemptId: null,
        lastResult: null,
        canStartAt: null,
      });
    });

    it('GET /status abandona el intento vencido', async () => {
      const attempt = await startOk();
      clock.set(new Date(START.getTime() + DAY + 1));
      await expect(status()).resolves.toMatchObject({ openAttemptId: null });
      await expect(
        dataSource.query(
          'SELECT status FROM placement_attempts WHERE id = $1',
          [attempt.id],
        ),
      ).resolves.toEqual([{ status: 'abandoned' }]);
    });
  });

  describe('aplicar el resultado', () => {
    it('subir: A1 → A2 con origen placement; una sola vez', async () => {
      const { attempt } = await exam(4);
      const res = await apply(attempt.id, true).expect(200);
      expect(res.body).toMatchObject({
        cefrLevel: 'A2',
        levelSource: 'placement',
      });
      expect(await userRow()).toMatchObject({
        cefr_level: 'A2',
        level_source: 'placement',
      });
      const again = await apply(attempt.id, true).expect(409);
      expect(again.body).toMatchObject({ code: 'PLACEMENT_ALREADY_APPLIED' });
      const declineAfter = await apply(attempt.id, false).expect(409);
      expect(declineAfter.body).toMatchObject({
        code: 'PLACEMENT_ALREADY_APPLIED',
      });
      await expect(status()).resolves.toMatchObject({
        lastResult: { attemptId: attempt.id, applied: 'accepted' },
      });
    });

    it('bajar: B2 → A2 (sugiere bajar)', async () => {
      await setLevel('B2');
      const { attempt, result } = await exam(4);
      expect(result).toMatchObject({
        level: 'A2',
        currentLevel: 'B2',
        suggestion: 'lower',
      });
      await apply(attempt.id, true).expect(200);
      expect(await userRow()).toMatchObject({
        cefr_level: 'A2',
        level_source: 'placement',
      });
    });

    it('igual: confirma el nivel y lo deja como elegido', async () => {
      await dataSource.query(
        `UPDATE users SET cefr_level = 'B1', level_chosen_at = NULL, level_source = 'default' WHERE id = $1`,
        [userId],
      );
      const { attempt, result } = await exam(6);
      expect(result).toMatchObject({ level: 'B1', suggestion: 'same' });
      await expect(
        apply(attempt.id, true).then((r) => r.body as unknown),
      ).resolves.toMatchObject({
        cefrLevel: 'B1',
        levelSource: 'placement',
      });
      const row = await userRow();
      expect(row).toMatchObject({
        cefr_level: 'B1',
        level_source: 'placement',
      });
      expect(row.level_chosen_at).not.toBeNull();
    });

    it('rechazar conserva el nivel', async () => {
      const { attempt } = await exam(12);
      const res = await apply(attempt.id, false).expect(200);
      expect(res.body).toMatchObject({
        cefrLevel: 'A1',
        levelSource: 'manual',
      });
      expect(await userRow()).toMatchObject({
        cefr_level: 'A1',
        level_source: 'manual',
      });
    });
  });

  describe('invitado real y aislamiento', () => {
    let realApp: INestApplication<App>;

    beforeAll(async () => {
      realApp = await createTestApp({ auth: 'real' });
    });

    afterAll(async () => {
      await realApp.close();
    });

    it('un invitado hace el examen; otro no ve ni toca su intento', async () => {
      const real = () => request(realApp.getHttpServer());
      const guest = async (name: string) =>
        sessionCookie(
          await real().post('/api/v1/auth/guest').send({ name }).expect(201),
        );
      const a = await guest('Invitada examen A');
      const b = await guest('Invitado examen B');

      const created = await real()
        .post('/api/v1/placement/attempts')
        .set('Cookie', a)
        .send({ listening: true })
        .expect(201);
      const attempt = created.body as PlacementAttemptDto;
      const [item] = attempt.items;
      await real()
        .post(`/api/v1/placement/attempts/${attempt.id}/answers`)
        .set('Cookie', a)
        .send({ itemId: item.id, optionId: optionFor(item, true) })
        .expect(204);

      const st = await real()
        .get('/api/v1/placement/status')
        .set('Cookie', a)
        .expect(200);
      expect(st.body).toMatchObject({ openAttemptId: attempt.id });
      const stB = await real()
        .get('/api/v1/placement/status')
        .set('Cookie', b)
        .expect(200);
      expect(stB.body).toMatchObject({ openAttemptId: null });

      const asB = [
        real().get(`/api/v1/placement/attempts/${attempt.id}`),
        real()
          .post(`/api/v1/placement/attempts/${attempt.id}/answers`)
          .send({ itemId: attempt.items[1].id, optionId: null }),
        real().post(`/api/v1/placement/attempts/${attempt.id}/finish`),
        real()
          .post(`/api/v1/placement/attempts/${attempt.id}/apply`)
          .send({ accept: true }),
      ];
      for (const req of asB) {
        const res = await req.set('Cookie', b).expect(404);
        expect(res.body).toMatchObject({
          code: 'PLACEMENT_ATTEMPT_NOT_FOUND',
        });
      }
      // B empieza el suyo, con su propia forma.
      const own = await real()
        .post('/api/v1/placement/attempts')
        .set('Cookie', b)
        .send({ listening: true })
        .expect(201);
      expect((own.body as PlacementAttemptDto).id).not.toBe(attempt.id);

      await real().get('/api/v1/placement/status').expect(401);
    });
  });

  describe('id que no es uuid', () => {
    it('todas las rutas con :id responden 400 VALIDATION_ERROR y Swagger lo documenta', async () => {
      const bad = 'no-es-uuid';
      const requests = [
        getAttempt(bad),
        answer(bad, { itemId: 's1a-01', optionId: null }),
        finish(bad),
        apply(bad, true),
      ];
      for (const req of requests) {
        const res = await req.expect(400);
        expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR' });
      }

      const docs = await http().get('/api/docs-json').expect(200);
      const paths = (
        docs.body as {
          paths: Record<
            string,
            Record<string, { responses: Record<string, unknown> }>
          >;
        }
      ).paths;
      const withId = Object.entries(paths).filter(([path]) =>
        path.startsWith('/api/v1/placement/attempts/{id}'),
      );
      expect(withId).toHaveLength(4);
      for (const [, operations] of withId) {
        for (const operation of Object.values(operations)) {
          expect(Object.keys(operation.responses)).toEqual(
            expect.arrayContaining(['400', '404']),
          );
        }
      }
    });
  });
});
