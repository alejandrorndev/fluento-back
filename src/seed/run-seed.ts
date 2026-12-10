import { type DataSource, Not } from 'typeorm';
import { upsertContent } from '../content/seed/content-seeder.js';
import { loadContentFiles } from '../content/seed/content-files.js';
import { validateContent } from '../content/seed/content-validation.js';
import { MY_WORDS_TOPIC } from '../content/my-words.rules.js';
import { Topic } from '../content/topic.entity.js';
import { Word } from '../content/word.entity.js';
import { ensureUserStats } from '../gamification/user-stats.seed.js';
import { ensureDefaultUser } from '../users/default-user.js';

export interface SeedOptions {
  /** Carpeta con un `<slug>.json` por tema. */
  contentDir: string;
  /** Id del usuario fijo (`DEFAULT_USER_ID`). */
  defaultUserId: string;
}

export interface SeedSummary {
  /** Temas y palabras en los archivos. */
  files: number;
  topicsInFiles: number;
  wordsInFiles: number;
  /**
   * Temas y palabras del seed en la base después del seed: no cuentan el tema
   * "Mis palabras" ni las palabras propias de los usuarios.
   */
  topicsInDatabase: number;
  wordsInDatabase: number;
  userCreated: boolean;
  /** Se creó la fila de `user_stats` del usuario fijo. */
  statsCreated: boolean;
}

/**
 * Carga el contenido de `contentDir` y lo escribe en la base. Valida todos
 * los archivos antes de escribir; la escritura va en una sola transacción.
 * Es idempotente.
 */
export async function runSeed(
  dataSource: DataSource,
  { contentDir, defaultUserId }: SeedOptions,
): Promise<SeedSummary> {
  const files = await loadContentFiles(contentDir);
  const topics = validateContent(files);

  return dataSource.transaction(async (manager) => {
    const userCreated = await ensureDefaultUser(manager, defaultUserId);
    const statsCreated = await ensureUserStats(manager, defaultUserId);
    await upsertContent(manager, topics);
    return {
      files: files.length,
      topicsInFiles: topics.length,
      wordsInFiles: topics.reduce((sum, topic) => sum + topic.words.length, 0),
      topicsInDatabase: await manager.countBy(Topic, {
        slug: Not(MY_WORDS_TOPIC.slug),
      }),
      wordsInDatabase: await manager.countBy(Word, { source: 'seed' }),
      userCreated,
      statsCreated,
    };
  });
}
