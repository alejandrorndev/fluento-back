import { type EntityManager, In } from 'typeorm';
import { Topic } from '../topic.entity.js';
import { Word } from '../word.entity.js';
import type { SeedTopic } from './content-validation.js';

/**
 * Predicado del índice único parcial `words_term_topic_id_key`: solo las
 * palabras del seed. Las palabras propias (`source = 'user'`) nunca chocan
 * con el seed ni se tocan aquí.
 */
const SEED_WORDS_PREDICATE = `"source" = 'seed'`;

/**
 * Inserta o actualiza los temas por `slug` y sus palabras por (`term`, tema),
 * con `source = seed`. No borra nada ni toca las palabras propias de los
 * usuarios ni el tema "Mis palabras". Una fila que no cambió no se toca, así que correrlo de
 * nuevo con el mismo contenido no modifica nada. Debe correr dentro de una
 * transacción (`manager` de `dataSource.transaction`).
 */
export async function upsertContent(
  manager: EntityManager,
  topics: SeedTopic[],
): Promise<void> {
  if (topics.length === 0) {
    return;
  }

  await manager
    .createQueryBuilder()
    .insert()
    .into(Topic)
    .values(
      topics.map(({ slug, name, category }) => ({ slug, name, category })),
    )
    .orUpdate(['name', 'category'], ['slug'], {
      skipUpdateIfNoValuesChanged: true,
    })
    .execute();

  const saved = await manager.find(Topic, {
    select: { id: true, slug: true },
    where: { slug: In(topics.map((topic) => topic.slug)) },
  });
  const topicIds = new Map(saved.map((topic) => [topic.slug, topic.id]));

  const words = topics.flatMap((topic) =>
    topic.words.map((word) => ({
      ...word,
      topicId: topicIds.get(topic.slug),
      source: 'seed' as const,
      createdById: null,
    })),
  );
  if (words.length === 0) {
    return;
  }

  await manager
    .createQueryBuilder()
    .insert()
    .into(Word)
    .values(words)
    .orUpdate(
      [
        'meaning_es',
        'example_en',
        'example_es',
        'part_of_speech',
        'cefr_level',
        'source',
      ],
      ['term', 'topic_id'],
      {
        skipUpdateIfNoValuesChanged: true,
        indexPredicate: SEED_WORDS_PREDICATE,
      },
    )
    .execute();
}
