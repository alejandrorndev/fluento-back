import type { EntityManager } from 'typeorm';
import type { SeedStory } from '../stories.types.js';
import { Story } from '../story.entity.js';

/**
 * Inserta o actualiza las historias por `slug`. No borra historias ni toca
 * los finales descubiertos ni las lecturas de los usuarios. Una fila que no
 * cambió no se toca, así que correrlo de nuevo con el mismo contenido no
 * modifica nada. Debe correr dentro de una transacción: la unicidad de
 * `order` se revisa al confirmarla, así que se pueden reordenar historias.
 */
export async function upsertStories(
  manager: EntityManager,
  stories: SeedStory[],
): Promise<void> {
  if (stories.length === 0) {
    return;
  }
  await manager
    .createQueryBuilder()
    .insert()
    .into(Story)
    .values(stories)
    .orUpdate(
      [
        'order',
        'title',
        'cefr_level',
        'summary_es',
        'cover',
        'start_node',
        'nodes',
      ],
      ['slug'],
      { skipUpdateIfNoValuesChanged: true },
    )
    .execute();
}
