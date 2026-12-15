import { jest } from '@jest/globals';
import type { DataSource, EntityManager } from 'typeorm';
import { FakeClock } from '../common/clock/testing/fake-clock.js';
import { AchievementsService } from './achievements.service.js';

const NOW = new Date('2026-12-10T15:00:00Z');

/** Fila del snapshot: 12 palabras empezadas y una sesión completada. */
const SNAPSHOT_ROW = {
  completedSessions: 1,
  perfectSessions: 0,
  startedWords: 12,
  masteredWords: 0,
  longestStreak: 1,
  gameLevel: 1,
  bestSurvivalScore: 0,
  ownWords: 0,
  grammarPassed: 0,
  grammarTotal: 0,
  grammarA1Passed: 0,
  grammarA1Total: 0,
  dialoguesCompleted: 0,
  dialoguesPerfect: 0,
  dialoguesTotal: 12,
  storiesFinished: 0,
  storiesAllEndings: 0,
  storiesTotal: 6,
  listeningCompleted: 0,
  listeningPerfect: 0,
  dictationsCorrect: 7,
  pronunciationGoodSessions: 0,
  pronunciationExcellent: 4,
  pronunciationSessions: 2,
  registered: 0,
};

/** `manager.query` falso: responde según la consulta. */
function fakeManager(
  owned: string[],
  insertedByOthers: string[] = [],
  row: typeof SNAPSHOT_ROW = SNAPSHOT_ROW,
) {
  const query = jest.fn((sql: string, params?: unknown[]) =>
    Promise.resolve(answer(sql, params)),
  );
  function answer(sql: string, params?: unknown[]): unknown[] {
    if (sql.includes('INSERT INTO user_achievements')) {
      const codes = (params![1] as string[]).filter(
        (code) => !insertedByOthers.includes(code),
      );
      return codes.map((code) => ({ code, unlockedAt: NOW }));
    }
    if (sql.includes('FROM user_achievements')) {
      return owned.map((code) => ({
        code,
        unlockedAt: NOW,
      }));
    }
    if (sql.includes('GROUP BY w.topic_id')) {
      return [{ done: 3, total: 7 }];
    }
    return [row];
  }
  return { manager: { query } as unknown as EntityManager, query };
}

const service = () =>
  new AchievementsService({} as DataSource, new FakeClock(NOW));

describe('AchievementsService.evaluate', () => {
  it('inserta solo los que faltan y devuelve los nuevos', async () => {
    const { manager, query } = fakeManager(['first-session']);
    await expect(service().evaluate(manager, 'user-1')).resolves.toEqual([
      {
        code: 'words-10',
        name: 'Coleccionista I',
        description: 'Empieza 10 palabras.',
        icon: '📚',
      },
    ]);
    const insert = query.mock.calls.find(([sql]) => sql.includes('INSERT'))!;
    expect(insert[1]).toEqual(['user-1', ['words-10'], NOW]);
    expect(insert[0]).toContain('ON CONFLICT (user_id, code) DO NOTHING');
  });

  it('no inserta nada si ya los tiene (idempotente)', async () => {
    const { manager, query } = fakeManager(['first-session', 'words-10']);
    await expect(service().evaluate(manager, 'user-1')).resolves.toEqual([]);
    expect(query.mock.calls.some(([sql]) => sql.includes('INSERT'))).toBe(
      false,
    );
  });

  it('un usuario registrado desbloquea account-created', async () => {
    const { manager } = fakeManager(['first-session', 'words-10'], [], {
      ...SNAPSHOT_ROW,
      registered: 1,
    });
    const result = await service().evaluate(manager, 'user-1');
    expect(result).toEqual([
      {
        code: 'account-created',
        name: 'Cuenta creada',
        description: 'Crea tu cuenta para guardar tu progreso.',
        icon: '🔐',
      },
    ]);
  });

  it('no informa los que insertó otra petición al mismo tiempo', async () => {
    const { manager } = fakeManager([], ['first-session']);
    const result = await service().evaluate(manager, 'user-1');
    expect(result.map((a) => a.code)).toEqual(['words-10']);
  });
});

describe('AchievementsService.snapshot', () => {
  it('arma los pares de gramática, el tema, los diálogos y las historias', async () => {
    const { manager } = fakeManager([]);
    await expect(service().snapshot(manager, 'user-1')).resolves.toEqual({
      completedSessions: 1,
      perfectSessions: 0,
      startedWords: 12,
      masteredWords: 0,
      longestStreak: 1,
      gameLevel: 1,
      bestSurvivalScore: 0,
      ownWords: 0,
      grammarPassed: 0,
      grammarA1: { done: 0, total: 0 },
      grammarAll: { done: 0, total: 0 },
      topic: { done: 3, total: 7 },
      dialoguesCompleted: 0,
      dialoguesPerfect: 0,
      dialoguesAll: { done: 0, total: 12 },
      storiesFinished: 0,
      storiesAllEndings: 0,
      storiesAll: { done: 0, total: 6 },
      listeningCompleted: 0,
      listeningPerfect: 0,
      dictationsCorrect: 7,
      pronunciationGoodSessions: 0,
      pronunciationExcellent: 4,
      pronunciationSessions: 2,
      registered: 0,
    });
  });
});
