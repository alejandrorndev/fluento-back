import type { DataSourceOptions } from 'typeorm';
import { UserAchievement } from '../achievements/user-achievement.entity.js';
import { Session } from '../auth/session.entity.js';
import { buildDataSourceOptions } from './data-source.options.js';
import { Topic } from '../content/topic.entity.js';
import { Word } from '../content/word.entity.js';
import { DialogueRun } from '../dialogues/dialogue-run.entity.js';
import { Dialogue } from '../dialogues/dialogue.entity.js';
import { UserDialogue } from '../dialogues/user-dialogue.entity.js';
import { UserStats } from '../gamification/user-stats.entity.js';
import { UserStudyDay } from '../gamification/user-study-day.entity.js';
import { GrammarAttempt } from '../grammar/grammar-attempt.entity.js';
import { GrammarLesson } from '../grammar/grammar-lesson.entity.js';
import { UserGrammarLesson } from '../grammar/user-grammar-lesson.entity.js';
import { PronunciationSession } from '../pronunciation/pronunciation-session.entity.js';
import { UserWord } from '../review/user-word.entity.js';
import { StoryRun } from '../stories/story-run.entity.js';
import { Story } from '../stories/story.entity.js';
import { UserStoryEnding } from '../stories/user-story-ending.entity.js';
import { Attempt } from '../study/attempt.entity.js';
import { StudySession } from '../study/study-session.entity.js';
import { SurvivalRun } from '../survival/survival-run.entity.js';
import { User } from '../users/user.entity.js';
import { MIGRATIONS } from './migrations.js';
import { SnakeNamingStrategy } from './snake-naming.strategy.js';

type PostgresOptions = Extract<DataSourceOptions, { type: 'postgres' }>;

describe('buildDataSourceOptions', () => {
  const options = buildDataSourceOptions(
    'postgres://user:pass@localhost:5440/fluento-db',
  ) as PostgresOptions;

  it('usa la URL y por defecto nunca sincroniza ni migra al arrancar', () => {
    expect(options).toMatchObject({
      type: 'postgres',
      url: 'postgres://user:pass@localhost:5440/fluento-db',
      synchronize: false,
      migrationsRun: false,
    });
  });

  it('migra al arrancar solo si se pide', () => {
    expect(
      buildDataSourceOptions('postgres://u:p@localhost:5440/db', {
        migrationsRun: true,
      }),
    ).toMatchObject({ migrationsRun: true, synchronize: false });
  });

  it('lista las entidades y las migraciones por clase', () => {
    // Las de la fase 4 (Escuchar y Pronunciar) se agregan después de estas.
    const entities = options.entities as unknown[];
    expect(entities.slice(0, 18)).toEqual([
      User,
      Topic,
      Word,
      UserWord,
      StudySession,
      Attempt,
      UserStats,
      SurvivalRun,
      GrammarLesson,
      GrammarAttempt,
      UserGrammarLesson,
      UserAchievement,
      Dialogue,
      DialogueRun,
      UserDialogue,
      Story,
      StoryRun,
      UserStoryEnding,
    ]);
    expect(entities).toContain(PronunciationSession);
    expect(entities).toContain(UserStudyDay);
    expect(options.migrations).toBe(MIGRATIONS);
    expect(MIGRATIONS.map((m) => m.name).slice(0, 10)).toEqual([
      'InitialContent1796918754179',
      'StudySessions1796920542160',
      'UserStats1796922577635',
      'UserLevelChoice1796924795045',
      'SurvivalRuns1796930000000',
      'MyWords1796940000000',
      'Grammar1796950000000',
      'Achievements1796960000000',
      'Dialogues1796970000000',
      'Stories1796980000000',
    ]);
    expect(MIGRATIONS.map((m) => m.name)).toContain(
      'Pronunciation1797000000000',
    );
    expect(MIGRATIONS.map((m) => m.name)).toContain('Accounts1797010000000');
    expect(entities).toContain(Session);
  });

  it('genera los UUID con gen_random_uuid() sin instalar extensiones', () => {
    expect(options).toMatchObject({
      uuidExtension: 'pgcrypto',
      installExtensions: false,
    });
  });

  it('nombra en snake_case', () => {
    expect(options.namingStrategy).toBeInstanceOf(SnakeNamingStrategy);
  });
});

describe('SnakeNamingStrategy', () => {
  const strategy = new SnakeNamingStrategy();

  it('convierte tablas y columnas a snake_case', () => {
    expect(strategy.tableName('UserWord', undefined)).toBe('user_word');
    expect(strategy.columnName('nextReviewAt', '', [])).toBe('next_review_at');
    expect(strategy.joinColumnName('user', 'id')).toBe('user_id');
  });

  it('respeta los nombres explícitos', () => {
    expect(strategy.tableName('UserWord', 'words')).toBe('words');
  });
});
