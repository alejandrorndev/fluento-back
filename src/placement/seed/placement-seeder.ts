import type { EntityManager } from 'typeorm';
import { PlacementItem } from '../placement-item.entity.js';
import type { SeedPlacementItem } from '../placement.types.js';

/**
 * Columnas que el seed actualiza en un ítem que ya existe. `updated_at` no
 * va aquí a propósito: TypeORM ya añade `updated_at = DEFAULT` al `DO UPDATE`
 * (es `@UpdateDateColumn`) y, si estuviera en la lista, la condición
 * `skipUpdateIfNoValuesChanged` la vería siempre distinta y el seed dejaría de
 * ser idempotente.
 */
const UPDATED_COLUMNS = [
  'level',
  'skill',
  'stage',
  'block',
  'form',
  'prompt',
  'passage',
  'audio_text',
  'options',
  'answer',
  'profile_ref',
  'substitute_for',
  'active',
];

/**
 * Inserta o actualiza los ítems del banco por `id` (`ON CONFLICT (id) DO
 * UPDATE`) y los deja activos. Los que ya no están en el contenido pasan a
 * `active = false`: nunca se borran, porque las respuestas guardadas los
 * referencian. Una fila que no cambió no se toca, así que correrlo de nuevo
 * con el mismo contenido no modifica nada. Sin ítems no hace nada (no
 * retira el banco entero por una carpeta vacía: la validación ya lo impide).
 */
export async function upsertPlacement(
  manager: EntityManager,
  items: readonly SeedPlacementItem[],
): Promise<void> {
  if (items.length === 0) {
    return;
  }
  await manager
    .createQueryBuilder()
    .insert()
    .into(PlacementItem)
    .values(items.map((item) => ({ ...item, active: true })))
    .orUpdate(UPDATED_COLUMNS, ['id'], { skipUpdateIfNoValuesChanged: true })
    .execute();
  await manager
    .createQueryBuilder()
    .update(PlacementItem)
    .set({ active: false })
    .where('active')
    .andWhere('id NOT IN (:...ids)', { ids: items.map((item) => item.id) })
    .execute();
}
