import type { DataSourceOptions } from 'typeorm';
import { buildDataSourceOptions } from './data-source.options.js';
import { SnakeNamingStrategy } from './snake-naming.strategy.js';

type PostgresOptions = Extract<DataSourceOptions, { type: 'postgres' }>;

describe('buildDataSourceOptions', () => {
  const options = buildDataSourceOptions(
    'postgres://user:pass@localhost:5440/fluento-db',
  ) as PostgresOptions;

  it('usa la URL y nunca sincroniza ni migra al arrancar', () => {
    expect(options).toMatchObject({
      type: 'postgres',
      url: 'postgres://user:pass@localhost:5440/fluento-db',
      synchronize: false,
      migrationsRun: false,
    });
  });

  it('carga entidades y migraciones por patrón de archivos', () => {
    expect(options.entities).toEqual([
      expect.stringMatching(/[\\/]src[\\/]\*\*[\\/]\*\.entity\.ts$/),
    ]);
    expect(options.migrations).toEqual([
      expect.stringMatching(/[\\/]src[\\/]migrations[\\/]\*\.ts$/),
    ]);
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
