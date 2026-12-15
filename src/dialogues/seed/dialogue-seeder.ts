import type { EntityManager } from 'typeorm';
import { Dialogue } from '../dialogue.entity.js';
import type { SeedDialogue } from '../dialogues.types.js';

/**
 * Inserta o actualiza los diálogos por `slug`. No borra diálogos ni toca el
 * progreso ni las partidas de los usuarios. Una fila que no cambió no se
 * toca, así que correrlo de nuevo con el mismo contenido no modifica nada.
 * Debe correr dentro de una transacción: la unicidad de `order` se revisa al
 * confirmarla, así que se pueden reordenar diálogos.
 */
export async function upsertDialogues(
  manager: EntityManager,
  dialogues: SeedDialogue[],
): Promise<void> {
  if (dialogues.length === 0) {
    return;
  }
  await manager
    .createQueryBuilder()
    .insert()
    .into(Dialogue)
    .values(dialogues)
    .orUpdate(
      [
        'order',
        'title',
        'cefr_level',
        'category',
        'summary_es',
        'goal_es',
        'character',
        'start_node',
        'nodes',
      ],
      ['slug'],
      { skipUpdateIfNoValuesChanged: true },
    )
    .execute();
}
