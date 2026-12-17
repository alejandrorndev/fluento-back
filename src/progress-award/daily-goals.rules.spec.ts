import { gameConfig } from '../common/game.config.js';
import {
  allGoalsCompleted,
  buildDailyGoals,
  dailyBonusView,
  dialogueGoal,
  newWordsGoal,
  projectedSessionSize,
  sessionGoal,
  shouldAwardDailyBonus,
} from './daily-goals.rules.js';

const today = '2026-12-10';

describe('sessionGoal', () => {
  it('sin sesión hoy: 0 de lo que tendría la sesión del día', () => {
    expect(
      sessionGoal({
        completedTodayExercises: null,
        open: null,
        projectedSize: 10,
      }),
    ).toEqual({ id: 'session', done: 0, target: 10, completed: false });
  });

  it('sin sesión hoy y nada que estudiar: el valor de config', () => {
    expect(
      sessionGoal({
        completedTodayExercises: null,
        open: null,
        projectedSize: 0,
      }),
    ).toEqual({
      id: 'session',
      done: 0,
      target: gameConfig.dailyGoals.sessionExercises,
      completed: false,
    });
  });

  it('con la sesión abierta: su avance, sin cumplir', () => {
    expect(
      sessionGoal({
        completedTodayExercises: null,
        open: { answered: 4, size: 9 },
        projectedSize: 12,
      }),
    ).toEqual({ id: 'session', done: 4, target: 9, completed: false });
  });

  it('todo respondido pero sin completarla: aún no está cumplida', () => {
    expect(
      sessionGoal({
        completedTodayExercises: null,
        open: { answered: 9, size: 9 },
        projectedSize: 0,
      }),
    ).toMatchObject({ done: 9, target: 9, completed: false });
  });

  it('con una sesión completada hoy: cumplida con sus ejercicios (aunque haya otra abierta)', () => {
    expect(
      sessionGoal({
        completedTodayExercises: 7,
        open: { answered: 1, size: 15 },
        projectedSize: 0,
      }),
    ).toEqual({ id: 'session', done: 7, target: 7, completed: true });
  });
});

describe('projectedSessionSize', () => {
  it('repasos vencidos más las nuevas del cupo restante', () => {
    expect(
      projectedSessionSize({
        due: 4,
        newWordsPerDay: 10,
        seenToday: 4,
        unseenAvailable: 50,
      }),
    ).toBe(10);
  });

  it('las nuevas no pasan de las disponibles sin ver', () => {
    expect(
      projectedSessionSize({
        due: 2,
        newWordsPerDay: 10,
        seenToday: 0,
        unseenAvailable: 3,
      }),
    ).toBe(5);
  });

  it('con el tope de ejercicios de la sesión', () => {
    expect(
      projectedSessionSize({
        due: 40,
        newWordsPerDay: 10,
        seenToday: 0,
        unseenAvailable: 50,
      }),
    ).toBe(gameConfig.session.maxExercises);
    expect(
      projectedSessionSize({
        due: 12,
        newWordsPerDay: 10,
        seenToday: 0,
        unseenAvailable: 50,
      }),
    ).toBe(gameConfig.session.maxExercises);
  });

  it('0 si no hay nada que estudiar', () => {
    expect(
      projectedSessionSize({
        due: 0,
        newWordsPerDay: 10,
        seenToday: 10,
        unseenAvailable: 50,
      }),
    ).toBe(0);
  });
});

describe('newWordsGoal', () => {
  it('vistas hoy / cupo diario', () => {
    expect(
      newWordsGoal({ seenToday: 3, perDay: 10, unseenAvailable: 50 }),
    ).toEqual({ id: 'newWords', done: 3, target: 10, completed: false });
  });

  it('cumplida al llegar al cupo; done no pasa del objetivo (sesiones extra)', () => {
    expect(
      newWordsGoal({ seenToday: 14, perDay: 10, unseenAvailable: 50 }),
    ).toEqual({ id: 'newWords', done: 10, target: 10, completed: true });
  });

  it('cupo 0: objetivo 0 y cumplida', () => {
    expect(
      newWordsGoal({ seenToday: 0, perDay: 0, unseenAvailable: 50 }),
    ).toEqual({ id: 'newWords', done: 0, target: 0, completed: true });
  });

  it('con pocas palabras sin ver el objetivo baja a las que puede ver hoy', () => {
    expect(
      newWordsGoal({ seenToday: 2, perDay: 10, unseenAvailable: 3 }),
    ).toEqual({ id: 'newWords', done: 2, target: 5, completed: false });
    expect(
      newWordsGoal({ seenToday: 0, perDay: 10, unseenAvailable: 0 }),
    ).toEqual({ id: 'newWords', done: 0, target: 0, completed: true });
  });
});

describe('dialogueGoal', () => {
  it('0 o 1 de 1', () => {
    expect(dialogueGoal(0)).toEqual({
      id: 'dialogue',
      done: 0,
      target: 1,
      completed: false,
    });
    expect(dialogueGoal(3)).toEqual({
      id: 'dialogue',
      done: 1,
      target: 1,
      completed: true,
    });
  });
});

describe('buildDailyGoals', () => {
  it('las tres metas en orden, con el conteo de cumplidas', () => {
    const goals = buildDailyGoals(
      sessionGoal({ completedTodayExercises: 7, open: null, projectedSize: 0 }),
      newWordsGoal({ seenToday: 1, perDay: 5, unseenAvailable: 9 }),
      dialogueGoal(1),
    );
    expect(goals.items.map((item) => item.id)).toEqual([
      'session',
      'newWords',
      'dialogue',
    ]);
    expect(goals).toMatchObject({ completedCount: 2, total: 3 });
    expect(allGoalsCompleted(goals)).toBe(false);
  });
});

describe('bonus diario', () => {
  const all = buildDailyGoals(
    sessionGoal({ completedTodayExercises: 7, open: null, projectedSize: 0 }),
    newWordsGoal({ seenToday: 5, perDay: 5, unseenAvailable: 9 }),
    dialogueGoal(1),
  );
  const missing = buildDailyGoals(
    sessionGoal({ completedTodayExercises: 7, open: null, projectedSize: 0 }),
    newWordsGoal({ seenToday: 4, perDay: 5, unseenAvailable: 9 }),
    dialogueGoal(1),
  );

  it('se da con las tres metas cumplidas si aún no se dio hoy', () => {
    expect(allGoalsCompleted(all)).toBe(true);
    expect(shouldAwardDailyBonus(all, null, today)).toBe(true);
    expect(shouldAwardDailyBonus(all, '2026-12-09', today)).toBe(true);
  });

  it('una sola vez por día', () => {
    expect(shouldAwardDailyBonus(all, today, today)).toBe(false);
  });

  it('no se da con una meta sin cumplir', () => {
    expect(shouldAwardDailyBonus(missing, null, today)).toBe(false);
  });

  it('vista: puntos de gameConfig y si ya se dio hoy (al día siguiente se reinicia)', () => {
    expect(dailyBonusView(today, today)).toEqual({
      points: gameConfig.dailyBonus.points,
      awarded: true,
    });
    expect(dailyBonusView(today, '2026-12-11')).toEqual({
      points: gameConfig.dailyBonus.points,
      awarded: false,
    });
    expect(dailyBonusView(null, today).awarded).toBe(false);
  });
});
