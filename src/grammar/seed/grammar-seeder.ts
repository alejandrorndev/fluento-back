import type { EntityManager } from 'typeorm';
import { GrammarLesson } from '../grammar-lesson.entity.js';
import type { SeedGrammarLesson } from '../grammar.types.js';

/**
 * Inserta o actualiza las lecciones por `slug`. No borra lecciones ni toca el
 * progreso ni los intentos de los usuarios. Una fila que no cambió no se
 * toca, así que correrlo de nuevo con el mismo contenido no modifica nada.
 * Debe correr dentro de una transacción: la unicidad de `order` se revisa al
 * confirmarla, así que se pueden reordenar lecciones.
 */
export async function upsertGrammar(
  manager: EntityManager,
  lessons: SeedGrammarLesson[],
): Promise<void> {
  if (lessons.length === 0) {
    return;
  }
  await manager
    .createQueryBuilder()
    .insert()
    .into(GrammarLesson)
    .values(lessons)
    .orUpdate(
      ['order', 'title', 'cefr_level', 'summary_es', 'content', 'exercises'],
      ['slug'],
      { skipUpdateIfNoValuesChanged: true },
    )
    .execute();
}
