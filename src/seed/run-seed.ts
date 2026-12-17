import { type DataSource, Not } from 'typeorm';
import { upsertContent } from '../content/seed/content-seeder.js';
import { loadContentFiles } from '../content/seed/content-files.js';
import { validateContent } from '../content/seed/content-validation.js';
import { MY_WORDS_TOPIC } from '../content/my-words.rules.js';
import { Topic } from '../content/topic.entity.js';
import { Word } from '../content/word.entity.js';
import { Dialogue } from '../dialogues/dialogue.entity.js';
import type { SeedDialogue } from '../dialogues/dialogues.types.js';
import { upsertDialogues } from '../dialogues/seed/dialogue-seeder.js';
import { validateDialogueContent } from '../dialogues/seed/dialogue-validation.js';
import { ensureUserStats } from '../gamification/user-stats.seed.js';
import { GrammarLesson } from '../grammar/grammar-lesson.entity.js';
import type { SeedGrammarLesson } from '../grammar/grammar.types.js';
import { upsertGrammar } from '../grammar/seed/grammar-seeder.js';
import { validateGrammarContent } from '../grammar/seed/grammar-validation.js';
import { PlacementItem } from '../placement/placement-item.entity.js';
import type { SeedPlacementItem } from '../placement/placement.types.js';
import { upsertPlacement } from '../placement/seed/placement-seeder.js';
import {
  DEFAULT_PLACEMENT_DIR,
  validatePlacementContent,
} from '../placement/seed/placement-validation.js';
import type { SeedStory } from '../stories/stories.types.js';
import { upsertStories } from '../stories/seed/story-seeder.js';
import { validateStoryContent } from '../stories/seed/story-validation.js';
import { Story } from '../stories/story.entity.js';
import { ensureDefaultUser } from '../users/default-user.js';

export interface SeedOptions {
  /** Carpeta con un `<slug>.json` por tema. */
  contentDir: string;
  /**
   * Carpeta con las lecciones de gramática (`NN-slug.json`). Sin ella no se
   * carga gramática.
   */
  grammarDir?: string;
  /**
   * Carpeta con los diálogos (`NN-slug.json`). Sin ella no se cargan
   * diálogos.
   */
  dialoguesDir?: string;
  /**
   * Carpeta con las historias (`NN-slug.json`). Sin ella no se cargan
   * historias.
   */
  storiesDir?: string;
  /**
   * Carpeta con el banco de ítems del examen de nivel. Por defecto
   * `DEFAULT_PLACEMENT_DIR` (`content/placement`): el banco siempre se carga.
   */
  placementDir?: string;
  /**
   * Id del usuario fijo (`DEFAULT_USER_ID`). Opcional desde la fase 5: sin
   * él no se crea ningún usuario (los usuarios entran como invitados).
   */
  defaultUserId?: string;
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
  /** Lecciones de gramática en los archivos (0 sin `grammarDir`). */
  grammarLessonsInFiles: number;
  /** Lecciones de gramática en la base después del seed. */
  grammarLessonsInDatabase: number;
  /** Diálogos en los archivos (0 sin `dialoguesDir`). */
  dialoguesInFiles: number;
  /** Diálogos en la base después del seed. */
  dialoguesInDatabase: number;
  /** Historias en los archivos (0 sin `storiesDir`). */
  storiesInFiles: number;
  /** Historias en la base después del seed. */
  storiesInDatabase: number;
  /** Ítems del examen de nivel en los archivos (con los sustitutos). */
  placementItemsInFiles: number;
  /** Ítems activos del examen de nivel en la base después del seed. */
  placementItemsInDatabase: number;
  userCreated: boolean;
  /** Se creó la fila de `user_stats` del usuario fijo. */
  statsCreated: boolean;
}

/**
 * Carga el contenido de `contentDir` (y la gramática de `grammarDir`, los
 * diálogos de `dialoguesDir` y las historias de `storiesDir`, si se dan, y siempre
 * el banco del examen de nivel de `placementDir`) y lo escribe en la base. Valida todos
 * los archivos antes de escribir; la escritura va en una sola transacción.
 * Es idempotente.
 */
export async function runSeed(
  dataSource: DataSource,
  {
    contentDir,
    grammarDir,
    dialoguesDir,
    storiesDir,
    placementDir = DEFAULT_PLACEMENT_DIR,
    defaultUserId,
  }: SeedOptions,
): Promise<SeedSummary> {
  const files = await loadContentFiles(contentDir);
  const topics = validateContent(files);
  const lessons: SeedGrammarLesson[] = grammarDir
    ? validateGrammarContent(await loadContentFiles(grammarDir))
    : [];
  const dialogues: SeedDialogue[] = dialoguesDir
    ? validateDialogueContent(await loadContentFiles(dialoguesDir))
    : [];
  const stories: SeedStory[] = storiesDir
    ? validateStoryContent(await loadContentFiles(storiesDir))
    : [];
  const placementItems: SeedPlacementItem[] = validatePlacementContent(
    await loadContentFiles(placementDir),
  );

  return dataSource.transaction(async (manager) => {
    const userCreated = defaultUserId
      ? await ensureDefaultUser(manager, defaultUserId)
      : false;
    const statsCreated = defaultUserId
      ? await ensureUserStats(manager, defaultUserId)
      : false;
    await upsertContent(manager, topics);
    await upsertGrammar(manager, lessons);
    await upsertDialogues(manager, dialogues);
    await upsertStories(manager, stories);
    await upsertPlacement(manager, placementItems);
    return {
      files: files.length,
      topicsInFiles: topics.length,
      wordsInFiles: topics.reduce((sum, topic) => sum + topic.words.length, 0),
      topicsInDatabase: await manager.countBy(Topic, {
        slug: Not(MY_WORDS_TOPIC.slug),
      }),
      wordsInDatabase: await manager.countBy(Word, { source: 'seed' }),
      grammarLessonsInFiles: lessons.length,
      grammarLessonsInDatabase: await manager.count(GrammarLesson),
      dialoguesInFiles: dialogues.length,
      dialoguesInDatabase: await manager.count(Dialogue),
      storiesInFiles: stories.length,
      storiesInDatabase: await manager.count(Story),
      placementItemsInFiles: placementItems.length,
      placementItemsInDatabase: await manager.countBy(PlacementItem, {
        active: true,
      }),
      userCreated,
      statsCreated,
    };
  });
}
