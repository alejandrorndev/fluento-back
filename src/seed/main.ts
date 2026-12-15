// Uso: pnpm seed [--dir <carpeta>] [--grammar-dir <carpeta>]
// Carga el contenido de `content/seed/` (o de --dir) y las lecciones de
// `content/grammar/` (o de --grammar-dir) en la base de
// `DATABASE_URL`. El script de package.json compila antes y corre este archivo
// desde `dist`, igual que la CLI de migraciones.
import { parseArgs } from 'node:util';
import dataSource from '../database/data-source.js';
import { buildAppConfig } from '../common/config/app.config.js';
import { DEFAULT_CONTENT_DIR } from '../content/seed/content-files.js';
import { ContentValidationError } from '../content/seed/content-validation.js';
import { DEFAULT_GRAMMAR_DIR } from '../grammar/seed/grammar-validation.js';
import { runSeed } from './run-seed.js';

const { values } = parseArgs({
  options: {
    dir: { type: 'string', default: DEFAULT_CONTENT_DIR },
    'grammar-dir': { type: 'string', default: DEFAULT_GRAMMAR_DIR },
  },
});

async function main(): Promise<number> {
  // `data-source.js` ya cargó el `.env`.
  const { defaultUserId } = buildAppConfig(process.env);
  if (!defaultUserId) {
    console.error('Falta la variable de entorno DEFAULT_USER_ID');
    return 1;
  }

  await dataSource.initialize();
  try {
    if (await dataSource.showMigrations()) {
      console.error(
        'Hay migraciones pendientes. Ejecuta `pnpm migration:run` antes del seed.',
      );
      return 1;
    }
    const summary = await runSeed(dataSource, {
      contentDir: values.dir,
      grammarDir: values['grammar-dir'],
      defaultUserId,
    });
    console.log(
      [
        `Seed aplicado desde ${values.dir}: ${summary.files} archivo(s), ${summary.topicsInFiles} tema(s), ${summary.wordsInFiles} palabra(s).`,
        `En la base: ${summary.topicsInDatabase} tema(s), ${summary.wordsInDatabase} palabra(s).`,
        `Gramática desde ${values['grammar-dir']}: ${summary.grammarLessonsInFiles} lección(es); en la base: ${summary.grammarLessonsInDatabase}.`,
        summary.userCreated
          ? `Usuario ${defaultUserId} creado.`
          : `El usuario ${defaultUserId} ya existía.`,
        summary.statsCreated
          ? 'Estadísticas de juego del usuario creadas.'
          : 'Las estadísticas de juego del usuario ya existían.',
      ].join('\n'),
    );
    return 0;
  } catch (error) {
    if (error instanceof ContentValidationError) {
      console.error(error.message);
      console.error('No se escribió nada en la base.');
      return 1;
    }
    throw error;
  } finally {
    await dataSource.destroy();
  }
}

process.exitCode = await main();
