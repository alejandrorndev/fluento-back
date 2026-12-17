// Uso: pnpm seed [--dir <carpeta>] [--grammar-dir <carpeta>]
//   [--dialogues-dir <carpeta>] [--stories-dir <carpeta>]
//   [--placement-dir <carpeta>]
// Carga el contenido de `content/seed/` (o de --dir), las lecciones de
// `content/grammar/` (o de --grammar-dir) y los diálogos de
// `content/dialogues/` (o de --dialogues-dir) y las historias de
// `content/stories/` (o de --stories-dir) y el banco del examen de nivel de
// `content/placement/` (o de --placement-dir) en la base de
// `DATABASE_URL`. El script de package.json compila antes y corre este archivo
// desde `dist`, igual que la CLI de migraciones.
import { parseArgs } from 'node:util';
import dataSource from '../database/data-source.js';
import { buildAppConfig } from '../common/config/app.config.js';
import { DEFAULT_CONTENT_DIR } from '../content/seed/content-files.js';
import { ContentValidationError } from '../content/seed/content-validation.js';
import { DEFAULT_DIALOGUES_DIR } from '../dialogues/seed/dialogue-validation.js';
import { DEFAULT_GRAMMAR_DIR } from '../grammar/seed/grammar-validation.js';
import { DEFAULT_PLACEMENT_DIR } from '../placement/seed/placement-validation.js';
import { DEFAULT_STORIES_DIR } from '../stories/seed/story-validation.js';
import { runSeed } from './run-seed.js';

const { values } = parseArgs({
  options: {
    dir: { type: 'string', default: DEFAULT_CONTENT_DIR },
    'grammar-dir': { type: 'string', default: DEFAULT_GRAMMAR_DIR },
    'dialogues-dir': { type: 'string', default: DEFAULT_DIALOGUES_DIR },
    'stories-dir': { type: 'string', default: DEFAULT_STORIES_DIR },
    'placement-dir': { type: 'string', default: DEFAULT_PLACEMENT_DIR },
  },
});

async function main(): Promise<number> {
  // `data-source.js` ya cargó el `.env` (salvo con `pnpm deploy:seed`).
  // `DEFAULT_USER_ID` es opcional: sin él no se crea el usuario fijo.
  const defaultUserId = buildAppConfig(process.env).defaultUserId || undefined;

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
      dialoguesDir: values['dialogues-dir'],
      storiesDir: values['stories-dir'],
      placementDir: values['placement-dir'],
      defaultUserId,
    });
    console.log(
      [
        `Seed aplicado desde ${values.dir}: ${summary.files} archivo(s), ${summary.topicsInFiles} tema(s), ${summary.wordsInFiles} palabra(s).`,
        `En la base: ${summary.topicsInDatabase} tema(s), ${summary.wordsInDatabase} palabra(s).`,
        `Gramática desde ${values['grammar-dir']}: ${summary.grammarLessonsInFiles} lección(es); en la base: ${summary.grammarLessonsInDatabase}.`,
        `Diálogos desde ${values['dialogues-dir']}: ${summary.dialoguesInFiles} diálogo(s); en la base: ${summary.dialoguesInDatabase}.`,
        `Historias desde ${values['stories-dir']}: ${summary.storiesInFiles} historia(s); en la base: ${summary.storiesInDatabase}.`,
        `Examen de nivel desde ${values['placement-dir']}: ${summary.placementItemsInFiles} ítem(s); activos en la base: ${summary.placementItemsInDatabase}.`,
        ...(defaultUserId
          ? [
              summary.userCreated
                ? `Usuario ${defaultUserId} creado.`
                : `El usuario ${defaultUserId} ya existía.`,
              summary.statsCreated
                ? 'Estadísticas de juego del usuario creadas.'
                : 'Las estadísticas de juego del usuario ya existían.',
            ]
          : ['Sin DEFAULT_USER_ID: no se crea el usuario fijo.']),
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
